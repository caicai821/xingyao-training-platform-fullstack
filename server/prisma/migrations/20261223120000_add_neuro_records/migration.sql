CREATE TABLE "neuro_finding_definitions" (
  "key" TEXT NOT NULL,
  "modality" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "valueType" TEXT NOT NULL,
  "groupLabel" TEXT NOT NULL DEFAULT '',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neuro_finding_definitions_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "neuro_finding_definitions_modality_sortOrder_idx" ON "neuro_finding_definitions"("modality", "sortOrder");

CREATE TABLE "neuro_records" (
  "id" TEXT NOT NULL,
  "learnerId" TEXT NOT NULL,
  "modality" TEXT NOT NULL,
  "templateKey" TEXT NOT NULL,
  "templateVersion" INTEGER NOT NULL DEFAULT 1,
  "title" TEXT NOT NULL,
  "institutionName" TEXT NOT NULL DEFAULT '',
  "reportDate" TIMESTAMP(3) NOT NULL,
  "summary" TEXT NOT NULL DEFAULT '',
  "content" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "revision" INTEGER NOT NULL DEFAULT 0,
  "sourceFileId" TEXT,
  "createdById" TEXT,
  "activatedAt" TIMESTAMP(3),
  "voidedAt" TIMESTAMP(3),
  "voidReason" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "neuro_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "neuro_records_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "learners"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "neuro_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "neuro_records_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "upload_files"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "neuro_records_learnerId_modality_reportDate_idx" ON "neuro_records"("learnerId", "modality", "reportDate");
CREATE INDEX "neuro_records_learnerId_status_idx" ON "neuro_records"("learnerId", "status");
CREATE INDEX "neuro_records_status_idx" ON "neuro_records"("status");

CREATE TABLE "neuro_findings" (
  "id" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "learnerId" TEXT NOT NULL,
  "modality" TEXT NOT NULL,
  "findingKey" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "valueType" TEXT NOT NULL,
  "grade" TEXT,
  "numericValue" DOUBLE PRECISION,
  "textValue" TEXT,
  "unit" TEXT NOT NULL DEFAULT '',
  "rawText" TEXT NOT NULL DEFAULT '',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neuro_findings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "neuro_findings_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "neuro_records"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "neuro_findings_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "learners"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "neuro_findings_recordId_sortOrder_idx" ON "neuro_findings"("recordId", "sortOrder");
CREATE INDEX "neuro_findings_learnerId_findingKey_idx" ON "neuro_findings"("learnerId", "findingKey");

CREATE TABLE "neuro_record_revisions" (
  "id" TEXT NOT NULL,
  "recordId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "action" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "neuro_record_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "neuro_record_revisions_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "neuro_records"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "neuro_record_revisions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "neuro_record_revisions_recordId_revision_key" ON "neuro_record_revisions"("recordId", "revision");
CREATE INDEX "neuro_record_revisions_recordId_createdAt_idx" ON "neuro_record_revisions"("recordId", "createdAt");

INSERT INTO "neuro_finding_definitions" ("key", "modality", "label", "valueType", "groupLabel", "sortOrder") VALUES
  ('fnirs.binding.actionPerception', 'fnirs', '动作-知觉绑定（MNS）', 'grade', 'ASD 绑定维度', 10),
  ('fnirs.binding.social', 'fnirs', '社会绑定', 'grade', 'ASD 绑定维度', 20),
  ('fnirs.binding.visualFeature', 'fnirs', '视觉特征绑定', 'grade', 'ASD 绑定维度', 30),
  ('fnirs.binding.audiovisual', 'fnirs', '视听跨模态绑定', 'grade', 'ASD 绑定维度', 40),
  ('fnirs.binding.globalNetwork', 'fnirs', '全局网络整合', 'grade', 'ASD 绑定维度', 50),
  ('fnirs.paradigm.nBack', 'fnirs', 'n-back 工作记忆', 'grade', 'ADHD 评估范式', 110),
  ('fnirs.paradigm.stroop', 'fnirs', 'Stroop 冲突', 'grade', 'ADHD 评估范式', 120),
  ('fnirs.paradigm.restingNetwork', 'fnirs', '静息态网络整合', 'grade', 'ADHD 评估范式', 130),
  ('fnirs.paradigm.delayedReward', 'fnirs', '延迟奖赏冲动', 'grade', 'ADHD 评估范式', 140),
  ('fnirs.paradigm.visualSearch', 'fnirs', '视觉搜索空间注意', 'grade', 'ADHD 评估范式', 150),
  ('fnirs.paradigm.cpt', 'fnirs', 'CPT 持续注意', 'grade', 'ADHD 评估范式', 160),
  ('fnirs.paradigm.goNoGo', 'fnirs', 'Go/NoGo 反应抑制', 'grade', 'ADHD 评估范式', 170)
ON CONFLICT ("key") DO NOTHING;
