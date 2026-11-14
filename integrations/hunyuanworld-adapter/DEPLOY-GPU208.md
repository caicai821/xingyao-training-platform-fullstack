# gpu208 部署与运维手册（HunyuanWorld-1.0 → 星耀童行平台）

> 状态：**已部署并跑通真实生成**。本文记录实际环境、常用命令与踩过的坑，改配置前先看这里。

---

## 一、实际环境（已核实，不要再猜）

| 项 | 值 |
|---|---|
| 服务器 | `192.168.9.208`（`gpu208`），用户 `liumeng`，home = `/home/D/liumeng` |
| GPU | 8 × A800 80GB PCIe，**共享机器**，常有他人任务占卡 |
| 1.0 仓库 | `/home/D/liumeng/HunyuanWorld-1.0`（注意：不在 `~` 下，在 `/home/D`） |
| 推理环境 | `/home/D/liumeng/.conda/envs/hyworld1/bin/python`（3.10，依赖齐全，自检全绿） |
| 环境脚本 | `/home/D/liumeng/scripts/hw1_env.sh`（HF_HOME / 离线模式 / LD_LIBRARY_PATH / conda） |
| 已知可用调用 | `/home/D/liumeng/scripts/run_text2world.sh`、`run_image2world.sh` |
| 适配器落点 | `/home/D/liumeng/hunyuanworld-adapter` |
| 服务端口 | `8100`，路由前缀 `/api/v1`，**本机可直接访问**（同内网，无需隧道） |
| 平台侧地址 | `http://192.168.9.208:8100/api/v1` |
| 令牌 | 适配器 `.env` 的 `PROVIDER_TOKEN`，必须与平台 `SCENE_PROVIDER_TOKEN` 一致 |

FP8 关闭（A800 是 Ampere，无 FP8 张量核心）。

### 磁盘（要紧）
`/home/D` 仅剩约 100GB，**单个作业产物约 700MB~1GB**（`model.glb` + `scene.zip`）。
跑 100 次就会写满。用 `bash ctl.sh gc 10` 查看可清理的旧作业（默认只预览，加 `--yes` 才删）。

---

## 二、日常运维命令（都在 `~/hunyuanworld-adapter` 下）

```bash
bash ctl.sh start      # 后台启动（用 .env 里的 HUNYUAN_BACKEND）
bash ctl.sh mock       # 强制 mock 后端，秒级返回，只验协议
bash ctl.sh real       # 强制 world 后端，真跑混元世界
bash ctl.sh status     # 状态 + /healthz
bash ctl.sh stop
bash ctl.sh restart
bash ctl.sh log 100    # 看日志
bash ctl.sh gc 10      # 磁盘清理（预览）；bash ctl.sh gc 10 --yes 真删
```

`ctl.sh` 会先 source `~/.env`，再 source `~/scripts/hw1_env.sh`，然后启动 uvicorn。

> **为什么必须 source hw1_env.sh**：适配器把自身环境变量原样透传给推理子进程。
> 少了 `LD_LIBRARY_PATH`（pip 装的 nvrtc/cudnn 路径）会报
> `No execution plans support the graph` / `libnvrtc.so.12 not found`；
> 少了 `HF_HOME`+`HF_HUB_OFFLINE=1` 会去连 huggingface.co 然后失败。

---

## 三、模型与权重分布（排障用）

| 组件 | 位置 | 备注 |
|---|---|---|
| FLUX.1-dev（文生全景） | `~/models/flux/FLUX.1-dev` ≈23GB | 复用 Fill-dev 的 VAE/文本编码器（软链） |
| FLUX.1-Fill-dev（图生全景） | `~/models/flux/FLUX.1-Fill-dev` | |
| 全景 LoRA | HF 缓存 `tencent/HunyuanWorld-1` | `HunyuanWorld-PanoDiT-Text/lora.safetensors` |
| MoGe / GroundingDINO / RealESRGAN | HF 缓存 | |

HF 缓存根目录 `~/.cache/huggingface`，已设 `HF_HUB_OFFLINE=1`。
FLUX 在缓存里的条目只有几百 KB（配置+索引），**真正权重在 `~/models/flux`**，别被体积吓到。

---

## 四、实测性能（A800 单卡，CUDA_VISIBLE_DEVICES=1）

| 阶段 | 耗时 | 备注 |
|---|---|---|
| 加载 FLUX + LoRA | 约 30~60 秒 | 每次作业都会重新加载 |
| 全景生成（50 步） | 约 85 秒 | 1920×960 等值柱状投影 |
| 分层重建（scenegen） | 约 9~10 分钟 | 最慢，含超分、前景分割、背景合成 |
| **合计** | **约 12 分钟** | 输出 2 层网格、7.4M 顶点 |

超时上限：`HUNYUANWORLD_PANO_TIMEOUT_S=1200` / `HUNYUANWORLD_SCENE_TIMEOUT_S=1800`，
整体 `GENERATION_TIMEOUT_S=2400`。平台侧没有总时长限制（只有单次 HTTP 30 秒），不会被误杀。

---

## 五、提示词策略（最影响出图质量的一环）

**结论：必须用英文提示词。** 同一张卡、同样参数、同一个种子，只改提示词语言：

| 提示词 | 实际生成结果 |
|---|---|
| 中文「幼儿园教室门口，浅色木门框，米白墙面，地面浅灰软垫…」 | 中式厅堂 / 酒店大堂，绿植、红木柱，与描述无关 |
| 英文「a bright empty kindergarten classroom, light wooden door frame, cream white walls, light gray soft floor mats, childrens drawings on the wall…」 | 真正的空教室：米白墙、木门、白板、蓝地垫、窗，符合描述 |

原因：FLUX 是英文原生模型，中文经 CLIP 编码后语义严重衰减；再叠加
`HunyuanWorld-PanoDiT` 的 LoRA 先验偏「室内大堂」，中文几乎拉不动它。

所以适配器不再直接使用平台传来的中文描述，而是**用结构化字段拼英文**：

- `sceneType` / `theme` → 英文场景短语（8 种枚举全覆盖，见 `backends.py` 的 `_SCENE_TYPE_EN`）
- `keyElements` → 逐词英译（`_TERM_EN`），翻不出的直接丢弃，避免中文噪声
- `visualStyle` / `sensoryPrefs` → `_STYLE_EN` / `_SENSORY_EN`
- 收尾固定加 `soft daylight, clean and tidy, no people` + 等距柱状投影后缀

维护方式：出现新场景/新元素就往后加词条，**不需要动逻辑、不需要重训**。
词条表在 `backends.py` 顶部三个 `_*_EN` 字典里。

> 另外两条经验：
> - 「需要出现：xxx」「风格：xxx」这类**指令式措辞模型基本不执行**，必须写成自然描述。
> - CLIP 编码器上限 77 token（中文约 30 字），超长会有截断告警；T5 分支可吃 512 token，
>   不影响出图，但要避免同一信息反复堆叠稀释权重。

---

## 六、人物策略（默认只出空场景）

孤独症训练配图需要「同一间教室、固定布局」，画面里出现人物会引入表情/姿态/人数等不可控变量，
所以**默认禁止人物**：`HUNYUANWORLD_ALLOW_PEOPLE=0`。

开关为 0 时：
- `keyElements` 里的人物类词（老师/孩子/家长…）**直接过滤掉**，不进提示词；
- 正向收尾加 `no people`，负向加 `people, human, person, face, crowd`；
- 剧本里的中文描述一律不采用（反正中文也拉不动模型）。

需要人物时设 `HUNYUANWORLD_ALLOW_PEOPLE=1` 并重启（此时允许中文描述兜底）。

> 判定细节：`儿童画作`/`儿童椅`/`幼儿园`/`诊室` 这类复合词会被识别为**物品/场所**而不是人，
> 靠"人物词 + 动作动词"双条件判定；纯名词不会触发过滤。

---

## 六、踩过的坑（按此排查最省时间）

| 现象 | 原因 | 处理 |
|---|---|---|
| `initdb`/`/tmp` 相关 `Permission denied` | 该机 `/tmp` 对 `liumeng` 不可写 | 一律用 `$HOME` 放临时文件；heredoc 前先 `export TMPDIR=$HOME/tmp` |
| `Cannot reach https://hf-mirror.com ... offline mode is enabled` | 正常，离线模式告警 | 会回退本地缓存，忽略即可 |
| `Token indices sequence length is longer than 77` | FLUX 的 CLIP 编码器上限 77 token | 只是告警；T5 分支可吃 512 token，不影响出图 |
| 画面内容与描述不符 | 提示词写成指令式（"需要出现：…"），或含人物与"无人物"冲突 | 已改为自然描述 + 默认空场景 |
| 任务卡在 `generating 10%` 很久 | 正常，scenegen 阶段约 10 分钟且进度只在 10/55/85 上报 | 看 `outputs/<id>/generation.log` 尾部 |
| 显存不足 `CUDA out of memory` | 目标卡被别人占了 | `nvidia-smi` 看空闲卡，改 `.env` 的 `CUDA_VISIBLE_DEVICES` 后 restart |
| `No execution plans support the graph` | 没 source `hw1_env.sh`，缺 cudnn 库路径 | 用 `ctl.sh` 启动，别手工 `python -m uvicorn` |

---

## 七、接口契约（平台侧已对接，改动需同步）

```
GET  /healthz                       → {status, backend, publicBaseUrl, pending}
POST /api/v1/jobs                    → {jobId}        需 Authorization: Bearer <token>
GET  /api/v1/jobs/{jobId}            → {status, progress, result:{modelUrl, previewUrl, sceneUrl, sceneFileUrl, resolution, notes}}
POST /api/v1/uploads                 → 图生 3D 图片直传
GET  /files/...                      → 产物静态托管
GET  /studio                         → 自带生成工作台（人工验证用）
```

`PUBLIC_BASE_URL=auto`：产物地址按请求的 Host 头自动推导，所以换 IP / 走隧道都不用改配置。
