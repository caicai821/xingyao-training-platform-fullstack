"""
3D 场景生成工作台（单页，由适配器直接托管）

设计意图：页面与模型在同一台机器上，页面只通过同源接口驱动 HunyuanWorld-1.0，
不需要前端构建、不依赖任何 CDN，也不受「本机 ↔ 服务器」网络限制影响。

页面能力：
    文生 3D：文字描述 + 场景类型 + 关键元素 → 全景图 → 分层网格
    图生 3D：上传参考图 + 可选描述        → 全景图 → 分层网格
    结果展示：预览图 / 可拖拽 3D 查看器 / 产物打包下载

占位符由 main.py 在渲染时替换：__API_BASE__ / __TOKEN__ / __BACKEND__ / __MAXWORKERS__
"""

STUDIO_HTML = r"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>3D 场景生成工作台 · 混元世界 1.0</title>
<style>
  :root{
    --bg:#f5f7fb; --card:#ffffff; --line:#e3e8f0; --text:#1b2434; --sub:#65718a;
    --primary:#2563eb; --primary-soft:#eaf1ff; --ok:#0f9d6e; --warn:#c47f17; --err:#d93a3a;
    --radius:14px;
  }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{
    background:var(--bg); color:var(--text); font-size:14px; line-height:1.6;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif;
    padding:22px 18px 40px;
  }
  .wrap{max-width:1240px;margin:0 auto}
  header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:18px;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:12px}
  .logo{width:38px;height:38px;border-radius:11px;background:linear-gradient(135deg,#2563eb,#12b3a8);
        display:grid;place-items:center;color:#fff;font-weight:700;font-size:16px;letter-spacing:.5px}
  .brand h1{font-size:17px;margin:0;font-weight:600}
  .brand p{margin:2px 0 0;font-size:12.5px;color:var(--sub)}
  .status{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--sub);
          background:var(--card);border:1px solid var(--line);border-radius:999px;padding:7px 14px}
  .dot{width:8px;height:8px;border-radius:50%;background:#9aa6bb}
  .dot.ok{background:var(--ok);box-shadow:0 0 0 3px rgba(15,157,110,.15)}
  .dot.mock{background:var(--warn);box-shadow:0 0 0 3px rgba(196,127,23,.15)}
  .dot.bad{background:var(--err)}

  .layout{display:grid;grid-template-columns:420px 1fr;gap:18px;align-items:start}
  @media (max-width:960px){ .layout{grid-template-columns:1fr} }

  .card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 1px 2px rgba(16,24,40,.04)}
  .card-hd{padding:15px 18px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between}
  .card-hd h2{margin:0;font-size:14.5px;font-weight:600}
  .card-bd{padding:18px}

  /* 模式切换 */
  .tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:#eef2f8;padding:5px;border-radius:11px;margin-bottom:18px}
  .tab{border:0;background:transparent;padding:9px 0;border-radius:8px;font-size:13.5px;color:var(--sub);
       cursor:pointer;font-family:inherit;transition:.16s;font-weight:500}
  .tab.on{background:#fff;color:var(--primary);box-shadow:0 1px 3px rgba(16,24,40,.1)}

  .field{margin-bottom:15px}
  .field:last-child{margin-bottom:0}
  label{display:block;font-size:12.5px;color:var(--sub);margin-bottom:6px;font-weight:500}
  label .req{color:var(--err);margin-left:2px}
  input[type=text],textarea,select{
    width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:9px;font-size:13.5px;
    font-family:inherit;color:var(--text);background:#fcfdff;outline:none;transition:.15s;resize:vertical
  }
  input[type=text]:focus,textarea:focus,select:focus{border-color:#a8c2ff;background:#fff;box-shadow:0 0 0 3px rgba(37,99,235,.1)}
  textarea{min-height:88px;line-height:1.65}
  .hint{font-size:11.5px;color:#93a0b5;margin-top:5px}

  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{border:1px solid var(--line);background:#fff;border-radius:999px;padding:5px 11px;font-size:12.5px;
        color:var(--sub);cursor:pointer;font-family:inherit;transition:.14s}
  .chip:hover{border-color:#b9cbee;color:var(--primary)}
  .chip.on{background:var(--primary-soft);border-color:#b9cbee;color:var(--primary);font-weight:500}

  .drop{border:1.5px dashed #c8d3e4;border-radius:11px;background:#fafcff;padding:22px 14px;text-align:center;
        cursor:pointer;transition:.16s}
  .drop:hover{border-color:#94b4f0;background:#f5f9ff}
  .drop.has{padding:10px;border-style:solid;border-color:#b9cbee;background:#f7faff}
  .drop img{max-width:100%;max-height:170px;border-radius:8px;display:block;margin:0 auto}
  .drop .t{font-size:13px;color:var(--sub)}
  .drop .s{font-size:11.5px;color:#9aa6bb;margin-top:3px}

  .btn{width:100%;border:0;border-radius:10px;padding:12px;font-size:14px;font-weight:600;color:#fff;
       background:var(--primary);cursor:pointer;font-family:inherit;transition:.16s;margin-top:4px}
  .btn:hover:not(:disabled){background:#1d54d0}
  .btn:disabled{background:#b9c6dc;cursor:not-allowed}
  .btn.ghost{background:#fff;color:var(--primary);border:1px solid #c9d8f5}
  .btn.ghost:hover{background:var(--primary-soft)}

  /* 结果区 */
  .empty{padding:64px 20px;text-align:center;color:#9aa6bb}
  .empty .ico{font-size:34px;opacity:.35;margin-bottom:10px}
  .empty b{display:block;color:#6b7891;font-weight:500;margin-bottom:4px;font-size:13.5px}

  .prog{padding:34px 28px}
  .prog .stage{font-size:14px;font-weight:600;margin-bottom:4px}
  .prog .sub{font-size:12.5px;color:var(--sub);margin-bottom:16px}
  .bar{height:8px;border-radius:99px;background:#eef2f8;overflow:hidden}
  .bar > i{display:block;height:100%;width:0;border-radius:99px;
           background:linear-gradient(90deg,#2563eb,#12b3a8);transition:width .5s ease}
  .steps{display:flex;justify-content:space-between;margin-top:14px;font-size:11.5px;color:#9aa6bb}
  .steps span.on{color:var(--primary);font-weight:600}

  .res-hd{padding:14px 18px;border-bottom:1px solid var(--line);display:flex;align-items:center;
          justify-content:space-between;gap:12px;flex-wrap:wrap}
  .badge{font-size:12px;padding:3px 10px;border-radius:999px;background:#e8f7f1;color:var(--ok);font-weight:600}
  .badge.fail{background:#fdecec;color:var(--err)}
  .res-body{padding:18px}
  .viewer{width:100%;height:460px;border:1px solid var(--line);border-radius:11px;background:#fff;display:block}
  .preview{width:100%;border:1px solid var(--line);border-radius:11px;display:block}
  .meta{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
  .meta .m{font-size:12px;color:var(--sub);background:#f4f7fc;border-radius:8px;padding:6px 11px}
  .meta .m b{color:var(--text);font-weight:600}
  .acts{display:flex;gap:10px;margin-top:16px;flex-wrap:wrap}
  .acts a{flex:1;min-width:150px;text-align:center;text-decoration:none;border-radius:10px;padding:10px 14px;
          font-size:13px;font-weight:600;border:1px solid #c9d8f5;color:var(--primary);background:#fff}
  .acts a:hover{background:var(--primary-soft)}
  .acts a.solid{background:var(--primary);color:#fff;border-color:var(--primary)}
  .acts a.solid:hover{background:#1d54d0}
  .errbox{margin:18px;padding:14px 16px;border-radius:11px;background:#fdf2f2;border:1px solid #f7d4d4;color:#b02a2a;font-size:13px}
  .errbox b{display:block;margin-bottom:4px}
  .note{margin-top:14px;font-size:12.5px;color:var(--sub);background:#f7f9fc;border-radius:9px;padding:11px 13px;line-height:1.65}

  .hist{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
  .hist button{border:1px solid var(--line);background:#fff;border-radius:8px;padding:6px 11px;font-size:12px;
               color:var(--sub);cursor:pointer;font-family:inherit;max-width:100%;overflow:hidden;
               text-overflow:ellipsis;white-space:nowrap}
  .hist button:hover{border-color:#b9cbee;color:var(--primary)}
  footer{margin-top:20px;text-align:center;font-size:11.5px;color:#a3aec2}
  .spin{display:inline-block;width:13px;height:13px;border:2px solid rgba(255,255,255,.45);
        border-top-color:#fff;border-radius:50%;animation:r .8s linear infinite;vertical-align:-2px;margin-right:7px}
  @keyframes r{to{transform:rotate(360deg)}}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <div class="logo">3D</div>
      <div>
        <h1>3D 场景生成工作台</h1>
        <p>启澄 · 星耀童行 &nbsp;|&nbsp; 混元世界 HunyuanWorld-1.0</p>
      </div>
    </div>
    <div class="status"><span class="dot" id="dot"></span><span id="statusText">正在连接生成服务…</span></div>
  </header>

  <div class="layout">
    <!-- 左：参数 -->
    <section class="card">
      <div class="card-hd"><h2>生成要求</h2><span style="font-size:12px;color:#9aa6bb" id="modeTag">文生 3D</span></div>
      <div class="card-bd">
        <div class="tabs">
          <button class="tab on" id="tabText">文生 3D</button>
          <button class="tab" id="tabImage">图生 3D</button>
        </div>

        <!-- 文生 -->
        <div id="paneText">
          <div class="field">
            <label>场景描述<span class="req">*</span></label>
            <textarea id="prompt" placeholder="例如：一间安静的小学教室，靠窗有一张独立课桌，墙上有黑板和流程卡，光线柔和，没有其他学生"></textarea>
            <div class="hint">描述得越具体，全景图越贴合。建议写清空间、物件、光线。</div>
          </div>
        </div>

        <!-- 图生 -->
        <div id="paneImage" style="display:none">
          <div class="field">
            <label>参考图片<span class="req">*</span></label>
            <div class="drop" id="drop">
              <div class="t" id="dropT">点击选择图片，或拖拽到这里</div>
              <div class="s" id="dropS">支持 JPG / PNG，建议 2:1 全景或清晰场景照</div>
            </div>
            <input type="file" id="file" accept="image/*" style="display:none" />
          </div>
          <div class="field">
            <label>补充描述（可选）</label>
            <textarea id="imgPrompt" style="min-height:64px" placeholder="例如：把这张教室照片延伸成完整的 360 度场景，保持原有布局与色调"></textarea>
          </div>
        </div>

        <div class="field">
          <label>场景类型</label>
          <select id="sceneType">
            <option value="小学课堂">小学课堂</option>
            <option value="资源教室">资源教室</option>
            <option value="家庭客厅">家庭客厅</option>
            <option value="校园走廊">校园走廊</option>
            <option value="户外操场">户外操场</option>
            <option value="其他场景">其他场景</option>
          </select>
        </div>

        <div class="field">
          <label>关键元素<span class="hint" style="display:inline;margin-left:6px">（决定前景分层，影响可交互性）</span></label>
          <div class="chips" id="chips"></div>
        </div>

        <div class="field">
          <label>视觉风格</label>
          <div class="chips" id="styles"></div>
        </div>

        <button class="btn" id="go">开始生成</button>
        <div class="hint" style="margin-top:10px;text-align:center" id="costHint">首次生成约 3–8 分钟，请勿关闭页面</div>
      </div>
    </section>

    <!-- 右：结果 -->
    <section class="card" id="right">
      <div class="card-hd"><h2>生成结果</h2><span id="jobTag" style="font-size:12px;color:#9aa6bb"></span></div>
      <div id="panel">
        <div class="empty">
          <div class="ico">◫</div>
          <b>还没有生成记录</b>
          在左侧填写要求后点击「开始生成」，结果会显示在这里
        </div>
      </div>
    </section>
  </div>
  <footer>后端：<span id="backendTag">-</span> &nbsp;·&nbsp; 由 HunyuanWorld-1.0 提供 3D 场景生成</footer>
</div>

<script type="module">
const API = "__API_BASE__";
const TOKEN = "__TOKEN__";

/* ---------------- 状态 ---------------- */
let mode = 'text';
let uploading = null;      // {uploadId, url, name}
let pollTimer = null;
let currentJob = null;

const $ = (id) => document.getElementById(id);
const ELEMENTS = ['独立课桌','黑板','流程卡','书架','椅子','讲台','柜子','地毯','窗户','绿植','玩具','积木','绘本','滑梯','秋千'];
const STYLES = ['写实风格','暖色调','柔和光线','低饱和','卡通风格'];

/* ---------------- 初始化 ---------------- */
function renderChips(box, items, single) {
  box.innerHTML = '';
  items.forEach((name, i) => {
    const el = document.createElement('button');
    el.className = 'chip' + ((single && i === 0) ? ' on' : '');
    el.textContent = name;
    el.onclick = () => {
      if (single) { [...box.children].forEach(c => c.classList.remove('on')); el.classList.add('on'); }
      else { el.classList.toggle('on'); }
    };
    box.appendChild(el);
  });
}
renderChips($('chips'), ELEMENTS, false);
renderChips($('styles'), STYLES, true);
$('styles').children[0].classList.add('on');

$('tabText').onclick = () => setMode('text');
$('tabImage').onclick = () => setMode('image');
function setMode(m) {
  mode = m;
  $('tabText').classList.toggle('on', m === 'text');
  $('tabImage').classList.toggle('on', m === 'image');
  $('paneText').style.display = m === 'text' ? '' : 'none';
  $('paneImage').style.display = m === 'image' ? '' : 'none';
  $('modeTag').textContent = m === 'text' ? '文生 3D' : '图生 3D';
  resetDrop();
  $('costHint').textContent = m === 'text'
    ? '首次生成约 3–8 分钟，请勿关闭页面'
    : '图生模式需要先加载图像编辑模型，首次可能额外下载权重';
}

/* ---------------- 上传 ---------------- */
$('drop').onclick = () => $('file').click();
$('file').onchange = (e) => { if (e.target.files[0]) doUpload(e.target.files[0]); };
['dragenter','dragover'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').style.borderColor = '#2563eb'; }));
['dragleave','drop'].forEach(ev => $('drop').addEventListener(ev, e => { e.preventDefault(); $('drop').style.borderColor = ''; }));
$('drop').addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) doUpload(f); });

function resetDrop() {
  uploading = null;
  $('drop').classList.remove('has');
  $('drop').innerHTML = '<div class="t">点击选择图片，或拖拽到这里</div>'
                      + '<div class="s">支持 JPG / PNG，建议 2:1 全景或清晰场景照</div>';
}

async function doUpload(file) {
  if (!file.type.startsWith('image/')) { toast('只支持图片文件'); return; }
  $('drop').classList.add('has');
  $('drop').innerHTML = '<div class="t">上传中…</div>';
  try {
    const res = await fetch(`${API}/uploads?filename=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + TOKEN, 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.error && data.error.message) || '上传失败');
    uploading = data;
    $('drop').innerHTML = `<img src="${data.url}" alt="预览" />`
                        + `<div class="s" style="margin-top:8px">${file.name} · 点击可重新选择</div>`;
  } catch (err) {
    toast('图片上传失败：' + err.message);
    resetDrop();
  }
}

/* ---------------- 提交 ---------------- */
$('go').onclick = async () => {
  const btn = $('go');
  const prompt = (mode === 'text' ? $('prompt').value : $('imgPrompt').value).trim();
  if (mode === 'text' && prompt.length < 4) { toast('请先填写场景描述'); $('prompt').focus(); return; }
  if (mode === 'image' && !uploading) { toast('请先选择一张参考图片'); return; }

  const keyElements = [...$('chips').querySelectorAll('.chip.on')].map(c => c.textContent);
  const visualStyle = [...$('styles').querySelectorAll('.chip.on')].map(c => c.textContent);
  const name = prompt.slice(0, 24) || (uploading && uploading.name) || '未命名场景';

  const payload = {
    taskId: 'studio_' + Date.now(),
    attempt: 1,
    sourceType: mode === 'text' ? 'text' : 'image',
    sceneName: name,
    scenePurpose: '',
    prompt: prompt,
    sceneConfig: {
      sceneType: $('sceneType').value,
      complexity: '适中',
      visualStyle: visualStyle,
      sensoryPrefs: ['减少视觉干扰'],
      keyElements: keyElements,
      avoidElements: ['突发噪音'],
      characters: ''
    },
    uploadIds: mode === 'image' && uploading ? [uploading.uploadId] : []
  };

  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span>提交中…';
  try {
    const res = await fetch(`${API}/jobs`, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + TOKEN,
        'Content-Type': 'application/json',
        'Idempotency-Key': payload.taskId + ':1'
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.error && data.error.message) || '提交失败');
    currentJob = data.jobId;
    $('jobTag').textContent = data.jobId;
    history.unshift({ id: data.jobId, name: name, at: Date.now() });
    history = history.slice(0, 8);
    localStorage.setItem('studio_hist', JSON.stringify(history));
    renderHistory();
    showProgress(0, 'queued');
    poll();
  } catch (err) {
    renderError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '开始生成';
  }
};

/* ---------------- 轮询 ---------------- */
function poll() {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(tick, 1500);
}
async function tick() {
  if (!currentJob) return;
  try {
    const res = await fetch(`${API}/jobs/${currentJob}`, { headers: { 'Authorization': 'Bearer ' + TOKEN } });
    const data = await res.json();
    if (data.status === 'succeeded') { renderResult(data.result || {}); return; }
    if (data.status === 'failed') { renderError((data.error && data.error.message) || '生成失败'); return; }
    if (data.status === 'cancelled') { renderError('作业已取消'); return; }
    showProgress(data.progress || 0, data.status);
    poll();
  } catch (err) {
    showProgress(0, 'reconnect');
    poll();
  }
}

/* ---------------- 渲染 ---------------- */
function stageOf(status, p) {
  if (status === 'queued') return ['排队中', '等待显卡空闲', 0];
  if (status === 'reconnect') return ['连接中断，正在重试', '生成仍在服务器进行', p];
  if (p < 55) return ['正在生成全景图', '文生全景 / 图像延伸，视显卡而定需要几分钟', 1];
  if (p < 85) return ['正在重建 3D 场景', '把全景图分解成背景 + 前景分层网格', 2];
  return ['正在整理产物', '合成 GLB、生成预览图与打包文件', 3];
}
function showProgress(p, status) {
  const [title, sub, step] = stageOf(status, p);
  $('panel').innerHTML = `
    <div class="prog">
      <div class="stage">${title}</div>
      <div class="sub">${sub}</div>
      <div class="bar"><i style="width:${Math.max(3, p)}%"></i></div>
      <div class="steps">
        <span class="${step >= 0 ? 'on' : ''}">提交</span>
        <span class="${step >= 1 ? 'on' : ''}">全景图</span>
        <span class="${step >= 2 ? 'on' : ''}">3D 重建</span>
        <span class="${step >= 3 ? 'on' : ''}">完成</span>
      </div>
      <div class="note">当前进度 ${p}%　作业号 ${currentJob || '-'}<br>生成在服务器后台进行，可以离开此页，稍后用作业号回来查看。</div>
    </div>`;
}

function renderResult(r) {
  const bits = [];
  if (r.previewUrl) bits.push(`<img class="preview" src="${r.previewUrl}" alt="场景预览" />`);
  if (r.sceneUrl) bits.push(`<iframe class="viewer" src="${r.sceneUrl}" title="3D 场景"></iframe>`);
  else if (r.modelUrl) bits.push(`<iframe class="viewer" src="${API.replace('/api/v1','')}/files/${currentJob}/viewer.html" title="3D 场景"></iframe>`);

  const acts = [];
  if (r.sceneFileUrl) acts.push(`<a class="solid" href="${r.sceneFileUrl}" target="_blank" rel="noopener">下载场景包</a>`);
  if (r.modelUrl) acts.push(`<a href="${r.modelUrl}" target="_blank" rel="noopener">下载模型文件</a>`);
  if (r.previewUrl) acts.push(`<a href="${r.previewUrl}" target="_blank" rel="noopener">查看全景预览</a>`);

  $('panel').innerHTML = `
    <div class="res-hd">
      <span class="badge">生成完成</span>
      <span style="font-size:12px;color:#9aa6bb">可拖拽旋转 · 滚轮缩放</span>
    </div>
    <div class="res-body">
      ${bits.join('')}
      <div class="meta">
        ${r.resolution ? `<div class="m">分辨率 <b>${r.resolution}</b></div>` : ''}
        ${r.notes ? `<div class="m">${r.notes}</div>` : ''}
      </div>
      ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}
      <div class="note">拖拽 3D 视图可旋转，滚轮缩放。若模型为单层网格，说明该场景前景元素未被识别分层，可在左侧「关键元素」中补充常见物件后重新生成。</div>
    </div>`;
}

function renderError(msg) {
  $('panel').innerHTML = `
    <div class="res-hd"><span class="badge fail">生成失败</span>
      <span style="font-size:12px;color:#9aa6bb">${currentJob || ''}</span></div>    <div class="errbox"><b>没有拿到结果</b>${msg}</div>
    <div class="res-body" style="padding-top:0">
      <div class="note">常见原因：显存不足（同时跑了其他任务）、模型权重未下载完整、参考图无法读取。<br>
      服务器上的 <code>~/adapter.log</code> 和作业目录里的 <code>generation.log</code> 会写明具体阶段。</div>
    </div>`;
}

function toast(msg) {
  const el = document.createElement('div');
  el.textContent = msg;
  el.style.cssText = 'position:fixed;left:50%;top:22px;transform:translateX(-50%);background:#1b2434;color:#fff;'
    + 'padding:10px 18px;border-radius:10px;font-size:13px;z-index:99;box-shadow:0 6px 20px rgba(0,0,0,.18)';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

/* ---------------- 历史 ---------------- */
let history = [];
try { history = JSON.parse(localStorage.getItem('studio_hist') || '[]'); } catch (e) { history = []; }
function renderHistory() {
  if (!history.length) return;
  const box = document.createElement('div');
  box.className = 'hist';
  history.forEach(h => {
    const b = document.createElement('button');
    b.textContent = h.name;
    b.title = h.id;
    b.onclick = () => loadJob(h.id);
    box.appendChild(b);
  });
  const holder = $('right').querySelector('.card-bd') || $('panel');
  const old = $('right').querySelector('.hist');
  if (old) old.remove();
  $('right').appendChild(box);
}
async function loadJob(id) {
  currentJob = id;
  $('jobTag').textContent = id;
  showProgress(0, 'queued');
  tick();
}

/* ---------------- 健康检查 ---------------- */
async function health() {
  try {
    const res = await fetch('/healthz');
    const d = await res.json();
    const mock = (d.backend || '').toLowerCase() === 'mock';
    $('dot').className = 'dot ' + (mock ? 'mock' : 'ok');
    $('statusText').textContent = mock ? '服务在线 · 演示占位模式' : '服务在线 · ' + d.backend;
    $('backendTag').textContent = d.backend;
  } catch (e) {
    $('dot').className = 'dot bad';
    $('statusText').textContent = '生成服务未响应';
  }
}
health();

/* 支持 ?job=xxx 直接查看历史作业 */
const qs = new URLSearchParams(location.search);
if (qs.get('job')) loadJob(qs.get('job'));
renderHistory();
</script>
</body>
</html>
"""
