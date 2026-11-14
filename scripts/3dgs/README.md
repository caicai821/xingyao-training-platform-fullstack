# 3DGS 实景重建（Phase 1 手动管线）

Phase 1 不在网页里自动跑 3DGS。推荐两条路：

1. **云端/手机工具**：Luma AI、Polycam 等，拍完上传，导出 `.spz` / `.sog` / `.ply`。
2. **本地开源管线**：COLMAP + 3D Gaussian Splatting / gsplat / Spark 示例训练脚本，需要 NVIDIA GPU 和 CUDA 环境。

## 采集

- 只拍空教室/空房间；不要拍儿童、姓名、作品、可识别窗外信息。
- 手机环绕拍 100–300 张，覆盖四面墙、角落、桌面、门和老师位。
- 光线稳定，避免逆光、强闪、运动模糊；不要裁剪、美颜。
- 取得园所/监护人授权；原始照片只在本机或约定环境处理。

## 重建与导入

```powershell
# 1. 把导出的 3DGS 文件放到一个临时目录，例如：
#    D:\captures\classroom-01\scene.spz

# 2. 运行导入脚本（只复制，不训练）
powershell -ExecutionPolicy Bypass -File .\scripts\3dgs\reconstruct.ps1 `
  -CaptureDir "D:\captures\classroom-01" `
  -SceneId "classroom-01"

# 3. 回到平台的“实景重建”页登记场景包
#    目标目录：public/scenes/classroom-01/
```

## 文件约定

```text
public/scenes/<id>/
  scene.spz       必需，3DGS 场景（或 .sog）
  proxy.glb       可选，交互代理（门/桌/卡片/老师位）
  actor.webm      可选，真人视频角色（带 alpha）
```

## 质量检查

- 与真实教室照片并排对比，检查 floaters、破洞、拉伸。
- 相机锚点限制在重建质量好的区域；不要走到没拍到的角落。
- 单房间 20–150MB 属于正常；优先 SPZ/SOG 压缩。
- 3DGS 没有碰撞和动态光照；交互用不可见 proxy mesh，光照保持稳定。
