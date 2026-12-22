-- 多模态联合样本：一个观察样本可携带 2–3 个媒体资产
ALTER TABLE "observation_samples"
  ADD COLUMN "assets" JSONB;
