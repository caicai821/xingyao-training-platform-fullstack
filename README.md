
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
| `HANDWRITING_PROVIDER` / `SPEECH_PROVIDER` / `MOTION_PROVIDER` | `mock` | `mock` / `http`（自定义识别服务，旧值 `real` 兼容）/ `llm`（直连大模型） |
| `LLM_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容大模型地址，不含 `/chat/completions` |
| `LLM_API_KEY` | 空 | 大模型 API Key，仅后端读取，不会返回前端 |
| `LLM_MODEL` | `deepseek-flash` | 视觉与文本评分使用的模型 |
| `ASR_BASE_URL` / `ASR_API_KEY` | 复用 `LLM_*` | 语音转写服务；DeepSeek 默认 `/v1/tools/asr` |
| `ASR_PATH` / `ASR_MODEL` | `/v1/tools/asr` / 空 | 切换到其他 OpenAI 兼容转写服务时覆盖 |
| `ANALYZER_TIMEOUT_MS` | `180000` | 单次样本分析超时（视觉/视频抽帧通常远长于 30s） |
| `FFMPEG_PATH` | 空 | 留空使用 `@ffmpeg-installer/ffmpeg` 内置二进制 |

### 10.3 多模态样本真实识别（DeepSeek）

1. 在 `server` 目录执行 `npm install`（会安装内置 ffmpeg）。
2. 编辑 `server/.env`：填写 `LLM_API_KEY`，并把
   `HANDWRITING_PROVIDER` / `SPEECH_PROVIDER` / `MOTION_PROVIDER` 改为 `llm`。
3. 启动后端后用 `GET /api/v1/health` 确认对应 Analyzer 的
   `mode=llm`、`configured=true`、`speech.asrConfigured=true`。
4. 手写图片直接送 `deepseek-flash` 视觉；语音经 ffmpeg 转 16k WAV 后走 ASR
   再评分；视频经服务端抽 8 帧后走多图视觉。分析结果会写入能力证据并自动刷新画像，标注为“大模型生成，仅供教学参考”。

## 上架已有场景

在启用真实 API 的环境中，用管理员账号打开「场景资产库」。进入已登记的 3DGS 资产，打开预览核验，再在「场景上架」填写已确认的信息并发布。通过「场景生成」的第四个入口「个性化匹配」，可以查找并选用已发布场景。

当前部署可直接发布已有的本地 `/scenes/<目录>/scene.spz` 资产。若需为已登记资产准备文件或真实缩略图，从 `server/` 运行：

```sh
npx tsx scripts/import-scene-spz.ts --library-asset <资产ID> --file <SPZ路径> --thumbnail <图片路径>
```

缩略图参数可省略。用该命令准备文件时，`DATABASE_URL` 和 `UPLOAD_DIR` 需与目标后端一致。发布版本存放在 `UPLOAD_DIR/scene-library`，随该部署的数据一起备份。

## 能力画像科研依据

12 个观察维度的来源、采集与交互规则见[能力画像科研依据](./docs/ability-profile-research-basis.md)。
