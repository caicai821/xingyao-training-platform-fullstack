-- 场景资产增加训练编排字段
ALTER TABLE "scene_assets"
  ADD COLUMN "representation" TEXT NOT NULL DEFAULT 'panorama',
  ADD COLUMN "planJson" JSONB;
