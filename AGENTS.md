# AGENTS.md — 星耀童行训练平台

本项目此前由 Qoder 协作开发，历史工作记录已导出到 `docs/agent-history/qoder/`（见文末「历史工作记录」）。接手时请先按该节顺序阅读。

## 项目是什么

启诚·星耀童行训练平台（`xingyao-tongxing-training-platform`）：面向学员能力画像与训练脚本生成的单体仓库，包含：

- **前端**（`src/`）：React 19 + Vite 8 + Tailwind CSS v4 + React Router，中文 UI。按领域分层：`pages/`（学员档案、能力画像、3D 场景、训练脚本）、`components/`（布局与领域组件）、`contexts/` 与 `hooks/`（认证、主题、应用数据）、`services/`（真实后端 / Mock 双实现）、`lib/`（类型、常量、融合算法、本地存储）、`training/`（训练脚本编排与执行引擎）。
- **后端**（`server/`）：Fastify + Prisma + PostgreSQL，REST API 前缀 `/api/v1`，Pino 结构化日志，Zod schema 校验，统一 `AppError` 错误体系。包含学员/认证、能力画像、多模态证据采集与分析（手写/语音/动作/交互）、目标/活动/场景/脚本、上传与场景资产等模块。LLM 分析器通过 OpenAI 兼容协议接入（默认 DeepSeek），支持 mock。
- **桌面版**（`desktop/`）：Electron 33 主进程，内置 PostgreSQL 与后端子进程，持久化配置与会话密钥，最小 IPC 桥。
- **3D 场景适配器**（`integrations/hunyuanworld-adapter/`）：Python，HunyuanWorld-1.0 桥接，异步作业与 mock/http/world 多后端。
- **脚本**（`scripts/`）：桌面打包、便携版、本地全栈启停、3DGS 场景复制等。

## 常用命令

```bash
# 前端（仓库根目录）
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

# 桌面版（仓库根目录）
npm run build:desktop  # 构建 Web + 打包 Electron 资源
npm run start:desktop  # 启动 Electron
npm run dist:win       # 生成 Windows 安装包

# 本地全栈一键启停（Windows）
启动服务.cmd / 停止服务.cmd        # 调用 scripts/start-project.ps1 / stop-project.ps1
```

## 环境与配置

- Node.js ≥ 20.19（开发机为 v24）。脚本均为 ESM（`.mjs`）。
- 前端环境变量 `.env`（参考根目录 `.env.example`）：`VITE_API_MODE=live|mock`，默认 live + 同源相对路径（避免 Cookie 跨站问题）。
- 后端环境变量 `server/.env`（参考 `server/.env.example`）：`DATABASE_URL`（本地内置库默认 `127.0.0.1:55432`）、`PORT=4000`、模型分析相关 `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL`（留空或 mock 模式下走 Mock 分析器）、上传与场景 mock 延时等。
- `.env`、`server/.devdb/`、`uploads/`、`release/` 等本地/敏感内容已在 `.gitignore` 中，不要提交。

## 开发约定

- TypeScript strict；前端使用函数组件 + hooks；样式只用 Tailwind v4 工具类与现有设计 token，不自造平行样式体系。
- UI 文案、注释、提交说明用中文。界面质量要求高：真实内容/过程可视化，不用占位插画；演示数据要像真实数据（真实中文姓名、无“演示/模拟”字样）。
- 后端新增/修改接口时同步 Zod schema、序列化与错误处理；数据模型变更走 Prisma migration（`server/prisma/schema.prisma`）。
- 不引入与现有类型/工具重复的抽象；复用 `src/lib/`、`server/src/utils/` 中的既有实现。

## 工作区状态与安全规则（重要）

- 当前工作区有大量**未提交改动**（用户近期工作）。除非用户明确要求，**不要**执行 `git reset --hard`、`git checkout --`、`git clean`、`git stash` 等可能丢弃现场的操作。
- 不要擅自提交或推送；如需提交，先 `git status` 说明范围并征得用户同意。远端为 `github.com/caicai821/xingyao-training-platform-fullstack`。
- 不要清理用户本地产物（`uploads/`、`server/.devdb/`、3DGS 场景包等）。大文件与数据库不在仓库内。
- 用户偏好：排障先定位根因再修复；环境/依赖问题给主流规范方案；先回答用户当前问题，不擅自做额外收尾或跑非必要测试。

## 历史工作记录（Qoder 交接）

- 摘要入口：`docs/agent-history/qoder/HANDOFF.md` — 当前进度、未完成事项、下一步。
- 会话索引：`docs/agent-history/qoder/INDEX.md` — 33 个开发会话（2026-10 ~ 2026-12）的日期、标题、规模。
- 会话正文：`docs/agent-history/qoder/sessions/YYYY-MM-DD_<sid8>.md` — 问答全文 + 工具调用一行摘要；图片/工具原始输出/thinking 已省略。
- 长期记忆：`docs/agent-history/qoder/memory/` — 用户偏好、项目经验（Qoder 侧积累）。
- 阅读协议：**先 HANDOFF → 再 INDEX → 按需打开最近的 2~3 个会话或用 grep 搜索关键词**。总目录约 1.6MB，不要一次性全部读入。
- 该目录已在 `.gitignore` 中（`docs/agent-history/`），属于本地导出、含对话隐私，禁止提交。换机器/新克隆仓库时，需在装有 Qoder 数据的原机重新运行：
  `node scripts/export-qoder-history.mjs`（`--since` 可增量导出；`--include-auto` 包含自动生成会话）。
