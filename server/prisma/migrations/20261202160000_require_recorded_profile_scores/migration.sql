ALTER TABLE "ability_assessments" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;

-- 两套旧种子脚本使用固定说明。保留旧记录，并标记明确可识别的示例评分。
UPDATE "ability_assessments" AS assessment
SET "isDemo" = true
WHERE assessment."generalNotes" = '评估说明示例：演示数据，已脱敏。'
   OR (
     assessment."generalNotes" = '结合近两周课堂、家庭与个训观察汇总，建议按月更新。'
     AND EXISTS (
       SELECT 1
       FROM "assessment_fusions" AS fusion
       WHERE fusion."assessmentId" = assessment."id"
         AND fusion."trigger" = 'INITIAL'
         AND fusion."evidenceCount" = 0
         AND jsonb_typeof(fusion."dimensionScores") = 'array'
     )
   );

UPDATE "ability_profiles" AS profile
SET "isDemo" = true, "generatedBy" = 'seed'
FROM "ability_assessments" AS assessment
WHERE profile."assessmentId" = assessment."id"
  AND assessment."isDemo" = true
  AND profile."generatedBy" IN ('fusion', 'mock');

ALTER TABLE "assessment_fusions"
  ALTER COLUMN "overallScore" DROP NOT NULL,
  ALTER COLUMN "legacyOverallScore" DROP NOT NULL;
