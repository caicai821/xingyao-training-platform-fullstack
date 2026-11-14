#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# HunyuanWorld-1.0 部署环境探测
# 用法：在 GPU 服务器上执行  bash probe-env.sh
# 目的：把输出整段贴回来，我就能把适配器的 .env 填好
# 只读操作，不安装、不修改任何东西
# ---------------------------------------------------------------------------

echo "=============== 1. 仓库位置 ==============="
REPO=""
for c in \
  "$HOME/HunyuanWorld-1.0" \
  /opt/HunyuanWorld-1.0 \
  /root/HunyuanWorld-1.0 \
  /data/HunyuanWorld-1.0 \
  /workspace/HunyuanWorld-1.0 \
  "$(pwd)"; do
  if [ -f "$c/demo_panogen.py" ]; then REPO="$c"; break; fi
done
if [ -z "$REPO" ]; then
  echo "常见位置没有，正在全盘搜索 demo_panogen.py（可能要 30~90 秒）..."
  REPO=$(find / -maxdepth 7 -name demo_panogen.py -type f 2>/dev/null | head -1 | xargs -r dirname)
fi
if [ -n "$REPO" ]; then
  echo "HUNYUANWORLD_DIR=$REPO"
  echo "  demo_panogen.py : $([ -f "$REPO/demo_panogen.py" ] && echo 有 || echo 缺)"
  echo "  demo_scenegen.py: $([ -f "$REPO/demo_scenegen.py" ] && echo 有 || echo 缺)"
  echo "  目录大小: $(du -sh "$REPO" 2>/dev/null | cut -f1)"
else
  echo "未找到 demo_panogen.py —— 仓库可能没克隆下来，或名字不同"
fi

echo
echo "=============== 2. Python 解释器 ==============="
for p in \
  "$(command -v python3 2>/dev/null)" \
  "$(command -v python 2>/dev/null)" \
  /opt/conda/bin/python \
  /opt/conda/envs/*/bin/python \
  "$HOME/miniconda3/bin/python" \
  "$HOME/miniconda3/envs"*/bin/python \
  "$HOME/anaconda3/bin/python" \
  "$HOME/anaconda3/envs"*/bin/python; do
  [ -n "$p" ] && [ -x "$p" ] || continue
  v=$("$p" -c 'import sys;print(sys.version.split()[0])' 2>/dev/null) || continue
  t=$("$p" -c 'import torch;print("torch",torch.__version__,"cuda",torch.version.cuda,"avail",torch.cuda.is_available())' 2>/dev/null)
  [ -n "$t" ] || t="无 torch"
  echo "$p  |  py $v  |  $t"
done

echo
echo "=============== 3. GPU ==============="
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>/dev/null
  echo "CUDA 版本: $(nvidia-smi 2>/dev/null | grep -oE 'CUDA Version: [0-9.]+' | head -1)"
else
  echo "nvidia-smi 不存在 —— 驱动没装或不在容器里"
fi

echo
echo "=============== 4. 脚本实际参数（确认与适配器调用一致）==============="
if [ -n "$REPO" ]; then
  for f in demo_panogen.py demo_scenegen.py; do
    if [ -f "$REPO/$f" ]; then
      echo "$f 的参数:"
      grep -oE "'--[a-zA-Z0-9_]+'|\"--[a-zA-Z0-9_]+\"" "$REPO/$f" 2>/dev/null | tr -d "'\"" | sort -u | tr '\n' ' '
      echo
    fi
  done
fi

echo
echo "=============== 5. 网络 ==============="
echo -n "出口公网 IP: "
curl -s -m 6 https://ifconfig.me 2>/dev/null || echo "取不到（可能无外网）"
echo -n "能否访问外网: "
curl -s -o /dev/null -m 6 -w "%{http_code}\n" https://www.baidu.com 2>/dev/null || echo "不通"
echo -n "本机监听端口: "
(ss -lntp 2>/dev/null || netstat -lntp 2>/dev/null) | grep -E "LISTEN" | awk '{print $4}' | grep -oE "[0-9]+$" | sort -un | tr '\n' ' '
echo

echo
echo "=============== 6. 磁盘剩余（模型权重很占地方）==============="
df -h / 2>/dev/null | tail -1

echo
echo "=============== 结论：可直接粘贴的 .env 片段 ==============="
echo "HUNYUAN_BACKEND=world"
echo "HUNYUANWORLD_DIR=${REPO:-<没找到，请手动填>}"
echo "HUNYUANWORLD_PYTHON=<从上面第 2 节挑带 torch 的那个，填绝对路径>"
