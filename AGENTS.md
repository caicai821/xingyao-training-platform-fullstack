# AGENTS.md — 星耀童行训练平台（网页版）

## 项目是什么

本目录 `Desktop/XingyaoTongxing` 是**网页版**工程，也是网页版与桌面版共用的前端/后端源码所在地：

- **前端**（`src/`）：React 19 + Vite 8 + Tailwind CSS v4 + React Router，中文 UI。按领域分层：`pages/`（学员档案、能力画像、3D 场景、训练脚本）、`components/`（布局与领域组件）、`context/` 与 `hooks/`（认证、主题、应用数据）、`services/`（真实后端 / Mock 双实现）、`lib/`（类型、常量、融合算法、本地存储）、`training/`（训练脚本编排与执行引擎）。`src/components/settings/Desktop*` 与 `src/types/desktop.d.ts` 是前端里为桌面版窗口保留的适配层，在浏览器中自动隐藏。
- **后端**（`server/`）：Fastify + Prisma + PostgreSQL，REST API 前缀 `/api/v1`，Pino 结构化日志，Zod schema 校验，统一 `AppError` 错误体系。包含学员/认证、能力画像、多模态证据采集与分析（手写/语音/动作/交互）、目标/活动/场景/脚本、上传与场景资产等模块。LLM 分析器通过 OpenAI 兼容协议接入（默认自部署 Qwen，保留外接 DeepSeek 等 API 选项），支持 mock。
- **3D 场景适配器**（`integrations/hunyuanworld-adapter/`）：Python，HunyuanWorld-1.0 桥接，异步作业与 mock/http/world 多后端。
- **脚本**（`scripts/`）：网页版本地全栈启停（`start-project.ps1` / `stop-project.ps1` / `start-local.mjs` / `stop-local.mjs` / `node-runtime.ps1`）、3DGS 场景复制等。

### 与桌面版的关系

桌面版已拆分到同级目录 `../xingyao桌面版`，两边共用本目录的 `src/` 与 `server/`：

- `../xingyao桌面版/app/`：可直接运行的桌面程序（Electron 便携版）。
- `../xingyao桌面版/desktop-src/`：Electron 主进程、打包脚本与依赖；构建时默认读取本目录的 `src/`、`server/`、`dist`、`server/dist`，不会复制或修改源码。
- `../xingyao桌面版/gateway/`：桌面版配套的 AI 网关（Cloudflare Worker）。

修改本目录前端/后端源码后，在 `../xingyao桌面版/desktop-src` 重新执行 `npm run build`（或 `npm run package:portable` / `npm run dist:win`）即可把最新界面与接口打进桌面版。不要把本目录的源码复制到桌面版目录。

## 常用命令

```bash
# 前端（本目录）
npm install
npm run dev            # Vite 开发服务器（默认 5173，代理 /api 到后端）
npm run typecheck      # tsc -b
npm run build          # 类型检查 + 生产构建

# 后端（server/ 目录）
cd server && npm install
npm run db:start       # 启动本地内置 PostgreSQL（端口 55432）
npm run db:status
npm run dev            # tsx watch，默认 4000 端口
npm run typecheck
npm run test           # vitest
npm run migrate:deploy # 应用 Prisma 迁移
npm run db:seed        # 种子数据

# 本地全栈一键启停（Windows，本目录）
启动项目.bat / 停止项目.bat        # 等价于调用 scripts/start-project.ps1 / stop-project.ps1
启动服务.cmd / 停止服务.cmd        # 同上，CMD 入口
```

桌面版相关命令见 `../xingyao桌面版/desktop-src/README.md`。

## 环境与配置

- Node.js ≥ 20.19（开发机为 v24）。Windows 上 Node.js 24.0–24.15 存在 libuv 本机 TCP 连接崩溃（0xC0000409），需使用 24.16 及以上；启动脚本会自动改用 `.tools/node` 下的修复版便携运行时。脚本均为 ESM（`.mjs`）。
- 前端环境变量 `.env`（参考根目录 `.env.example`）：`VITE_API_MODE=live|mock`，默认 live + 同源相对路径（避免 Cookie 跨站问题）。桌面版专用的 Vite 配置在 `../xingyao桌面版/desktop-src/.env.desktop`。
- 后端环境变量 `server/.env`（参考 `server/.env.example`）：`DATABASE_URL`（本地内置库默认 `127.0.0.1:55432`）、`PORT=4000`、模型分析相关 `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL`（默认自部署 Qwen `http://127.0.0.1:18080/v1` / `qwen4-35b-a3b`，保留外接 DeepSeek API 选项；留空或 mock 模式下走 Mock 分析器）、上传与场景 mock 延时等。
- `.env`、`server/.devdb/`、`uploads/`、`logs/`、`dist/`、`_归档/` 等本地/敏感内容已在 `.gitignore` 中，不要提交。
- `_归档/` 存放旧版备份、旧交付 ZIP、UI 截图与工具等非运行资料；`docs/reference/` 存放科研参考资料。

## 开发约定

- TypeScript strict。前端使用函数组件和 hooks，复用仓库已有组件。常规样式使用 Tailwind v4 工具类和现有设计 token。3D 渲染等已有专用 CSS 在对应文件中维护。
- UI 文案、注释、提交说明用中文。界面质量要求高：真实内容/过程可视化，不用占位插画；演示数据要像真实数据（真实中文姓名、无“演示/模拟”字样）。
- 界面保持简洁克制，不在卡片、侧栏、工具栏、空状态或页面底部添加解释性、提示性的小字或备注段落（例如规则说明“草稿不会进入学员能力画像……”、格式清单、注意事项等脚注式文案）。必要信息通过标题、字段标签、状态标识或操作反馈表达，不额外堆叠说明小字。
- 后端新增/修改接口时同步 Zod schema、序列化与错误处理；数据模型变更走 Prisma migration（`server/prisma/schema.prisma`）。
- 不引入与现有类型/工具重复的抽象；复用 `src/lib/`、`server/src/utils/` 中的既有实现。
- 排障先定位根因。涉及环境或依赖时选择主流且与当前版本兼容的方案。

## Skill 使用

- 用户点名时使用对应的 Skill。其余任务按实际交付物决定是否需要 Skill，同一目的选用一套工作流。
- 新业务页面设计、页面级改版或专项界面设计审查优先使用 [xingyao-ui-design](.agents/skills/xingyao-ui-design/SKILL.md)。文案、局部样式、功能修复和常规后端改动直接按项目约定处理。
- 营销站设计、研究原型、ARIS 日志分析和托管站点发布在任务要求相应交付物时使用对应的 Skill。Skill 的执行遵循本仓库的组件、样式、验证和授权约定。

## 验证

- 按实际改动选择验证，复用当前改动上已通过的同等检查结果。文档或规则改动核对差异、格式和相关链接，Skill 改动同时核对触发范围。
- 前端 TypeScript 改动在根目录运行 `npm run typecheck`。需要验证生产构建时用 `npm run build` 覆盖类型检查。布局或交互改动实测受影响的页面和操作。
- 后端 TypeScript 改动在 `server/` 运行 `npm run typecheck`。行为、接口或数据模型变更运行相关的 Vitest 用例。依赖数据库的测试通过 `TEST_DATABASE_URL` 使用独立测试库，迁移在隔离环境验证。
- 跨模块流程、桌面启停或打包、3D 适配器改动验证受影响的实际入口。

## 工作区与授权

- 保护用户现有未提交改动。`git reset --hard`、`git checkout --`、`git clean`、`git stash` 等可能丢弃或移走用户改动的操作，须有针对操作和范围的明确授权。保留 `uploads/`、`server/.devdb/`、3DGS 场景包等用户本地产物。
- 读取、任务范围内的可逆编辑和相关本地验证直接进行。对可逆的实现细节按现有约定决定，并在交付时说明关键假设。实质范围变化或敏感操作缺少明确授权时，先说明影响并确认。已有明确授权的操作按其范围执行。
- 提交前通过 `git status` 核对并说明范围。提交、推送、发布、外发学员或私密项目数据、写入生产环境或共享数据库，须有对应操作的明确授权。远端为 `github.com/caicai821/xingyao-training-platform-fullstack`。

## 历史工作记录（Qoder 交接）

- 交接状态、历史决策或旧问题背景影响当前任务时，可先查 `docs/agent-history/qoder/HANDOFF.md`。需要追溯细节时，再用 `docs/agent-history/qoder/INDEX.md` 定位相关会话片段。以当前代码和配置为准。
- `docs/agent-history/` 是含对话隐私的本地导出，已由 Git 忽略，禁止提交。需要重建导出时，在有 Qoder 数据的原机运行 `node scripts/export-qoder-history.mjs`。
