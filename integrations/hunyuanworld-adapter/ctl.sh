#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# 适配器服务控制
#
#   bash ctl.sh start         后台启动（用 .env 里的 HUNYUAN_BACKEND）
#   bash ctl.sh mock          后台启动，强制 mock 后端（只验协议，秒级返回）
#   bash ctl.sh real          后台启动，强制 world 后端（真跑混元世界）
#   bash ctl.sh stop          停止
#   bash ctl.sh restart       重启
#   bash ctl.sh status        状态 + 健康检查
#   bash ctl.sh log [行数]    查看日志（默认 50 行）
#   bash ctl.sh gc [N] [--yes]  清理最旧作业（只删 hy3d_*，默认预览不删除）
# ---------------------------------------------------------------------------
set -uo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

PIDFILE="$DIR/.adapter.pid"
LOGFILE="${ADAPTER_LOG:-$HOME/adapter.log}"
PORT=8100

pick_python() {
  if [ -n "${ADAPTER_PYTHON:-}" ] && [ -x "${ADAPTER_PYTHON}" ]; then echo "$ADAPTER_PYTHON"; return; fi
  if [ -x "$HOME/.conda/envs/hyworld1/bin/python" ]; then echo "$HOME/.conda/envs/hyworld1/bin/python"; return; fi
  echo python3
}

# 加载 .env + 推理环境（HF_HOME / LD_LIBRARY_PATH / conda），供 uvicorn 及其子进程继承
load_env() {
  set -a; . ./.env; set +a
  if [ -f "$HOME/scripts/hw1_env.sh" ] && [ -z "${SKIP_HW1_ENV:-}" ]; then
    set +u
    . "$HOME/scripts/hw1_env.sh" >/dev/null 2>&1 || true
    set -u
    cd "$DIR"
  fi
}

running() {
  [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null
}

do_stop() {
  if running; then
    PID=$(cat "$PIDFILE")
    kill "$PID" 2>/dev/null
    for _ in $(seq 1 20); do kill -0 "$PID" 2>/dev/null || break; sleep 0.3; done
    kill -0 "$PID" 2>/dev/null && kill -9 "$PID" 2>/dev/null
    echo "已停止（pid $PID）"
  else
    echo "未在运行"
  fi
  # 兜底：清掉占用 8100 的本用户进程
  OLD=$(ss -lntp 2>/dev/null | grep ":$PORT " | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2)
  if [ -n "${OLD:-}" ] && [ "$OLD" != "$$" ]; then
    ps -o user= -p "$OLD" 2>/dev/null | grep -q "$(whoami)" && kill -9 "$OLD" 2>/dev/null && echo "清理残留进程 $OLD"
  fi
  rm -f "$PIDFILE"
}

do_start() {
  local backend="$1"
  if running; then echo "已在运行（pid $(cat "$PIDFILE")），先执行 stop"; exit 1; fi
  if ss -lntp 2>/dev/null | grep -q ":$PORT "; then
    echo "✗ 端口 $PORT 已被占用："; ss -lntp 2>/dev/null | grep ":$PORT "
    exit 1
  fi
  load_env
  [ -n "$backend" ] && export HUNYUAN_BACKEND="$backend"
  PY=$(pick_python)
  echo "启动中 … 后端=$HUNYUAN_BACKEND  解释器=$PY  GPU=${CUDA_VISIBLE_DEVICES:-未设置}"
  setsid nohup "$PY" -m uvicorn main:app --host 0.0.0.0 --port "$PORT" \
    > "$LOGFILE" 2>&1 < /dev/null &
  echo $! > "$PIDFILE"
  for i in $(seq 1 40); do
    if curl -fsS --noproxy '*' "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
      echo "✓ 已就绪：http://127.0.0.1:$PORT${ROUTE_PREFIX:-/api/v1}  （pid $(cat "$PIDFILE")）"
      return 0
    fi
    sleep 0.5
  done
  echo "✗ 启动超时，最近日志："
  tail -25 "$LOGFILE"
  return 1
}

case "${1:-status}" in
  start)   do_start "" ;;
  mock)    do_start mock ;;
  real)    do_start world ;;
  stop)    do_stop ;;
  restart) do_stop; sleep 1; do_start "" ;;
  status)
    if running; then echo "运行中 pid=$(cat "$PIDFILE")"; else echo "未运行"; fi
    echo "--- 健康检查 ---"
    curl -sS --noproxy '*' "http://127.0.0.1:$PORT/healthz" 2>&1 | head -c 600; echo
    echo "--- 端口 ---"
    ss -lntp 2>/dev/null | grep ":$PORT " || echo "未监听 $PORT"
    ;;
  log)     tail -n "${2:-50}" "$LOGFILE" ;;
  gc)
    # 磁盘清理：每个作业约 700MB~1GB（glb + scene.zip），/home/D 空间紧张时需要。
    # 只匹配 outputs/hy3d_*/ 作业目录；显式排除 _uploads（参考图）、隐藏目录和索引文件。
    # 默认只打印，不删除；确认后加 --yes 才真的删，并同步清理私有索引。
    KEEP="${2:-10}"; shift 2 2>/dev/null || true
    [ -z "$KEEP" ] && KEEP=10
    # 读取 .env 里的 OUTPUT_DIR / STATE_DIR（不打印任何值，避免泄露令牌）
    if [ -f "$DIR/.env" ]; then
      set -a; . "$DIR/.env" >/dev/null 2>&1; set +a
    fi
    OUT_DIR="${OUTPUT_DIR:-$DIR/outputs}"
    ST_DIR="${STATE_DIR:-$(dirname "$OUT_DIR")/state}"
    mapfile -t DIRS < <(find "$OUT_DIR" -mindepth 1 -maxdepth 1 -type d \
        -name 'hy3d_*' ! -name '_uploads' ! -name '.*' -printf '%T@\t%p\n' 2>/dev/null \
      | sort -rn | tail -n +$((KEEP + 1)) | cut -f2-)
    if [ "${#DIRS[@]}" -eq 0 ]; then echo "没有超过 $KEEP 个的历史作业"; exit 0; fi
    TOTAL=$(du -sc "${DIRS[@]}" 2>/dev/null | tail -1 | cut -f1)
    echo "保留最近 $KEEP 个，以下 ${#DIRS[@]} 个将被删除（约 $((TOTAL / 1024)) MB）："
    for d in "${DIRS[@]}"; do echo "  $(du -sh "$d" 2>/dev/null | cut -f1)  $(basename "$d")"; done
    if [ "${1:-}" = "--yes" ]; then
      for d in "${DIRS[@]}"; do rm -rf "$d"; done
      # 同步清理私有索引 STATE_DIR/jobs.json 中对应的 jobId 与 idempotency 值
      PY=$(pick_python)
      if ! PYTHONIOENCODING=utf-8 "$PY" - "$ST_DIR/jobs.json" "${DIRS[@]}" <<'PYEOF'
import json, sys
from pathlib import Path
index = Path(sys.argv[1])
job_ids = {Path(p).name for p in sys.argv[2:]}
try:
    data = json.loads(index.read_text('utf-8'))
except FileNotFoundError:
    sys.exit(0)
except Exception as exc:
    print(f'索引读取失败，未清理：{exc}', file=sys.stderr)
    sys.exit(1)
jobs = data.get('jobs', {})
idem = data.get('idempotency', {})
removed = [jid for jid in job_ids if jid in jobs]
for jid in removed:
    jobs.pop(jid, None)
for key in [k for k, v in idem.items() if v in job_ids]:
    idem.pop(key, None)
tmp = index.with_suffix('.tmp')
tmp.write_text(json.dumps({'jobs': jobs, 'idempotency': idem}, ensure_ascii=False), 'utf-8')
tmp.replace(index)
print(f'索引已同步：移除 {len(removed)} 个作业记录')
PYEOF
      then
        echo "⚠ 索引同步失败，请手动检查 $ST_DIR/jobs.json"
      fi
      echo "✓ 已删除。注意：平台里指向这些作业的旧资产将无法再打开。"
    else
      echo "（仅预览。确认无误后执行：bash ctl.sh gc $KEEP --yes）"
    fi
    ;;
  *)       sed -n '3,13p' "$0" ;;
esac
