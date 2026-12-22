"""
混元世界 HunyuanWorld-1.0 · 场景生成适配器

作用：把「启澄·星耀童行」约定的 2 个接口翻译成 HunyuanWorld-1.0 的 CLI 推理调用。

    POST /jobs            创建作业，立即返回 jobId（真正生成异步进行）
    GET  /jobs/{jobId}    查询状态 / 进度 / 结果

平台侧配置（server/.env）：
    SCENE_PROVIDER=real
    SCENE_PROVIDER_URL=https://<你的服务器>/api/v1
    SCENE_PROVIDER_TOKEN=<与本文 PROVIDER_TOKEN 相同>

启动：
    uvicorn main:app --host 0.0.0.0 --port 8100
"""
from __future__ import annotations

import errno
import json
import logging
import mimetypes
import os
import re
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Header, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from backends import (BackendError, JobCancelled, adaptive_gpu_enabled, allowed_reference_url,
                      generate_with_backend)
from gpu_slots import GpuSlots, PANORAMA_FREE_MIB
from studio import STUDIO_HTML

logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
log = logging.getLogger('adapter')

PROVIDER_TOKEN = os.getenv('PROVIDER_TOKEN', 'dev-token-change-me')
# PUBLIC_BASE_URL=auto 时按请求的 Host / X-Forwarded-Host 推导，隧道地址变了也不用改配置
PUBLIC_BASE_URL = os.getenv('PUBLIC_BASE_URL', 'auto').rstrip('/')
OUTPUT_DIR = Path(os.getenv('OUTPUT_DIR', './outputs')).resolve()
# 私有状态目录：作业索引 + 参考图上传都放这里，绝不通过 /files 对外暴露
STATE_DIR = Path(os.getenv('STATE_DIR') or str(OUTPUT_DIR.parent / 'state')).resolve()
MAX_WORKERS = int(os.getenv('MAX_WORKERS', '1'))
GPU_DEVICES = tuple(value.strip() for value in os.getenv('GPU_WORKER_DEVICES', '').split(',') if value.strip())
if GPU_DEVICES and (len(GPU_DEVICES) != MAX_WORKERS or len(set(GPU_DEVICES)) != len(GPU_DEVICES)
                    or not all(re.fullmatch(r'[0-9]+|GPU-[0-9a-fA-F-]+', value) for value in GPU_DEVICES)):
    raise ValueError('GPU_WORKER_DEVICES 需为与 MAX_WORKERS 数量一致且不重复的显卡编号或 UUID')
ADAPTIVE_GPU = bool(GPU_DEVICES and adaptive_gpu_enabled())
GPU_MIN_FREE_MIB = int(os.getenv('GPU_WORKER_MIN_FREE_MIB', str(PANORAMA_FREE_MIB if ADAPTIVE_GPU else 0)))
GPU_QUEUE_TIMEOUT_S = int(os.getenv('GPU_WORKER_QUEUE_TIMEOUT_S', '1200'))
if GPU_MIN_FREE_MIB < 0 or GPU_QUEUE_TIMEOUT_S <= 0 or (GPU_MIN_FREE_MIB and not GPU_DEVICES):
    raise ValueError('显存检查需要配置显卡列表、非负的显存门槛和正数排队时限')
GENERATION_TIMEOUT_S = int(os.getenv('GENERATION_TIMEOUT_S', '900'))
ROUTE_PREFIX = os.getenv('ROUTE_PREFIX', '/api/v1')       # 与 SCENE_PROVIDER_URL 的路径保持一致
STATIC_DIR = Path(__file__).resolve().parent / 'static'
UPLOAD_DIR = STATE_DIR / 'uploads'
MAX_UPLOAD_BYTES = 16 * 1024 * 1024

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
STATE_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
INDEX_FILE = STATE_DIR / 'jobs.json'
LEGACY_INDEX_FILE = OUTPUT_DIR / 'jobs.json'   # 旧版索引曾挂在公开的 /files 下，启动时迁移并删除

if not PROVIDER_TOKEN or PROVIDER_TOKEN == 'dev-token-change-me':
    log.warning('PROVIDER_TOKEN 为空或仍为默认值：接口未受有效保护，仅限本机联调，切勿暴露到内网/公网')

_lock = threading.Lock()
_jobs: dict[str, dict[str, Any]] = {}
_idempotency: dict[str, str] = {}          # Idempotency-Key -> jobId
_executor = ThreadPoolExecutor(max_workers=MAX_WORKERS)
_gpu_slots = GpuSlots(GPU_DEVICES, GPU_MIN_FREE_MIB)


def _load_jobs() -> None:
    """重启后仍能查询历史作业（平台会继续轮询旧 jobId）。

    旧版索引放在公开的 OUTPUT_DIR/jobs.json：先迁移到私有 STATE_DIR，
    再删除旧文件，避免作业数据（含参考图信息）继续被公开读取。
    进程重启意味着后台执行已丢失：把中断的 queued/generating/pending 作业
    标记为 failed（ADAPTER_RESTARTED），由平台决定是否重试；绝不自动重跑 GPU。
    """
    source = INDEX_FILE if INDEX_FILE.exists() else LEGACY_INDEX_FILE
    if source.exists():
        try:
            data = json.loads(source.read_text('utf-8'))
            _jobs.update(data.get('jobs', {}))
            _idempotency.update(data.get('idempotency', {}))
            log.info('restored %d jobs from %s', len(_jobs), source)
        except Exception as exc:  # noqa: BLE001
            log.warning('failed to restore jobs: %s', exc)
    if LEGACY_INDEX_FILE.exists():
        try:
            LEGACY_INDEX_FILE.unlink()
            log.info('removed legacy public index %s', LEGACY_INDEX_FILE)
        except OSError as exc:
            log.warning('failed to remove legacy public index: %s', exc)

    interrupted = 0
    for job in _jobs.values():
        if job.get('status') in ('queued', 'generating', 'pending'):
            job['status'] = 'failed'
            job['error'] = {
                'code': 'ADAPTER_RESTARTED',
                'message': '适配器服务重启，生成任务被中断，请平台重试',
            }
            job.pop('payload', None)
            job['updatedAt'] = time.time()
            interrupted += 1
    if interrupted:
        log.warning('marked %d interrupted jobs as failed (ADAPTER_RESTARTED)', interrupted)
    if interrupted or source == LEGACY_INDEX_FILE:
        _save_jobs()


def _save_jobs() -> None:
    try:
        tmp = INDEX_FILE.with_suffix('.tmp')
        tmp.write_text(
            json.dumps({'jobs': _jobs, 'idempotency': _idempotency}, ensure_ascii=False),
            'utf-8',
        )
        tmp.replace(INDEX_FILE)
    except Exception as exc:  # noqa: BLE001
        log.warning('failed to persist jobs: %s', exc)


def _check_token(authorization: str | None) -> bool:
    if not PROVIDER_TOKEN:
        return True  # 留空 = 不校验，仅限本机联调
    return bool(authorization) and authorization == f'Bearer {PROVIDER_TOKEN}'


def _public_base(request: Request | None = None) -> str:
    """结果里的文件地址要以「调用方看得见的域名」为准。

    直接写死 IP 会在换隧道 / 换端口后全部失效，所以默认按请求头推导。
    """
    if PUBLIC_BASE_URL and PUBLIC_BASE_URL not in ('auto', 'dynamic'):
        return PUBLIC_BASE_URL
    if request is None:
        return 'http://127.0.0.1:8100'
    proto = request.headers.get('x-forwarded-proto') or request.url.scheme or 'http'
    host = (request.headers.get('x-forwarded-host')
            or request.headers.get('host')
            or request.url.netloc)
    return f'{proto.split(",")[0].strip()}://{host}'.rstrip('/')


def _check_cancelled(job_id: str) -> None:
    with _lock:
        if _jobs[job_id]['status'] == 'cancelled':
            raise JobCancelled()


def _update(job_id: str, **fields: Any) -> bool:
    with _lock:
        job = _jobs.get(job_id)
        if not job or job['status'] == 'cancelled':
            return False
        if all(job.get(key) == value for key, value in fields.items()):
            return True
        job.update(fields)
        job['updatedAt'] = time.time()
        _save_jobs()
        return True


def _run(job_id: str) -> None:
    """后台线程：下载参考图 → 调模型 → 落盘 → 回填结果。"""
    with _lock:
        job = dict(_jobs[job_id])
        if job['status'] == 'cancelled':
            return
    workdir = OUTPUT_DIR / job_id

    started = time.time()

    def report(progress: int, status: str = 'generating') -> None:
        if not _update(job_id, status=status, progress=max(0, min(99, progress))):
            raise JobCancelled()

    def check_cancelled() -> None:
        _check_cancelled(job_id)

    gpu_device = None
    try:
        if GPU_DEVICES:
            try:
                gpu_device = _gpu_slots.acquire(check_cancelled, GPU_QUEUE_TIMEOUT_S)
            except TimeoutError as exc:
                raise BackendError(str(exc), 'GPU_QUEUE_TIMEOUT') from exc
            except RuntimeError as exc:
                raise BackendError(str(exc), 'MODEL_CONFIG_ERROR') from exc
            log.info('job %s assigned to GPU %s', job_id, gpu_device)
        report(5)
        workdir.mkdir(parents=True, exist_ok=True)
        result = generate_with_backend(
            job=job,
            workdir=workdir,
            public_base_url=job.get('publicBaseUrl') or _public_base(),
            route_prefix=ROUTE_PREFIX,
            report=report,
            timeout_s=GENERATION_TIMEOUT_S,
            check_cancelled=check_cancelled,
            gpu_device=gpu_device,
            gpu_slots=_gpu_slots if ADAPTIVE_GPU else None,
        )
        elapsed = round(time.time() - started, 1)
        raw_result = {
            'modelUrl': result.get('model_url'),
            'previewUrl': result.get('preview_url'),
            'panoramaUrl': result.get('panorama_url'),
            'sceneUrl': result.get('scene_url'),
            'sceneFileUrl': result.get('scene_file_url'),
            'resolution': result.get('resolution', '未提供'),
            'notes': result.get('notes', f'混元生成完成，用时 {elapsed}s'),
            'previewSeed': f'hunyuan:{job_id}',
        }
        # 只保留有值的字段：平台 schema 不接受 null，字段缺省才是「未提供」
        finished = _update(
            job_id,
            status='succeeded',
            progress=100,
            result={k: v for k, v in raw_result.items() if v not in (None, '')},
            error=None,
        )
        if finished:
            log.info('job %s succeeded in %ss', job_id, elapsed)
    except JobCancelled:
        log.info('job %s stopped after cancellation', job_id)
    except Exception as exc:  # noqa: BLE001
        script_job = job['sourceType'] == 'script'
        if isinstance(exc, BackendError):
            code = exc.code
        elif isinstance(exc, OSError) and exc.errno == errno.ENOSPC:
            code = 'RESULT_STORAGE_FULL'
        elif isinstance(exc, PermissionError):
            code = 'RESULT_WRITE_FAILED'
        else:
            code = 'GENERATION_FAILED'
        if script_job:
            log.warning('script job %s failed (%s / %s)', job_id, code, type(exc).__name__)
        else:
            log.exception('job %s failed', job_id)
        _update(
            job_id,
            status='failed',
            error={
                'code': code,
                'message': '场景生成失败，请通过错误代码定位失败阶段。' if script_job else str(exc)[:300] or '生成失败',
            },
        )

    finally:
        if gpu_device is not None:
            _gpu_slots.release(gpu_device)
        with _lock:
            job = _jobs.get(job_id)
            if job is not None:
                job.pop('payload', None)
            _save_jobs()


app = FastAPI(title='HunyuanWorld-1.0 场景生成适配器', version='1.2.0')
if STATIC_DIR.exists():
    app.mount('/static', StaticFiles(directory=str(STATIC_DIR)), name='static')


def _safe_artifact_path(path: str) -> Path | None:
    """/files 只放行 OUTPUT_DIR 下 hy3d_* 作业目录内的产物文件。

    拒绝：jobs.json 等索引、_uploads、隐藏文件、路径穿越、作业目录外的任何文件。
    结果 URL 需要平台/浏览器免鉴权直接访问，因此这里只做白名单校验，不加 Token。
    """
    parts = path.split('/')
    if len(parts) < 2:
        return None
    job_id = parts[0]
    if not re.fullmatch(r'hy3d_[0-9a-f]{20}', job_id):
        return None
    for part in parts[1:]:
        if not part or part in ('.', '..') or part.startswith('.'):
            return None
        if part in ('jobs.json', '_uploads') or part.lower().endswith('.log'):
            return None
    try:
        target = (OUTPUT_DIR / path).resolve()
        target.relative_to(OUTPUT_DIR)                    # 必须仍在产物根目录内
        target.relative_to((OUTPUT_DIR / job_id).resolve())  # 且必须在该作业目录内
    except (ValueError, OSError):
        return None
    if not target.is_file() or target.suffix.lower() == '.log':
        return None
    return target


@app.get('/files/{path:path}', include_in_schema=False)
@app.head('/files/{path:path}', include_in_schema=False)
async def files(path: str, request: Request) -> Response:
    """受控产物下载：保持 /files/<jobId>/<file> 的既有 URL 形式。"""
    target = _safe_artifact_path(path)
    if target is None:
        return JSONResponse({'error': {'code': 'NOT_FOUND', 'message': '文件不存在或不允许访问'}}, 404)
    if request.method == 'HEAD':
        return Response(status_code=200, headers={
            'content-length': str(target.stat().st_size),
            'content-type': mimetypes.guess_type(target.name)[0] or 'application/octet-stream',
        })
    return FileResponse(target)


@app.get('/')
async def index() -> RedirectResponse:
    return RedirectResponse('/studio')


@app.get('/studio', response_class=HTMLResponse)
async def studio() -> HTMLResponse:
    """3D 场景生成工作台：文生 3D / 图生 3D 的统一入口。

    页面与模型同机，页面只走同源接口，因此不受「本机 ↔ 服务器」网络限制。
    安全注意：页面本身不鉴权，因此绝不向 HTML 注入 PROVIDER_TOKEN；
    令牌由使用者在页面内手动粘贴，仅保存在页面内存中。
    """
    html = (
        STUDIO_HTML
        .replace('__API_BASE__', ROUTE_PREFIX)
        .replace('__BACKEND__', os.getenv('HUNYUAN_BACKEND', 'mock'))
        .replace('__MAXWORKERS__', str(MAX_WORKERS))
    )
    return HTMLResponse(html)


@app.post(f'{ROUTE_PREFIX}/uploads')
async def upload_image(request: Request, filename: str = 'image.png',
                       authorization: str | None = Header(default=None)):
    """图生 3D 的图片直传通道：收原始字节，不做 multipart 解析（少一个依赖）。

    流式写入私有 UPLOAD_DIR（STATE_DIR/uploads），边写边计数，超过限额立即
    中止并删除临时文件；图片只通过 uploadId 在 create_job 中引用，不再返回
    任何可公开访问的 URL（儿童参考图不得对外暴露）。
    """
    if not _check_token(authorization):
        return JSONResponse({'error': {'code': 'UNAUTHORIZED', 'message': 'Token 校验失败'}}, 401)

    suffix = Path(filename).suffix.lower()
    if suffix not in ('.png', '.jpg', '.jpeg', '.webp', '.bmp'):
        suffix = '.png'
    stored = f'{uuid.uuid4().hex[:16]}{suffix}'
    dest = UPLOAD_DIR / stored

    size = 0
    try:
        with dest.open('wb') as fh:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise OverflowError
                fh.write(chunk)
    except OverflowError:
        dest.unlink(missing_ok=True)
        return JSONResponse(
            {'error': {'code': 'INVALID_INPUT', 'message': f'图片超过 {MAX_UPLOAD_BYTES // 1024 // 1024}MB'}},
            413,
        )
    except Exception:  # noqa: BLE001
        dest.unlink(missing_ok=True)
        raise
    if size == 0:
        dest.unlink(missing_ok=True)
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '请求体为空'}}, 400)

    try:
        from PIL import Image

        with Image.open(dest) as img:
            img.verify()
    except Exception:  # noqa: BLE001
        dest.unlink(missing_ok=True)
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '文件不是有效图片'}}, 400)

    return {
        'uploadId': stored,
        'name': filename,
        'size': size,
    }


@app.get('/healthz')
async def healthz(request: Request) -> dict[str, Any]:
    """连通性自检：平台侧先用 curl 打这个地址。"""
    with _lock:
        pending = sum(1 for j in _jobs.values() if j['status'] in ('queued', 'generating', 'pending'))
    return {
        'status': 'ok',
        'backend': os.getenv('HUNYUAN_BACKEND', 'mock'),
        'publicBaseUrl': _public_base(request),
        'studio': '/studio',
        'pending': pending,
        'workers': MAX_WORKERS,
        'gpuWorkers': len(GPU_DEVICES),
        'adaptiveGpu': ADAPTIVE_GPU,
        'gpuMinFreeMiB': GPU_MIN_FREE_MIB,
    }


@app.post(f'{ROUTE_PREFIX}/jobs')
async def create_job(request: Request, authorization: str | None = Header(default=None),
                     idempotency_key: str | None = Header(default=None, alias='Idempotency-Key')):
    if not _check_token(authorization):
        return JSONResponse({'error': {'code': 'UNAUTHORIZED', 'message': 'Token 校验失败'}}, 401)

    try:
        body = await request.json()
    except Exception:  # noqa: BLE001
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '请求体不是合法 JSON'}}, 400)

    if not isinstance(body, dict):
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '请求体必须为 JSON 对象'}}, 400)
    task_id = str(body.get('taskId') or '')
    attempt = body.get('attempt')
    source_type = str(body.get('sourceType') or '')
    if not task_id or attempt is None or source_type not in ('text', 'image', 'script'):
        return JSONResponse(
            {'error': {'code': 'INVALID_INPUT', 'message': 'taskId / attempt / sourceType 缺失或不受支持'}},
            400,
        )
    image_urls = body.get('imageUrls', [])
    upload_ids = body.pop('uploadIds', [])
    if ('localImages' in body or not isinstance(image_urls, list) or not isinstance(upload_ids, list)
            or len(image_urls) + len(upload_ids) > 5 or not all(map(allowed_reference_url, image_urls))):
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '参考图来源无效'}}, 400)

    # 本地路径只能由私有上传目录中的已登记文件生成。
    local_images: list[str] = []
    for name in upload_ids:
        if not isinstance(name, str) or not re.fullmatch(r'[a-f0-9]{16}\.(?:jpg|jpeg|png|webp|bmp)', name):
            return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '无效的参考图上传标识'}}, 400)
        candidate = UPLOAD_DIR / name
        if candidate.is_symlink() or not candidate.is_file():
            return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '找不到已上传的参考图'}}, 400)
        local_images.append(str(candidate))
    if source_type == 'image' and not (local_images or image_urls):
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '图像场景缺少参考图'}}, 400)
    body['localImages'] = local_images

    key = idempotency_key or f'{task_id}:{attempt}'
    with _lock:
        existing = _idempotency.get(key)
        if existing == 'cancelled':
            return JSONResponse({'error': {'code': 'JOB_CANCELLED', 'message': '这次提交已取消'}}, 409)
        if existing and existing in _jobs:
            log.info('idempotent hit %s -> %s', key, existing)
            return {'jobId': existing, 'idempotent': True}

        job_id = f'hy3d_{uuid.uuid4().hex[:20]}'
        _jobs[job_id] = {
            'jobId': job_id,
            'taskId': task_id,
            'attempt': attempt,
            'sourceType': source_type,
            'status': 'queued',
            'progress': 0,
            'createdAt': time.time(),
            'updatedAt': time.time(),
            'publicBaseUrl': _public_base(request),
            'payload': body,
            'result': None,
            'error': None,
        }
        _idempotency[key] = job_id
        _save_jobs()

    _executor.submit(_run, job_id)
    return {'jobId': job_id}


@app.delete(f'{ROUTE_PREFIX}/jobs')
async def cancel_job(authorization: str | None = Header(default=None),
                     idempotency_key: str | None = Header(default=None, alias='Idempotency-Key')):
    if not _check_token(authorization):
        return JSONResponse({'error': {'code': 'UNAUTHORIZED', 'message': 'Token 校验失败'}}, 401)
    if not idempotency_key or len(idempotency_key) > 200:
        return JSONResponse({'error': {'code': 'INVALID_INPUT', 'message': '缺少有效的作业提交键'}}, 400)

    with _lock:
        job = _jobs.get(_idempotency.get(idempotency_key, ''))
        if not job:
            # 同一个提交可能仍在网络中，记录取消决定，拦住迟到的创建请求。
            _idempotency[idempotency_key] = 'cancelled'
            _save_jobs()
            return {'stopped': True}
        if job['status'] == 'cancelled':
            return {'stopped': job.get('cancellationConfirmed', True)}
        if job['status'] in ('succeeded', 'failed'):
            return {'stopped': True}

        stopped = job['status'] != 'generating' or os.getenv('HUNYUAN_BACKEND', 'mock') != 'http'
        job.update(status='cancelled', updatedAt=time.time(), cancellationConfirmed=stopped)
        job.pop('payload', None)
        _save_jobs()
        return {'stopped': stopped}


@app.get(f'{ROUTE_PREFIX}/jobs/{{job_id}}')
async def get_job(job_id: str, authorization: str | None = Header(default=None)):
    """必须始终返回 200：平台把任何非 2xx 都判定为任务失败。"""
    if not _check_token(authorization):
        return JSONResponse({'error': {'code': 'UNAUTHORIZED', 'message': 'Token 校验失败'}}, 401)

    with _lock:
        job = dict(_jobs.get(job_id) or {})

    if not job:
        return {
            'status': 'failed',
            'progress': 0,
            'error': {'code': 'JOB_NOT_FOUND', 'message': f'未找到作业 {job_id}'},
        }

    payload: dict[str, Any] = {'status': job['status'], 'progress': job.get('progress', 0)}
    if job.get('result'):
        clean = {k: v for k, v in job['result'].items() if v not in (None, '')}
        if clean:
            payload['result'] = clean
    if job.get('error'):
        payload['error'] = job['error']
    return payload


_load_jobs()
