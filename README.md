# 星耀童行训练平台（网页版）

本目录 `Desktop/XingyaoTongxing` 是**网页版**工程，同时保存网页版与桌面版共用的前端（`src/`）和后端（`server/`）源码。

- 网页版日常启动：安装 PowerShell 7 后双击 `启动项目.bat`，停止用 `停止项目.bat`。
- 桌面版工程已拆分到同级目录 `../xingyao桌面版`：
  - `../xingyao桌面版/app/`：可直接运行的桌面程序；
  - `../xingyao桌面版/desktop-src/`：Electron 外壳源码与打包脚本，构建时读取本目录源码；
  - `../xingyao桌面版/gateway/`：桌面版配套的 AI 网关。
- 常用命令：`npm run dev`（前端开发，5173）、`npm run typecheck`、`npm run build`；后端在 `server/` 下运行 `npm run dev`、`npm run typecheck`、`npm run test`。
- 旧版备份、旧交付包、UI 截图/工具已归入 `_归档/`；科研参考资料在 `docs/reference/`。

---

## 9. 测试与验证

### 9.1 运行测试

测试必须使用独立于开发库的数据库：

```env
TEST_DATABASE_URL=postgresql://qicheng:qicheng_local_dev@localhost:5432/qicheng_test?schema=public
```

```bash
cd server
# 注意：迁移命令使用 DATABASE_URL；请显式指向测试库
DATABASE_URL='postgresql://.../qicheng_test?schema=public' npm run migrate:deploy
TEST_DATABASE_URL='postgresql://.../qicheng_test?schema=public' npm test
```

也可以把 `TEST_DATABASE_URL` 写入本机 `server/.env` 后直接运行 `npm test`（测试会清空测试库中的业务表）。

覆盖内容（13 个集成测试）：

- 健康检查、数据库连接、未授权拒绝、登录/退出、Cookie 属性、角色权限、登录锁定。
- 学员创建/查询/搜索/分页、归档权限。
- 能力信息保存、画像生成（mock）、修改、确认、历史记录。
- 训练目标创建、画像自动关联、状态更新。
- 训练脚本生成、版本递增、确认、未确认脚本阻止场景任务。
- 场景任务持久化、后端任务运行器、成功资产、重复资产防护、失败与重试、后端重启恢复。
- 图片上传、内容访问、签名 URL（无 Cookie）访问、签名篡改/过期拒绝、伪造图片拒绝、不支持格式拒绝、图像任务引用。
- 真实 Provider 未配置返回 `PROVIDER_NOT_CONFIGURED`，不创建虚假任务或成功结果。
- 参数校验错误与统一错误结构。

### 9.2 本次实际验证结果

已在当前环境实际执行：

- `server: npx tsc --noEmit` → 通过
- `server: npm test` → 3 个测试文件、13 个测试全部通过
- 前端：`npm run build`（`tsc -b && vite build`）→ 通过
- 真实 PostgreSQL 18.4：迁移成功
- 浏览器端到端：管理员登录 → 新建学员 → 录入 8 个维度 → 生成并确认画像 → 创建目标 → 生成并确认脚本 → 从脚本提交场景任务 → 后端任务成功 → 资产创建 → 图片上传并创建图像任务 → 刷新页面数据保留 → 重启后端后数据与会话仍有效 → 切回演示模式后原有模拟任务流程正常

> 当前环境未安装 Docker / 系统 PostgreSQL，因此 `docker compose up` 未在此机器执行；本地验证使用了 `server/scripts/local-db.mjs`（embedded-postgres）启动的真实 PostgreSQL 18.4。真实外部生成服务未配置，因此真实 Provider 的网络调用未被验证。

### 9.3 工程检查

```bash
# 前端
npm run build

# 后端
cd server
npm run typecheck
npm run build
npm test
```

---

## 10. 环境变量

### 10.1 前端（根目录 `.env`）

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `VITE_API_MODE` | `mock` | `mock` / `live` |
| `VITE_API_BASE_URL` | `http://localhost:4000/api/v1` | 后端 API 地址 |
| `VITE_UPLOAD_URL` | `http://localhost:4000/api/v1/uploads` | 上传地址 |
| `VITE_REQUEST_TIMEOUT` | `30000` | 请求超时（毫秒） |

### 10.2 后端（`server/.env`）

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `4000` / `0.0.0.0` | 监听地址 |
| `DATABASE_URL` | 必填 | PostgreSQL 连接串 |
| `CORS_ORIGINS` | `http://localhost:5173,...` | 允许的前端来源 |
| `PUBLIC_BASE_URL` | `http://localhost:4000` | 生成上传文件访问地址 |
| `HANDWRITING_PROVIDER` / `SPEECH_PROVIDER` / `MOTION_PROVIDER` | `mock` | `mock` / `http`（自定义识别服务，旧值 `real` 兼容）/ `llm`（直连大模型；默认回退到自部署 Qwen） |
| `LLM_BASE_URL` | `http://127.0.0.1:18080/v1` | OpenAI 兼容大模型地址，不含 `/chat/completions`；默认指向自部署 Qwen（经 SSH 隧道），外接 DeepSeek 可改为 `https://api.deepseek.com` |
| `LLM_API_KEY` | 空 | 大模型 API Key，仅后端读取，不会返回前端 |
| `LLM_MODEL` | `qwen4-35b-a3b` | 视觉与文本评分使用的模型；外接 DeepSeek 时改为 `deepseek-flash` |
| `LLM_THINKING` | `disabled` | `disabled` / `enabled` / `auto`；Qwen 等非 DeepSeek 服务用 `auto`，不发送 `thinking` 字段 |
| `LLM_CHAT_TEMPLATE_KWARGS` | 空 | 可选 JSON 对象；自部署 Qwen 用 `{"enable_thinking":true,"reasoning_effort":"low"}` 保持评分字段完整，外接 DeepSeek 留空 |
| `ASR_BASE_URL` / `ASR_API_KEY` | 复用 `LLM_*` | 语音转写服务；默认保留外接 DeepSeek ASR（`https://api.deepseek.com`），自部署 Qwen 不含语音转写 |
| `ASR_PATH` / `ASR_MODEL` | `/v1/tools/asr` / 空 | DeepSeek ASR 路径；切换到其他 OpenAI 兼容转写服务时覆盖为 `/v1/audio/transcriptions` 等 |
| `ANALYZER_TIMEOUT_MS` | `180000` | 单次样本分析超时（视觉/视频抽帧通常远长于 30s） |
| `FFMPEG_PATH` | 空 | 留空使用 `@ffmpeg-installer/ffmpeg` 内置二进制 |

### 10.3 多模态样本真实识别（自部署 Qwen，保留外接 API 选项）

如需一键建立 SSH 隧道，在本机 `server/.env` 中填写 `SCENE_TUNNEL_HOST`、端口、用户及密钥路径。场景、Qwen 与语音转写共用这组连接设置。主机留空时只检测已有服务。

1. 先在部署 Qwen 的服务器上确认服务运行（`qwen4-local.service`），并在本机建立 SSH 隧道，使 `http://127.0.0.1:18080/v1` 可访问。可运行 Qwen 部署目录中的 `打开千问.cmd`，或执行 `Qwen4.ps1 -Action connect`；也可以由管理员在「系统设置 → 能力画像分析服务」点击「一键直连」，后端会按需启动远端 Qwen 服务、建立本机 SSH 隧道并验证密钥。隧道未启动时后端无法调用自部署模型。
2. 在 `server` 目录执行 `npm install`（会安装内置 ffmpeg）。
3. 编辑 `server/.env`：`LLM_BASE_URL=http://127.0.0.1:18080/v1`、`LLM_MODEL=qwen4-35b-a3b`、`LLM_API_KEY` 填自部署 Qwen 的密钥（来自服务器 `/home/linux/qwen4-35b-local/config/api.key`，可通过 `Qwen4.ps1 -Action key` 复制），并设置 `LLM_THINKING=auto`、`LLM_CHAT_TEMPLATE_KWARGS={"enable_thinking":true,"reasoning_effort":"low"}`；把 `HANDWRITING_PROVIDER` / `SPEECH_PROVIDER` / `MOTION_PROVIDER` 设为 `llm`。
4. 语音样本仍需语音转写：`ASR_BASE_URL=https://api.deepseek.com`、`ASR_API_KEY` 填原 DeepSeek 密钥、`ASR_PATH=/v1/tools/asr`。这样转写继续走外接 API，评分走自部署 Qwen。
5. 启动后端后用 `GET /api/v1/health` 确认对应 Analyzer 的 `mode=llm`、`configured=true`、`speech.asrConfigured=true`。
6. 手写图片直接送 `qwen4-35b-a3b` 视觉；语音经 ffmpeg 转 16k WAV 后走 ASR 再评分；视频经服务端抽 8 帧后走多图视觉。分析结果会写入能力证据并自动刷新画像，标注为“大模型生成，仅供教学参考”。
7. **保留外接 API 选项**：管理员可在「系统设置 → 能力画像分析服务 → 模型 API 直连」填写外接 DeepSeek 等地址与密钥并启用，停用直连即恢复后端默认的 Qwen；也可以在 `server/.env` 中按模态设置 `HANDWRITING_PROVIDER_URL/TOKEN/MODEL` 等覆盖项，只让样本识别走外接 API，而画像综合和脚本生成继续使用 Qwen。

## 上架已有场景

在启用真实 API 的环境中，用管理员账号打开「场景资产库」。进入已登记的 3DGS 资产，打开预览核验，再在「场景上架」填写已确认的信息并发布。通过「场景生成」的第四个入口「个性化匹配」，可以查找并选用已发布场景。

当前部署可直接发布已有的本地 `/scenes/<目录>/scene.spz` 资产。若需为已登记资产准备文件或真实缩略图，从 `server/` 运行：

```sh
npx tsx scripts/import-scene-spz.ts --library-asset <资产ID> --file <SPZ路径> --thumbnail <图片路径>
```

缩略图参数可省略。用该命令准备文件时，`DATABASE_URL` 和 `UPLOAD_DIR` 需与目标后端一致。发布版本存放在 `UPLOAD_DIR/scene-library`，随该部署的数据一起备份。

## 能力画像科研依据

12 个观察维度的来源、采集与交互规则见[能力画像科研依据](./docs/ability-profile-research-basis.md)。
