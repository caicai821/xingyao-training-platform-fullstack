# 空教室参考图与 3DGS 采集来源

> **先看结论**：网上零散的空教室照片是**单视角参考图**，不能直接拿来做 3DGS。3DGS 需要同一间教室、同一光照、连续多视角、有重叠的照片/视频。下面把资源分成两类：
>
> - **A. 参考图**：用于构图、配色、家具布局、生成提示词；
> - **B. 多视角/3D 数据**：才可能用于重建或 3DGS 训练。

## A. 免费授权参考图（单视角）

### Wikimedia Commons（自由许可，逐文件核对）

分类页（可持续扩展）：<https://commons.wikimedia.org/wiki/Category:Classrooms>

| 文件页 | 说明 | 备注 |
| --- | --- | --- |
| <https://commons.wikimedia.org/wiki/File:Empty_classroom_at_CommuniKids.jpg> | 空教室，4825×3188 | 文件页标注具体 CC 许可 |
| <https://commons.wikimedia.org/wiki/File:Empty_Classroom.JPG> | 空教室，2592×1936 | 文件页标注具体 CC 许可 |
| <https://commons.wikimedia.org/wiki/File:Empty_classroom_with_benches_spread_out_during_the_pandemic_year_in_Goa,_2021.jpg> | 疫情期空教室，4912×3264 | 文件页标注具体 CC 许可 |
| <https://commons.wikimedia.org/wiki/File:Empty_interior_half_portable_modular_classroom_IMG_7277.jpg> | 简易教室内部，1200×1600 | 文件页标注具体 CC 许可 |
| <https://commons.wikimedia.org/wiki/File:Elementary_Classroom.jpg> | 小学教室，2448×3264 | 文件页标注具体 CC 许可 |
| <https://commons.wikimedia.org/wiki/File:Econclassroom.JPG> | 空教室，2592×1944 | 文件页标注具体 CC 许可 |

下载示例（把文件名替换成上表中的名字）：

```bash
curl -L "https://commons.wikimedia.org/wiki/Special:FilePath/Empty_classroom_at_CommuniKids.jpg?width=2000" \
  -o empty-classroom-01.jpg
```

> Commons 文件页会给出 CC BY-SA / CC0 / Public Domain 等具体许可；商用前逐一核对，保留作者署名与许可链接。

### Unsplash / Pexels（免费图库，单视角）

- Unsplash 搜索：<https://unsplash.com/s/photos/empty-classroom>
- Unsplash 示例（空讲堂）：<https://unsplash.com/photos/empty-lecture-hall-with-rows-of-seats-I8PUo5Xk8DU>
- Pexels 搜索：<https://www.pexels.com/search/empty%20classroom/>

Unsplash/Pexels 许可宽松，适合做参考图和生成提示词；但它们是不同教室、不同相机、不同光照的单张照片，**不能直接喂给 COLMAP/3DGS**。

## B. 多视角 / 3D 数据集（可能用于重建）

| 数据集 | 内容 | 访问方式 | 对 3DGS 的适合度 |
| --- | --- | --- | --- |
| **ScanNet++** | 460 个高保真室内场景、280k 张 DSLR 图、COLMAP 位姿、iPhone RGB-D | 申请/协议：<https://kaldir.vc.in.tum.de/scannetpp/> | **最高**：DSLR 图 + 位姿，适合直接跑 3DGS；需自己筛选教室类场景 |
| ScanNet V2 | 1,513 次扫描、2.5M 视图、RGB-D + 位姿 + mesh | 申请/协议：<http://www.scan-net.org/> | 高：可跑 3DGS，画质低于 ScanNet++ |
| Matterport3D | 90 个建筑、10,800 张 360 全景、RGB-D | 申请/协议：<https://niessner.github.io/Matterport/> | 中高：全景可采样透视视图；教室场景不保证；研究许可 |
| HM3D | 1,000 个真实室内扫描，Habitat 格式 | 申请：<https://aihabitat.org/datasets/hm3d/> | 中：偏住宅；可用于场景理解，3DGS 需转换 |
| S3DIS | 271 个房间（含教室/办公室）点云 + RGB | Stanford 许可：<http://buildingparser.stanford.edu/dataset.html> | 中：点云可做布局/几何参考，不是原始多视角照片 |
| ARKitScenes | 5,000+ 室内场景，RGB-D + 位姿 | 研究许可：<https://github.com/apple/ARKitScenes> | 中高：可筛选教室类场景；需预处理 |
| Zillow Indoor | 360 全景 + 户型 | <https://github.com/zillow/zind> | 低：偏住宅 |

> 这些数据集通常需要注册、签署研究协议；商用/对外交付前必须确认许可。它们不保证包含“中国小学/幼儿园教室”，需要自己筛选场景。

## C. 快速 demo 的替代路径

1. **Sketchfab 可下载教室模型**：<https://sketchfab.com/search?q=classroom&type=models>
   - 筛选 `Downloadable` + CC 许可；
   - 在 Blender 里渲染 200–300 个视角 + 相机位姿，再训 3DGS；
   - 优点：可控、无需现场；缺点：不是真实教室，画面取决于模型质量。
2. **自己拍一间空教室（最推荐）**：
   - 100–300 张，三圈高度（眼平、略高、略低），70% 重叠；
   - 固定曝光/白平衡，不用 HDR、不美颜、不裁切；
   - 覆盖四面墙、角落、桌面、门、老师位、天花板和地面；
   - 无儿童、无姓名、无作品；取得园所授权；
   - 用 `scripts/3dgs/README.md` 的流程重建，导出 `scene.spz`/`.sog`；
   - 在 `public/scenes/<id>/` 放 `scene.spz`、`proxy.glb`、`actor.webm`、`anchors.json`；
   - 回平台“实景重建”页登记并检测文件。
3. **AI 生成全景/概念图**：用 HunyuanWorld 或图像模型生成教室全景，作为构图参考或演示；它不是真实空间，不能替代 3DGS 采集。

## D. 3DGS 拍摄清单（现场用）

- 手机/相机固定焦距，关闭美颜、HDR、夜景多帧；
- 同一间教室、同一时间段，光线稳定；
- 三圈拍摄：眼平一圈、举高一圈、蹲低一圈；
- 每两张至少 70% 重叠，转角处多拍；
- 桌面、椅子下方、门框、窗台、黑板、老师位单独补拍；
- 不要有人走动、不要开闪灯、不要逆光；
- 拍完先跑 COLMAP 看是否全 registered；失败就补拍；
- 3DGS 训练后清 floaters/破洞，锚点只放在重建质量好的区域；
- 单房间 20–150MB（SPZ/SOG）属于正常。

## E. 直接结论

- 如果目标是**照片级、可用于孤独症训练的真实教室**：自己拍，或申请 ScanNet++ 并筛选教室场景；网上单张照片只能做参考。
- 如果目标是**快速演示 3DGS 舞台**：用 Sketchfab CC 教室模型渲染多视角，或先用 AI 全景 + 现有全景模式；明确标注“演示”。
- 不建议把 hellorf、58pic、千图、包图等图库照片直接下载进项目：授权不明确，且单视角无法重建。
