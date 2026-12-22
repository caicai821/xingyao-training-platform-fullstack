"""
三种生成后端，按 HUNYUAN_BACKEND 切换：

  mock   不加载模型，产出占位 glb + 预览图。用来先验证「平台 ↔ 适配器」协议是否打通。
  world  HunyuanWorld-1.0：命令行调用 demo_panogen.py → demo_scenegen.py，再把分层 PLY 合成一个 GLB。
  http   调用你另外包好的 HTTP 服务（如果以后你把 World 包成 API）。

World 1.0 官方只有 CLI，没有 HTTP 接口，所以 world 后端走 subprocess。
"""
from __future__ import annotations

import base64
import io
import json
import math
import os
import re
import shutil
import signal
import struct
import subprocess
import time
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, Callable
from urllib.parse import urlsplit

import httpx

from gpu_slots import GpuSlots, RECONSTRUCTION_FREE_MIB, SKY_FREE_MIB

Report = Callable[[int, str], None]


class BackendError(Exception):
    def __init__(self, message: str, code: str = 'GENERATION_FAILED') -> None:
        super().__init__(message)
        self.code = code


class JobCancelled(Exception):
    pass


def adaptive_gpu_enabled() -> bool:
    return (
        os.environ.get('HUNYUAN_BACKEND', 'mock').strip().lower() == 'world'
        and os.environ.get('HUNYUANWORLD_ADAPTIVE_GPU', '0') == '1'
        and os.environ.get('HUNYUANWORLD_FP8', '1') == '0'
    )


def allowed_reference_url(value: object) -> bool:
    if not isinstance(value, str) or len(value) > 4096 or any(c.isspace() for c in value):
        return False
    try:
        url = urlsplit(value)
        if url.scheme not in ('http', 'https') or not url.hostname or url.username is not None or url.fragment:
            return False
        origins = {item.strip().rstrip('/') for item in os.getenv('REFERENCE_IMAGE_ORIGINS', '').split(',')}
        if f'{url.scheme}://{url.netloc}' not in origins:
            return False
        return bool(
            re.fullmatch(r'/v1/assets/refs/[\w-]+/[\da-f-]{36}\.(?:jpg|png|webp|gif)', url.path, re.ASCII)
            or re.fullmatch(r'/api/v1/uploads/[\w-]+/content', url.path, re.ASCII)
        )
    except ValueError:
        return False


# ---------------------------------------------------------------- 公共工具


def _download(url: str, dest: Path, timeout_s: int, check_cancelled: Callable[[], None]) -> Path:
    """下载参考图。签名 URL 不需要 Cookie，直接 GET。"""
    if not allowed_reference_url(url):
        raise BackendError('参考图地址未获授权', 'ASSET_FETCH_FAILED')
    try:
        with httpx.stream('GET', url, timeout=timeout_s, follow_redirects=False) as resp:
            resp.raise_for_status()
            content_type = resp.headers.get('content-type', '').split(';')[0].strip().lower()
            if content_type not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif'):
                raise BackendError('参考图格式不受支持', 'ASSET_FETCH_FAILED')
            size = 0
            with dest.open('wb') as fh:
                for chunk in resp.iter_bytes(1 << 16):
                    check_cancelled()
                    size += len(chunk)
                    if size > 12 * 1024 * 1024:
                        raise BackendError('参考图片过大（>12MB）', 'ASSET_FETCH_FAILED')
                    fh.write(chunk)
        return dest
    except httpx.HTTPStatusError as exc:
        raise BackendError(
            f'参考图片下载失败（HTTP {exc.response.status_code}，签名可能已过期）',
            'ASSET_FETCH_FAILED',
        ) from exc
    except httpx.HTTPError as exc:
        raise BackendError(f'参考图片下载失败：{exc}', 'ASSET_FETCH_FAILED') from exc


def _placeholder_preview(path: Path, caption: str) -> None:
    from PIL import Image, ImageDraw

    img = Image.new('RGB', (1280, 800), (245, 248, 252))
    draw = ImageDraw.Draw(img)
    draw.rectangle([40, 40, 1240, 760], outline=(203, 213, 225), width=3)
    draw.text((80, 90), 'HunyuanWorld adapter', fill=(30, 41, 59))
    draw.text((80, 130), caption[:80], fill=(71, 85, 105))
    img.save(path, 'PNG')


def _placeholder_glb(path: Path) -> None:
    """写一个最小合法的 GLB（单三角形），让前端能正常加载而不报错。"""
    positions = struct.pack('<9f', 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'hunyuanworld-adapter(mock)'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0, 'name': 'placeholder'}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'mode': 4}]}],
        'accessors': [{
            'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'VEC3',
            'min': [0.0, 0.0, 0.0], 'max': [1.0, 1.0, 0.0],
        }],
        'bufferViews': [{'buffer': 0, 'byteLength': len(positions), 'target': 34962}],
        'buffers': [{'byteLength': len(positions)}],
    }
    json_chunk = json.dumps(doc, separators=(',', ':')).encode()
    json_chunk += b' ' * ((4 - len(json_chunk) % 4) % 4)
    bin_chunk = positions + b'\x00' * ((4 - len(positions) % 4) % 4)

    body = struct.pack('<I4s', len(json_chunk), b'JSON') + json_chunk
    body += struct.pack('<I4s', len(bin_chunk), b'BIN\x00') + bin_chunk
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 12 + len(body)) + body)


def _prompt_of(job: dict[str, Any]) -> str:
    payload = job['payload']
    if job['sourceType'] in ('text', 'script') and payload.get('promptMode') == 'verbatim':
        return payload.get('prompt', '')
    config = payload.get('sceneConfig') or {}
    parts = [
        payload.get('sceneName', ''),
        payload.get('scenePurpose', ''),
        payload.get('prompt', ''),
        '场景类型：' + str(config.get('sceneType', '')),
        '关键元素：' + '、'.join(config.get('keyElements') or []),
        '避免元素：' + '、'.join(config.get('avoidElements') or []),
        '视觉风格：' + '、'.join(config.get('visualStyle') or []),
    ]
    return '；'.join(p for p in parts if p and p.strip())


def _preview_caption(job: dict[str, Any]) -> str:
    if job['sourceType'] == 'script':
        return str(job['payload'].get('sceneName') or '3D scene')
    return _prompt_of(job)


# ---------------------------------------------------------------- mock


def _backend_mock(job, workdir: Path, timeout_s: int, report: Report) -> dict[str, Any]:
    for step, progress in ((3, 20), (3, 45), (3, 80)):
        time.sleep(step)
        report(progress)

    _placeholder_glb(workdir / 'model.glb')
    _placeholder_preview(workdir / 'preview.png', _preview_caption(job))
    return {
        'model_file': workdir / 'model.glb',
        'preview_file': workdir / 'preview.png',
        'notes': 'mock 后端：协议联调用，未真正调用混元模型',
    }


# ---------------------------------------------------------------- http


def _looks_like_model(url: str) -> bool:
    lowered = url.lower().split('?')[0]
    return lowered.endswith(('.glb', '.gltf', '.ply', '.obj', '.fbx', '.zip'))


def _walk_urls(node: Any):
    if isinstance(node, dict):
        for value in node.values():
            yield from _walk_urls(value)
    elif isinstance(node, list):
        for value in node:
            yield from _walk_urls(value)
    elif isinstance(node, str) and node.startswith(('http://', 'https://')):
        yield node


def _backend_http(job, workdir: Path, timeout_s: int, report: Report,
                  check_cancelled: Callable[[], None]) -> dict[str, Any]:
    """
    适配你自建的 HTTP 服务（把 World 包成 API 时用）。环境变量：

      HUNYUAN_API_URL       必填，例如 http://127.0.0.1:8081/generate
      HUNYUAN_STATUS_URL    可选，若提交只返回 uid，用这个地址轮询（含 {uid} 占位）
      HUNYUAN_API_KEY       可选，作为 Authorization: Bearer 传给对方
      HUNYUAN_IMAGE_FIELD   可选，上传文件字段名，默认 image
      HUNYUAN_TEXT_FIELD    可选，文本字段名，默认 text
    """
    api_url = os.environ.get('HUNYUAN_API_URL', '').strip()
    if not api_url:
        raise BackendError('未配置 HUNYUAN_API_URL', 'INTERNAL_ERROR')

    headers: dict[str, str] = {}
    if os.environ.get('HUNYUAN_API_KEY'):
        headers['Authorization'] = f'Bearer {os.environ["HUNYUAN_API_KEY"]}'

    prompt = _prompt_of(job)
    image_paths = [Path(item) for item in job['payload'].get('localImages', [])]
    for index, url in enumerate(job['payload'].get('imageUrls') or []):
        dest = workdir / f'input_{index}{Path(url.split("?")[0]).suffix or ".png"}'
        report(8 + index * 2)
        image_paths.append(_download(url, dest, timeout_s, check_cancelled))

    report(20)
    files = []
    for path in image_paths[:5]:
        files.append((os.environ.get('HUNYUAN_IMAGE_FIELD', 'image'),
                      (path.name, path.read_bytes(), 'application/octet-stream')))
    data = {os.environ.get('HUNYUAN_TEXT_FIELD', 'text'): prompt}

    with httpx.Client(timeout=timeout_s, follow_redirects=True) as client:
        resp = client.post(api_url, data=data, files=files or None, headers=headers)
        if resp.status_code >= 400:
            raise BackendError(f'模型服务返回 HTTP {resp.status_code}', 'UPSTREAM_REJECTED')
        try:
            body = resp.json()
        except Exception as exc:  # noqa: BLE001
            raise BackendError('模型服务未返回 JSON', 'RESULT_MISSING') from exc

        if not isinstance(body, dict):
            raise BackendError('模型服务返回了无效的提交结果', 'RESULT_MISSING')
        nested = body.get('data')
        uid = body.get('uid') or body.get('job_id') or (nested.get('uid') if isinstance(nested, dict) else None)
        status_url = os.environ.get('HUNYUAN_STATUS_URL', '').strip()
        if uid and not any(_looks_like_model(u) for u in _walk_urls(body)):
            if not status_url:
                raise BackendError('模型服务返回异步作业，但未配置查询接口', 'INTERNAL_ERROR')
            deadline = time.monotonic() + timeout_s
            while time.monotonic() < deadline:
                time.sleep(2)
                check_cancelled()
                remaining = max(0.1, deadline - time.monotonic())
                poll = client.get(status_url.format(uid=uid), headers=headers, timeout=remaining)
                if poll.status_code >= 400:
                    raise BackendError(f'模型服务查询返回 HTTP {poll.status_code}', 'UPSTREAM_REJECTED')
                try:
                    body = poll.json() if poll.content else {}
                except ValueError as exc:
                    raise BackendError('模型服务返回了无效的作业状态', 'RESULT_MISSING') from exc
                if not isinstance(body, dict):
                    raise BackendError('模型服务返回了无效的作业状态', 'RESULT_MISSING')
                if any(_looks_like_model(u) for u in _walk_urls(body)):
                    break
                status = str(body.get('status', '')).lower()
                if status in ('failed', 'error', 'cancelled', 'canceled'):
                    raise BackendError('模型服务报告作业失败或取消', 'UPSTREAM_FAILED')
                if status in ('succeeded', 'success', 'completed'):
                    raise BackendError('模型服务已完成但未提供模型文件', 'RESULT_MISSING')
                progress = body.get('progress')
                if isinstance(progress, (int, float)) and 0 <= progress <= 100:
                    report(25 + int(progress * 0.64))
            else:
                raise BackendError('等待模型服务返回结果超时', 'TIMEOUT')

    report(90)
    model_url = next((u for u in _walk_urls(body) if _looks_like_model(u)), None)
    if not model_url:
        raise BackendError('模型服务未返回模型地址', 'RESULT_MISSING')

    model_file = workdir / 'model.glb'
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=True) as client:
            with client.stream('GET', model_url) as resp, model_file.open('wb') as out:
                resp.raise_for_status()
                for chunk in resp.iter_bytes(1 << 16):
                    check_cancelled()
                    out.write(chunk)
    except (httpx.HTTPError, OSError) as exc:
        raise BackendError('模型文件下载或写入失败', 'RESULT_DOWNLOAD_FAILED') from exc

    preview_file = workdir / 'preview.png'
    preview_url = next(
        (u for u in _walk_urls(body) if any(k in u.lower() for k in ('preview', 'thumb', 'render', 'pano'))),
        None,
    )
    got_preview = False
    if preview_url:
        try:
            with httpx.Client(timeout=60, follow_redirects=True) as client:
                preview_file.write_bytes(client.get(preview_url).content)
            got_preview = True
        except Exception:  # noqa: BLE001
            got_preview = False
    if not got_preview:
        _placeholder_preview(preview_file, _preview_caption(job))

    return {
        'model_file': model_file,
        'preview_file': preview_file,
        'notes': f'混元生成完成（{job["sourceType"]} 输入）',
    }


# ---------------------------------------------------------------- world


# 平台传的是中文关键元素；GroundingDINO 只吃英文标签，这里做一层常见场景词映射
_LABEL_MAP = {
    '课桌': 'desk', '书桌': 'desk', '桌子': 'table', '椅子': 'chair', '凳子': 'stool',
    '黑板': 'blackboard', '白板': 'whiteboard', '讲台': 'podium', '书架': 'bookshelf',
    '柜子': 'cabinet', '沙发': 'sofa', '床': 'bed', '地毯': 'carpet', '窗帘': 'curtain',
    '窗户': 'window', '门': 'door', '灯': 'lamp', '吊灯': 'chandelier',
    '玩具': 'toys', '积木': 'blocks', '绘本': 'books', '书本': 'books', '流程卡': 'card',
    '材料托盘': 'tray', '绿植': 'plant', '花': 'flower', '植物': 'plant',
    '树': 'tree', '树木': 'tree', '草丛': 'grass', '草地': 'grass', '石头': 'stone',
    '雕塑': 'sculpture', '墙': 'wall', '围栏': 'fence', '台阶': 'stairs',
    '滑梯': 'slide', '秋千': 'swing',
}
_INDOOR_HINTS = ('教室', '课堂', '室内', '客厅', '卧室', '房间', '厨房', '走廊', '办公室', '休息区', '餐厅', '洗手间')


def _emitter_labels(job: dict[str, Any]) -> tuple[list[str], list[str]]:
    """把 sceneConfig.keyElements 转成两组英文前景标签。"""
    env1 = os.environ.get('HUNYUANWORLD_LABELS_FG1', '').strip()
    env2 = os.environ.get('HUNYUANWORLD_LABELS_FG2', '').strip()
    if env1 or env2:
        split = lambda raw: [x.strip() for x in raw.split(',') if x.strip()]  # noqa: E731
        return split(env1), split(env2)

    config = job['payload'].get('sceneConfig') or {}
    raw = list(config.get('keyElements') or [])
    mapped: list[str] = []
    for item in raw:
        key = str(item).strip()
        label = _LABEL_MAP.get(key)
        if not label:
            for zh, en in _LABEL_MAP.items():
                if zh in key:
                    label = en
                    break
        if label and label not in mapped:
            mapped.append(label)

    limit = int(os.environ.get('HUNYUANWORLD_MAX_LABELS', '6'))
    mapped = mapped[:limit]
    half = max(1, len(mapped) // 2) if mapped else 0
    return mapped[:half], mapped[half:] if mapped else []


def _scene_class(job: dict[str, Any]) -> str:
    forced = os.environ.get('HUNYUANWORLD_CLASSES', '').strip().lower()
    if forced in ('indoor', 'outdoor'):
        return forced
    config = job['payload'].get('sceneConfig') or {}
    text = f"{config.get('sceneType', '')}{job['payload'].get('sceneName', '')}"
    return 'indoor' if any(h in text for h in _INDOOR_HINTS) else 'outdoor'


def _people_allowed() -> bool:
    """是否允许画面出现人物。默认 0：只生成空场景。

    孤独症训练用图需要「同一间教室、固定布局」，画面里出现人物会引入不可控变量
    （表情、姿态、人数），也不利于后续做情境插图。需要人物时设 HUNYUANWORLD_ALLOW_PEOPLE=1。
    """
    return os.environ.get('HUNYUANWORLD_ALLOW_PEOPLE', '0') == '1'


_PERSON_WORDS = (
    '老师', '教师', '孩子', '儿童', '幼儿', '小朋友', '家长', '同学', '同伴',
    '医生', '治疗师', '护士', '人物', '人像', '人脸', '笑脸', '陌生人',
)

# 含有"人物词"但整体是地点/设施的复合词：替换成中性词再判定
# （直接删除会残留"医生"，仍被当成人物）
_NON_PERSON_REPLACEMENTS = {
    '幼儿园': '场所',
    '儿童医院': '场所',
    '儿童乐园': '场所',
    '儿科': '科室',
    '诊室': '房间',
    '儿童区': '区域',
    '儿童角': '角落',
    '儿童床': '家具',
    '儿童椅': '家具',
}

# 人物动作：出现这些词才说明画面里真的站着/坐着一个人
_PERSON_ACTIONS = (
    '站', '蹲', '坐', '走', '跑', '躺', '微笑', '笑', '说', '讲解', '看', '等',
    '抱', '拿', '递', '指', '哭', '喊', '问', '答', '招手', '点头', '转身', '迎接',
)

# 人物词后面紧跟这些字，说的是物品或房间
_OBJECT_CHARS = set('画作椅桌床玩书读服用区角柜室园院房台门窗')


def _is_person_element(text: str) -> bool:
    """判断一段中文里是否描述"有个人"。

    两个条件任一成立才算人物：
      1. 人物词后面 3 个字内出现动作动词（老师站/孩子蹲/小朋友围坐）
      2. 人物词后面 2 个字内没有物品/房间类字（老师 -> 人物；儿童画作 -> 物品）
    """
    cleaned = text
    for phrase, neutral in _NON_PERSON_REPLACEMENTS.items():
        cleaned = cleaned.replace(phrase, neutral)
    for word in _PERSON_WORDS:
        idx = cleaned.find(word)
        if idx < 0:
            continue
        tail = cleaned[idx + len(word): idx + len(word) + 3]
        if any(action in tail for action in _PERSON_ACTIONS):
            return True
        if not any(ch in _OBJECT_CHARS for ch in tail[:2]):
            return True
    return False


# ---------------------------------------------------------------------------
# 中文 → 英文 结构化翻译
#
# 为什么要翻：FLUX 是英文原生模型，实测同一张卡、同样参数下，
#   中文提示词 → 生成出"酒店大堂/中式厅堂"之类跑偏画面；
#   换成英文提示词 → 能准确生成"幼儿园教室"（米白墙、木门、白板、地垫）。
# 平台的场景字段是有限枚举（8 种场景类型 / 6 种风格 / 5 种感官项），
# 所以可以离线维护一张表，不依赖任何在线翻译服务。
# 未收录的字段直接丢弃——中文留在提示里只会变成噪声。
# ---------------------------------------------------------------------------
_SCENE_TYPE_EN = {
    '幼儿园教室': 'a bright empty kindergarten classroom',
    '小学课堂': 'an empty primary school classroom',
    '家庭客厅': 'an empty cozy family living room',
    '活动游戏区': 'an empty children activity play area',
    '社区超市': 'an empty neighborhood supermarket aisle',
    '户外公园': 'an empty quiet outdoor park',
    '安静休息区': 'a calm empty quiet rest corner',
    '教室': 'a bright empty classroom',
    '走廊': 'an empty school corridor',
    '门诊室': 'an empty quiet clinic room',
}

_TERM_EN = {
    '木门框': 'light wooden door frame',
    '米白色墙面': 'cream white walls',
    '白色墙面': 'white walls',
    '浅色墙面': 'light colored walls',
    '软垫': 'soft floor mats',
    '地垫': 'floor mats',
    '地毯': 'rug',
    '门口': 'doorway',
    '门': 'door',
    '窗': 'windows',
    '窗户': 'windows',
    '窗帘': 'curtains',
    '白板': 'whiteboard',
    '黑板': 'blackboard',
    '桌子': 'table',
    '点心桌': 'snack table',
    '餐桌': 'dining table',
    '椅子': 'chairs',
    '书架': 'bookshelf',
    '书柜': 'bookcase',
    '储物柜': 'storage cabinets',
    '柜子': 'cabinet',
    '玩具': 'toys',
    '积木': 'building blocks',
    '绘本': 'picture books',
    '儿童画作': 'childrens drawings on the wall',
    '画作': 'wall art',
    '教具': 'teaching aids',
    '洗手台': 'wash basin',
    '水槽': 'sink',
    '床': 'bed',
    '沙发': 'sofa',
    '电视': 'television',
    '小厨房': 'play kitchen',
    '绿植': 'indoor plants',
    '盆栽': 'potted plants',
    '灯': 'ceiling lights',
    '空调': 'air conditioner',
    '时钟': 'wall clock',
    '台阶': 'low steps',
    '滑梯': 'slide',
    '秋千': 'swing',
    '沙池': 'sandbox',
    '货架': 'shelves',
    '收银台': 'checkout counter',
    '长椅': 'bench',
    '树木': 'trees',
    '草地': 'lawn',
    '垫子': 'cushions',
    '收纳筐': 'storage baskets',
    '玩具架': 'toy shelf',
    '围栏': 'low fence',
}

_STYLE_EN = {
    '自然柔和': 'soft natural colors',
    '简洁明快': 'clean and bright',
    '温暖居家': 'warm homely atmosphere',
    '低饱和配色': 'low saturation muted colors',
    '低饱和': 'low saturation muted colors',
    '写实风格': 'photorealistic',
    '轻插画风格': 'soft illustrative style',
    '温暖': 'warm tones',
    '温暖柔和': 'warm soft tones',
    '柔和': 'soft tones',
}

_SENSORY_EN = {
    '减少视觉干扰': 'minimal visual clutter',
    '柔和自然光': 'soft natural daylight',
    '安静无噪音': 'quiet calm atmosphere',
    '色彩对比适中': 'moderate color contrast',
    '空间动线清晰': 'clear open layout',
}

_AVOID_EN = {
    '强光': 'harsh glare',
    '强闪烁灯光': 'flashing lights',
    '拥挤的人群': 'crowds',
    '人群': 'crowds',
    '杂乱的物品': 'clutter',
    '危险物品': 'hazardous objects',
    '昏暗': 'dim lighting',
    '刺眼颜色': 'harsh saturated colors',
}


def _has_cjk(text: str) -> bool:
    return any('\u4e00' <= ch <= '\u9fff' for ch in text)


def _zh_terms_to_en(items: Any, table: dict[str, str], limit: int = 4) -> list[str]:
    """把一组中文短语翻成英文；翻不出来的直接丢弃。

    先查整词，再做最长匹配替换（处理"浅色木门框和软垫"这类复合短语），
    替换后仍残留中文的就丢掉——留着只会污染 CLIP 的文本编码。
    """
    out: list[str] = []
    for raw in items or []:
        text = str(raw).strip()
        if not text:
            continue
        if text in table:
            mapped = table[text]
        else:
            replaced = text
            for zh in sorted(table, key=len, reverse=True):
                if zh in replaced:
                    replaced = replaced.replace(zh, ' ' + table[zh] + ' ')
            replaced = ' '.join(replaced.split())
            if _has_cjk(replaced):
                continue
            mapped = replaced
        if mapped and mapped not in out:
            out.append(mapped)
        if len(out) >= limit:
            break
    return out


def _scene_type_en(config: dict[str, Any], head: str) -> str:
    scene_type = str(config.get('sceneType') or '').strip()
    theme = str(config.get('theme') or '').strip()
    for key in (scene_type, theme):
        if key and key in _SCENE_TYPE_EN:
            return _SCENE_TYPE_EN[key]
    # 兜底：按关键词猜
    merged = f'{theme}{scene_type}{head}'
    if '教室' in merged or '课堂' in merged or '幼儿园' in merged:
        return 'a bright empty classroom'
    if '客厅' in merged or '家庭' in merged:
        return 'an empty cozy living room'
    if '公园' in merged or '户外' in merged or '操场' in merged:
        return 'an empty quiet outdoor space'
    if '超市' in merged or '商店' in merged:
        return 'an empty store aisle'
    return ''


def _panorama_prompt(job: dict[str, Any], scene_class: str) -> str:
    """拼装给 World 1.0 的全景描述。

    文生场景的文字描述放在开头，结构化选项补充环境元素和风格。
    脚本的结构化模式优先使用场景类型，减少脚本中的人物动作进入画面。
    """
    payload = job['payload']
    config = payload.get('sceneConfig') or {}
    if job['sourceType'] in ('text', 'script') and payload.get('promptMode') == 'verbatim':
        return _prompt_of(job)
    description = str(payload.get('prompt') or '').strip()
    use_description = job['sourceType'] == 'text' and bool(description)
    allow_people = _people_allowed()

    parts: list[str] = []
    if not use_description:
        head = description or str(payload.get('sceneName') or '').strip()
        subject = _scene_type_en(config, head) or head[:120]
        if subject:
            parts.append(subject)

    # 2) 关键环境元素（默认剔除人物类元素）
    raw_elements = [str(x).strip() for x in (config.get('keyElements') or []) if str(x).strip()]
    if not allow_people:
        raw_elements = [e for e in raw_elements if not _is_person_element(e)]
    elements_en = _zh_terms_to_en(raw_elements, _TERM_EN, limit=4)
    if elements_en:
        parts.append('with ' + ', '.join(elements_en))

    # 3) 风格 / 感官偏好
    styles_en = _zh_terms_to_en(config.get('visualStyle'), _STYLE_EN, limit=2)
    if styles_en:
        parts.append(', '.join(styles_en))
    sensory_en = _zh_terms_to_en(config.get('sensoryPrefs'), _SENSORY_EN, limit=2)
    if sensory_en:
        parts.append(', '.join(sensory_en))

    # 默认光照和布置仅用于结构化提示，避免与文字描述冲突。
    if not use_description:
        parts.append('soft daylight, clean and tidy')
    if not allow_people:
        parts.append('no people')

    parts.append('360 degree equirectangular panorama, seamless left-right edges, photorealistic')
    text = ', '.join(p for p in parts if p)
    # 去掉重复片段（例如风格里写了 photorealistic，收尾又写了一次）
    seen: set[str] = set()
    deduped: list[str] = []
    for chunk in text.split(', '):
        key = chunk.strip().lower()
        if not key or key in seen:
            continue
        seen.add(key)
        deduped.append(chunk.strip())
    structured_prompt = ', '.join(deduped)[:400]
    return f'{description}, {structured_prompt}' if use_description else structured_prompt


def _negative_prompt(job: dict[str, Any]) -> str:
    """把 .env 的负向提示与场景配置里的 avoidElements 合并成一句。

    默认拒绝人物：即便正面描述漏了，也在负向里压住人脸/人体，保证出的是空场景。
    """
    parts: list[str] = []
    env_neg = os.environ.get('HUNYUANWORLD_NEGATIVE_PROMPT', '').strip()
    if env_neg:
        parts.append(env_neg)
    config = job['payload'].get('sceneConfig') or {}
    avoids_en = _zh_terms_to_en(config.get('avoidElements'), _AVOID_EN, limit=4)
    parts.extend(avoids_en)
    if not _people_allowed():
        parts.append('people, human, person, face, crowd')
    parts.append('blurry, low quality, watermark, text, overexposed, distorted')
    return ', '.join(p for p in parts if p)


def _run_stage(cmd: list[str], cwd: Path, log_file: Path, timeout_s: int, stage: str,
               check_cancelled: Callable[[], None], gpu_device: str | None = None) -> None:
    env = dict(os.environ)
    if gpu_device is not None:
        env.setdefault('CUDA_DEVICE_ORDER', 'PCI_BUS_ID')
        env['CUDA_VISIBLE_DEVICES'] = gpu_device
    env.setdefault('PYTHONUNBUFFERED', '1')
    code = 'PANORAMA' if stage == 'panogen' else 'SCENE_RECONSTRUCTION'
    check_cancelled()
    with log_file.open('ab') as log:
        log.write(f'\n=== {stage} ===\n'.encode())
        log.flush()
        try:
            proc = subprocess.Popen(cmd, cwd=str(cwd), env=env, stdout=log, stderr=subprocess.STDOUT,
                                    start_new_session=os.name != 'nt')
        except OSError as exc:
            raise BackendError('无法启动模型，请检查 Python 环境和模型依赖', 'MODEL_CONFIG_ERROR') from exc

        deadline = time.monotonic() + timeout_s
        try:
            while proc.poll() is None:
                check_cancelled()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise BackendError(f'{stage} 超时（{timeout_s}s）', f'{code}_TIMEOUT')
                try:
                    proc.wait(timeout=min(1, remaining))
                except subprocess.TimeoutExpired:
                    continue
        except (JobCancelled, BackendError):
            if proc.poll() is None:
                if os.name == 'nt':
                    try:
                        subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'],
                                       capture_output=True, timeout=5)
                    except (OSError, subprocess.TimeoutExpired):
                        pass
                    if proc.poll() is None:
                        proc.kill()
                else:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                proc.wait()
            raise
    if proc.returncode != 0:
        with log_file.open('rb') as log:
            log.seek(max(0, log_file.stat().st_size - 16384))
            tail = log.read().decode('utf-8', errors='ignore').lower()
        if 'out of memory' in tail:
            raise BackendError('模型运行时内存不足', 'MODEL_MEMORY_EXHAUSTED')
        if any(hint in tail for hint in ('modulenotfounderror', 'no module named', 'no such file or directory')):
            raise BackendError('模型依赖或文件缺失', 'MODEL_CONFIG_ERROR')
        raise BackendError(f'{stage} 失败（exit {proc.returncode}），详见作业日志', f'{code}_FAILED')


def _merge_to_glb(ply_files: list[Path], out_glb: Path) -> str | None:
    """把分层 PLY 合成一个 GLB，方便浏览器和后续引擎直接加载。"""
    try:
        import trimesh
    except Exception:  # noqa: BLE001
        return None
    try:
        meshes = []
        for path in ply_files:
            loaded = trimesh.load(str(path), force='mesh')
            if isinstance(loaded, trimesh.Scene):
                loaded = trimesh.util.concatenate([g for g in loaded.geometry.values()])
            if loaded is not None and len(loaded.vertices):
                meshes.append(loaded)
        if not meshes:
            return None
        merged = trimesh.util.concatenate(meshes) if len(meshes) > 1 else meshes[0]
        merged.export(str(out_glb))
        return f'{len(meshes)} 层网格合并，{len(merged.vertices)} 顶点'
    except Exception:  # noqa: BLE001
        return None


_VIEWER_HTML = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<title>场景预览</title>
<style>
html,body{margin:0;height:100%;background:#f5f8fc;font-family:system-ui,sans-serif}
#hint{position:absolute;left:16px;top:14px;color:#334155;font-size:13px;line-height:1.6}
#hint b{font-weight:500}
</style></head><body>
<div id="hint"><b>拖动旋转 · 滚轮缩放 · 右键平移</b><br />模型加载中…</div>
<script type="importmap">
{"imports":{"three":"/static/three/three.module.js","three/addons/":"/static/three/jsm/"}}
</script>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const hint = document.getElementById('hint');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf5f8fc);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.1));
const dir = new THREE.DirectionalLight(0xffffff, 1.2);
dir.position.set(3, 6, 4);
scene.add(dir);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
new GLTFLoader().load('model.glb', (gltf) => {
  const root = gltf.scene;
  scene.add(root);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3()).length() || 1;
  const center = box.getCenter(new THREE.Vector3());
  controls.target.copy(center);
  camera.position.copy(center).add(new THREE.Vector3(size * 0.5, size * 0.35, size * 0.5));
  camera.near = size / 1000; camera.far = size * 20; camera.updateProjectionMatrix();
  controls.update();
  hint.innerHTML = '<b>拖动旋转 · 滚轮缩放 · 右键平移</b>';
}, undefined, (err) => {
  hint.innerHTML = '<b>模型加载失败</b><br />' + err;
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
(function loop(){ requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); })();
</script></body></html>
"""


_RECONSTRUCTION_RETRY_CODES = {
    'SCENE_RECONSTRUCTION_FAILED', 'MODEL_MEMORY_EXHAUSTED', 'MODEL_CONFIG_ERROR',
}
RunReconstruction = Callable[[str, Path, str, str | None, list[str]], None]


def _log_reconstruction_fallback(log_file: Path, stage: str, error: BackendError) -> None:
    with log_file.open('a', encoding='utf-8') as log:
        log.write(f'\n{stage} 回退到单卡流程 ({error.code})\n')


def _run_adaptive_reconstruction(
    panorama: Path, seed: str, scene_class: str, has_foreground: bool, scene_options: list[str],
    primary: str, gpu_slots: GpuSlots, run: RunReconstruction, log_file: Path,
) -> None:
    adapter_dir = Path(__file__).resolve().parent
    with TemporaryDirectory(dir=panorama.parent, prefix='.rebuild-') as staging:
        output = Path(staging)
        direct = scene_class == 'indoor' and not has_foreground
        if not direct:
            shard_sky = scene_class == 'outdoor' and '--cache' not in scene_options
            layer_args = ['--image_path', str(panorama), *scene_options]
            with gpu_slots.borrow(int(shard_sky), SKY_FREE_MIB, primary=primary) as helpers:
                if helpers:
                    layer_args.append('--shard-sky')
                run(str(adapter_dir / 'world_layers.py'), output, 'scenegen_layers',
                    ','.join((primary, *helpers)), layer_args)

        compose = str(adapter_dir / 'parallel_reconstruct.py')
        compose_args = ['--seed', seed]
        if direct:
            compose_args += ['--image_path', str(panorama)]
        retry = None
        with gpu_slots.borrow(5, RECONSTRUCTION_FREE_MIB, primary=primary) as helpers:
            try:
                run(compose, output, 'scenegen_reconstruct', ','.join((primary, *helpers)), compose_args)
            except BackendError as exc:
                if not helpers or exc.code not in _RECONSTRUCTION_RETRY_CODES:
                    raise
                retry = exc
        if retry is not None:
            _log_reconstruction_fallback(log_file, '多卡重建', retry)
            run(compose, output, 'scenegen_reconstruct_single_gpu', primary, compose_args)
        if not next(output.glob('mesh_layer*.ply'), None):
            raise BackendError('重建没有生成场景网格', 'SCENE_RECONSTRUCTION_FAILED')
        for artifact in output.iterdir():
            artifact.replace(panorama.parent / artifact.name)


def _backend_world(job, workdir: Path, timeout_s: int, report: Report,
                   check_cancelled: Callable[[], None], gpu_device: str | None = None,
                   gpu_slots: GpuSlots | None = None) -> dict[str, Any]:
    """
    HunyuanWorld-1.0：两步 CLI。
      1) demo_panogen.py  文/图 → 全景图 panorama.png
      2) demo_scenegen.py 全景图 → 分层网格 mesh_layer*.ply

    环境变量见 .env.example 的 HUNYUANWORLD_* 段。
    """
    repo = os.environ.get('HUNYUANWORLD_DIR', '').strip()
    if not repo:
        raise BackendError(
            '未配置 HUNYUANWORLD_DIR（HunyuanWorld-1.0 仓库路径），'
            '例如 /opt/HunyuanWorld-1.0',
            'INTERNAL_ERROR',
        )
    repo_path = Path(repo)
    if not (repo_path / 'demo_panogen.py').exists():
        raise BackendError(f'HUNYUANWORLD_DIR 下找不到 demo_panogen.py：{repo}', 'INTERNAL_ERROR')

    python = os.environ.get('HUNYUANWORLD_PYTHON', '').strip() or 'python3'
    gen_dir = workdir / 'world'
    gen_dir.mkdir(parents=True, exist_ok=True)
    log_file = workdir / 'generation.log'

    scene_class = _scene_class(job)
    fg1, fg2 = _emitter_labels(job)
    accel: list[str] = []
    if os.environ.get('HUNYUANWORLD_FP8', '1') == '1':
        accel += ['--fp8_gemm', '--fp8_attention']
    if os.environ.get('HUNYUANWORLD_CACHE', '0') == '1':
        accel += ['--cache']
    seed = os.environ.get('HUNYUANWORLD_SEED', '42')

    # ---- 1. 全景图
    report(10)
    image_urls = job['payload'].get('imageUrls') or []
    local_images = [Path(p) for p in (job['payload'].get('localImages') or []) if Path(p).exists()]
    pano_cmd = [python, 'demo_panogen.py', '--output_path', str(gen_dir), '--seed', seed, *accel]
    if local_images:
        # 图生 3D：页面直传的图片就在本机，不用再绕公网下载
        pano_cmd += ['--image_path', str(local_images[0]),
                     '--prompt', _prompt_of(job) or _panorama_prompt(job, scene_class)]
    elif image_urls:
        input_image = _download(image_urls[0], workdir / 'input.png', timeout_s, check_cancelled)
        pano_cmd += ['--image_path', str(input_image), '--prompt', _prompt_of(job)]
    else:
        pano_cmd += ['--prompt', _panorama_prompt(job, scene_class)]
    neg = _negative_prompt(job)
    if neg:
        pano_cmd += ['--negative_prompt', neg]

    pano_timeout = int(os.environ.get('HUNYUANWORLD_PANO_TIMEOUT_S', str(timeout_s)))
    _run_stage(pano_cmd, repo_path, log_file, pano_timeout, 'panogen', check_cancelled, gpu_device)

    panorama = gen_dir / 'panorama.png'
    if not panorama.exists():
        raise BackendError('panogen 结束但未找到 panorama.png，请查看作业日志', 'PANORAMA_FAILED')
    report(55)

    # ---- 2. 场景重建
    scene_options = ['--classes', scene_class, *accel]
    if fg1:
        scene_options += ['--labels_fg1', *fg1]
    if fg2:
        scene_options += ['--labels_fg2', *fg2]

    scene_timeout = int(os.environ.get('HUNYUANWORLD_SCENE_TIMEOUT_S', str(timeout_s)))
    scene_deadline = time.monotonic() + scene_timeout

    def reconstruct(script: str, output: Path, stage: str, devices: str | None, options: list[str]) -> None:
        remaining = math.ceil(scene_deadline - time.monotonic())
        if remaining <= 0:
            raise BackendError('场景重建超时', 'SCENE_RECONSTRUCTION_TIMEOUT')
        cmd = [python, script, '--output_path', str(output), *options]
        _run_stage(cmd, repo_path, log_file, remaining, stage, check_cancelled, devices)
        check_cancelled()

    used_adaptive = False
    if gpu_device is not None and gpu_slots is not None and adaptive_gpu_enabled():
        try:
            _run_adaptive_reconstruction(
                panorama, seed, scene_class, bool(fg1 or fg2), scene_options, gpu_device,
                gpu_slots, reconstruct, log_file,
            )
            used_adaptive = True
        except BackendError as exc:
            if exc.code not in _RECONSTRUCTION_RETRY_CODES:
                raise
            _log_reconstruction_fallback(log_file, '按需分层重建', exc)
    if not used_adaptive:
        reconstruct('demo_scenegen.py', gen_dir, 'scenegen', gpu_device,
                    ['--image_path', str(panorama), '--seed', seed, *scene_options])
    report(85)

    layers = sorted(gen_dir.glob('mesh_layer*.ply'), key=lambda p: int(re.search(r'(\d+)', p.stem).group(1)))
    if not layers:
        raise BackendError('scenegen 结束但未找到 mesh_layer*.ply，请查看作业日志', 'SCENE_RECONSTRUCTION_FAILED')

    # ---- 3. 结果整理
    model_file = workdir / 'model.glb'
    merge_note = _merge_to_glb(layers, model_file)
    model_name = 'model.glb'
    if not merge_note:
        model_name = 'model.ply'
        shutil.copy(layers[0], workdir / model_name)

    shutil.copy(panorama, workdir / 'panorama.png')
    _make_thumbnail(panorama, workdir / 'preview.png')
    (workdir / 'viewer.html').write_text(_VIEWER_HTML, 'utf-8')

    bundle = workdir / 'scene.zip'
    with zipfile.ZipFile(bundle, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.write(panorama, 'panorama.png')
        for layer in layers:
            check_cancelled()
            zf.write(layer, layer.name)
        if model_file.exists():
            zf.write(model_file, 'model.glb')

    notes = (
        f"World 1.0 生成完成：{scene_class}，{len(layers)} 层网格"
        + (f"，标签 {'/'.join(fg1 + fg2)}" if (fg1 or fg2) else "，未分层前景")
        + (f"；{merge_note}" if merge_note else "；GLB 合并失败，已回退为 PLY")
    )
    return {
        'model_file': workdir / model_name,
        'model_name': model_name,
        'preview_file': workdir / 'preview.png',
        'scene_file': bundle,
        'scene_page': 'viewer.html',
        'notes': notes,
        'resolution': '1920 × 960 全景',
    }


def _make_thumbnail(panorama: Path, dest: Path) -> None:
    """全景图 2:1 直接当预览图偏扁，居中裁成 16:9 更适合卡片展示。"""
    from PIL import Image

    img = Image.open(panorama).convert('RGB')
    width, height = img.size
    target_h = min(height, int(width * 9 / 16))
    top = max(0, (height - target_h) // 2)
    img.crop((0, top, width, top + target_h)).resize((1280, 720)).save(dest, 'PNG')


# ---------------------------------------------------------------- 入口


def generate_with_backend(*, job, workdir: Path, public_base_url: str, route_prefix: str,
                          report: Report, timeout_s: int, check_cancelled: Callable[[], None],
                          gpu_device: str | None = None, gpu_slots: GpuSlots | None = None) -> dict[str, Any]:
    backend = os.environ.get('HUNYUAN_BACKEND', 'mock').strip().lower()
    workdir.mkdir(parents=True, exist_ok=True)

    if backend == 'mock':
        out = _backend_mock(job, workdir, timeout_s, report)
    elif backend == 'http':
        try:
            out = _backend_http(job, workdir, timeout_s, report, check_cancelled)
        except httpx.TimeoutException as exc:
            raise BackendError('模型服务请求超时', 'TIMEOUT') from exc
        except httpx.RequestError as exc:
            raise BackendError('无法连接模型服务', 'UPSTREAM_UNREACHABLE') from exc
    elif backend == 'world':
        out = _backend_world(job, workdir, timeout_s, report, check_cancelled, gpu_device, gpu_slots)
    else:
        raise BackendError(f'未知 HUNYUAN_BACKEND：{backend}', 'INTERNAL_ERROR')

    files_base = f'{public_base_url}/files/{job["jobId"]}'
    result: dict[str, Any] = {
        'model_url': f'{files_base}/{out.get("model_name", "model.glb")}',
        'preview_url': f'{files_base}/{Path(out["preview_file"]).name}',
        'notes': out.get('notes', ''),
        'resolution': out.get('resolution', '未提供'),
    }
    if out.get('scene_file'):
        result['scene_file_url'] = f'{files_base}/{Path(out["scene_file"]).name}'
    panorama = Path(out['preview_file']).with_name('panorama.png')
    if panorama.is_file():
        result['panorama_url'] = f'{files_base}/{panorama.name}'
    if out.get('scene_page'):
        result['scene_url'] = f'{files_base}/{out["scene_page"]}'
    # 平台侧 schema 只接受「字段缺省」或「合法 http(s) 地址」，返回 null 会被判定为非法响应
    return {key: value for key, value in result.items() if value not in (None, '')}
