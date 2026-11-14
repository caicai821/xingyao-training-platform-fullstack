-- 自动融合画像不依赖人工评估记录，允许 assessmentId 为空。
-- 使用幂等写法：当前开发库曾手动补齐过这些字段，迁移历史仍只有 baseline。
ALTER TABLE "ability_profiles" ALTER COLUMN "assessmentId" DROP NOT NULL;

-- 证据幂等：把 features.jobId 提升为独立列，并回填历史数据。
ALTER TABLE "ability_evidences" ADD COLUMN IF NOT EXISTS "jobId" TEXT;

UPDATE "ability_evidences"
SET "jobId" = "features"->>'jobId'
WHERE "jobId" IS NULL
  AND "features" IS NOT NULL
  AND "features" ? 'jobId';

CREATE UNIQUE INDEX IF NOT EXISTS "ability_evidences_learnerId_source_dimensionKey_jobId_key"
ON "ability_evidences"("learnerId", source, "dimensionKey", "jobId");