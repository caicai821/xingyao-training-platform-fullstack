#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# gpu208 一键启动适配器
# 用法：bash start.sh
#
# 关键点：适配器进程本身很轻（不加载模型），真正的推理在 hyworld1 环境里以子进程跑。
# 子进程会完整继承本进程的环境变量，所以启动前必须先 source 服务器上的 hw1_env.sh
# （它负责 HF_HOME / HF_HUB_OFFLINE / LD_LIBRARY_PATH / conda 环境），
# 否则 cuDNN 版 SDPA 会报 "No execution plans support the graph" / libnvrtc.so.12 not found。
# ---------------------------------------------------------------------------
set -euo pipefail

ADAPTER_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ADAPTER_DIR"

if [ ! -f .env ]; then
  echo "✗ 缺少 .env 文件，请先把 .env 放进来"
  exit 1
fi

# .env 里的变量需要 export 出去，main.py 在 import 时就会读取
set -a
. ./.env
set +a

# --- 复用服务器上已有的推理环境脚本 ---
HW1_ENV="${HW1_ENV_SCRIPT:-$HOME/scripts/hw1_env.sh}"
if [ -f "$HW1_ENV" ] && [ -z "${SKIP_HW1_ENV:-}" ]; then
  echo "[start] source $HW1_ENV"
  set +u
  # shellcheck disable=SC1090
  . "$HW1_ENV" || echo "[start] ⚠ hw1_env.sh 返回非零，继续尝试启动"
  set -u
  cd "$ADAPTER_DIR"          # hw1_env.sh 会 cd 到仓库根，这里切回来
fi

# --- 适配器自己的解释器：优先用推理环境（依赖最全）---
PY="${ADAPTER_PYTHON:-}"
if [ -z "$PY" ]; then
  if [ -n "${ENV_HW1:-}" ] && [ -x "$ENV_HW1/bin/python" ]; then
    PY="$ENV_HW1/bin/python"
  else
    PY=python3
  fi
fi

if ! "$PY" -c "import fastapi, uvicorn, httpx, PIL" 2>/dev/null; then
  echo "✗ 当前解释器缺依赖：$PY"
  echo "  请先执行：$PY -m pip install -r requirements.txt"
  echo "  或用 ADAPTER_PYTHON=/path/to/python bash start.sh 指定另一个解释器"
  exit 1
fi

if [ ! -f "${HUNYUANWORLD_DIR}/demo_panogen.py" ]; then
  echo "✗ HUNYUANWORLD_DIR 下没有 demo_panogen.py：${HUNYUANWORLD_DIR}"
  exit 1
fi

if [ ! -x "${HUNYUANWORLD_PYTHON}" ]; then
  echo "✗ 推理解释器不存在或不可执行：${HUNYUANWORLD_PYTHON}"
  exit 1
fi

echo "─────────────────────────────────────────────"
echo " 后端      : ${HUNYUAN_BACKEND}"
echo " 仓库      : ${HUNYUANWORLD_DIR}"
echo " 推理环境  : ${HUNYUANWORLD_PYTHON}"
echo " 适配器进程: ${PY}"
echo " 对外地址  : ${PUBLIC_BASE_URL}"
echo " 监听      : 0.0.0.0:8100${ROUTE_PREFIX}"
echo " GPU       : CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-<未设置>}"
echo " 并发      : ${MAX_WORKERS}   产物目录: ${OUTPUT_DIR}"
echo "─────────────────────────────────────────────"

exec "$PY" -m uvicorn main:app --host 0.0.0.0 --port 8100
