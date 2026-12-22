# 混元世界 HunyuanWorld-1.0 · 3D 场景生成服务

把 **HunyuanWorld-1.0** 包装成一个带网页界面的生成服务：网页提交「文生 3D」或「图生 3D」
要求 → 服务器调用混元模型生成 → 结果回到同一个网页里展示（全景预览 + 可拖拽 3D + 产物下载）。

---

## 1. 它是怎么串起来的

```
浏览器  ──HTTP──>  本服务（FastAPI :8100）
                      ├── /studio            生成工作台（单页，无需构建）
                      ├── /api/v1/uploads    图生 3D 的图片直传
                      ├── /api/v1/jobs       提交作业
                      ├── /api/v1/jobs/{id}  查询进度 / 结果
                      └── /files/...         产物静态托管（GLB / 预览图 / 查看器 / zip）
                              │
                              └── subprocess ──> hyworld1 python
                                                   demo_panogen.py   文/图 → 全景图
                                                   demo_scenegen.py  全景 → 分层网格
```

两条输入路径：

| 模式 | 输入 | 模型侧调用 |
|---|---|---|
| **文生 3D** | 文字描述 + 场景类型 + 关键元素 + 风格 | `demo_panogen.py --prompt ...`（FLUX.1-dev 文生全景） |
| **图生 3D** | 上传参考图 + 可选补充描述 | `demo_panogen.py --image_path ... --prompt ...`（FLUX.1-Fill-dev 图像延伸） |

两段都完成后，把 `mesh_layer*.ply` 用 trimesh 合并成 `model.glb`，全景裁成 16:9 预览图，
再生成 `viewer.html` + `scene.zip`。

> **为什么需要这一层**：World 1.0 只有 CLI，没有 HTTP 接口，也没有任务队列、进度、
> 幂等和产物托管。浏览器不可能直接调用 `demo_*.py`。

## 2. 启动（GPU 服务器）

```bash
cd ~/hunyuanworld-adapter
bash start.sh          # 自动 source .env、预检路径与依赖，然后前台跑 uvicorn
```

启动成功会打印配置摘要，最后停在 `Uvicorn running on http://0.0.0.0:8100`。

后台常驻：

```bash
nohup bash start.sh > ~/adapter.log 2>&1 &
```

## 3. 访问

- 直接访问：`http://<服务器IP>:8100/studio`
- 若本机与服务器不同网段（零信任 / VPN 只放行部分流量），用出站隧道：

```bash
~/bin/cloudflared tunnel --url http://127.0.0.1:8100 --no-autoupdate
```

会打印一个 `https://xxx.trycloudflare.com`，浏览器打开 `https://xxx.trycloudflare.com/studio` 即可。
`PUBLIC_BASE_URL=auto` 让结果里的文件链接自动跟随隧道域名，换地址不用改配置。

## 4. 关键配置（.env）

| 变量 | 说明 |
|---|---|
| `HUNYUANWORLD_DIR` | 1.0 仓库绝对路径（含 `demo_panogen.py`） |
| `HUNYUANWORLD_PYTHON` | **装了 torch 的**解释器绝对路径 |
| `PUBLIC_BASE_URL` | `auto` = 按请求 Host 推导；也可写死域名 |
| `MAX_WORKERS` | 同时生成数，默认 1；单作业吃满一张卡 |
| `HUNYUANWORLD_FP8` | A800/3090 等 Ampere 卡必须为 0 |
| `HUNYUANWORLD_LABELS_FG1/2` | 留空则由「关键元素」自动映射英文标签 |

完整项见 `.env.example`。

## 5. 与「启澄·星耀童行」平台对接（可选）

平台侧的 `server/src/providers/real.ts` 用的就是同一套 `POST /jobs` + `GET /jobs/{id}`，
所以平台可以直接指向本服务：

```env
SCENE_PROVIDER=real
SCENE_PROVIDER_URL=https://<隧道域名>/api/v1
SCENE_PROVIDER_TOKEN=<与 PROVIDER_TOKEN 一致>
```

通过 URL 提交参考图时，在适配器进程配置 `REFERENCE_IMAGE_ORIGINS`。填写网关或平台签名图服务的完整来源（协议、域名及非默认端口），多个来源用逗号分隔。适配器只接受这些来源的参考图下载路径，且拒绝重定向。工作台上传的参考图使用上传编号。

注意两点：

- 平台回传的结果字段只接受「缺省」或合法 URL，**不能返回 null**（代码已处理）。
- 平台的 `image` 场景会给签名 URL，服务器要能反向下载到；页面直传（`uploadIds`）没有这个限制。

## 6. 已知边界

- 1.0 输出的是**分层网格**而非带交互热区的课堂场景；可交互性依赖前景分层是否命中。
- 中文关键元素通过内置映射表转英文标签（`desk` / `blackboard` / `card` …），表里没有的词会被忽略。
- `demo_panogen.py` 文生与图生用的是**两个不同模型**，图生首次会额外下载权重。
- 产物目录会持续增长，建议单独指到大盘（`OUTPUT_DIR`）。
