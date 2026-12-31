-- CreateTable
CREATE TABLE "fnirs_subjects" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT,
    "alias" TEXT,

    CONSTRAINT "fnirs_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_grants" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "view" BOOLEAN NOT NULL,
    "collect" BOOLEAN NOT NULL,
    "export" BOOLEAN NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "approvedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fnirs_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_consents" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "evidenceRef" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "approvedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnirs_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_sessions" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "collectedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "age" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "protocol" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "deviceLock" TEXT,
    "rawDigest" TEXT,
    "acquisitionId" TEXT,
    "activeJob" TEXT,
    "error" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "exclusions" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "fnirs_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_captures" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "checks" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnirs_captures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_events" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnirs_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_analyses" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "report" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnirs_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_references" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "activeScope" TEXT,
    "state" TEXT NOT NULL,
    "manifest" JSONB NOT NULL,
    "metrics" JSONB NOT NULL,
    "authorId" TEXT NOT NULL,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fnirs_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fnirs_audit" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "objectId" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fnirs_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_subjects_learnerId_key" ON "fnirs_subjects"("learnerId");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_subjects_alias_key" ON "fnirs_subjects"("alias");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_grants_userId_subjectId_key" ON "fnirs_grants"("userId", "subjectId");

-- CreateIndex
CREATE INDEX "fnirs_consents_subjectId_createdAt_idx" ON "fnirs_consents"("subjectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_sessions_deviceLock_key" ON "fnirs_sessions"("deviceLock");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_sessions_rawDigest_key" ON "fnirs_sessions"("rawDigest");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_sessions_acquisitionId_key" ON "fnirs_sessions"("acquisitionId");

-- CreateIndex
CREATE INDEX "fnirs_sessions_subjectId_mode_collectedAt_idx" ON "fnirs_sessions"("subjectId", "mode", "collectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_sessions_operatorId_requestId_key" ON "fnirs_sessions"("operatorId", "requestId");

-- CreateIndex
CREATE INDEX "fnirs_captures_sessionId_createdAt_idx" ON "fnirs_captures"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_events_sessionId_sequence_key" ON "fnirs_events"("sessionId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_analyses_sessionId_version_key" ON "fnirs_analyses"("sessionId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_references_version_key" ON "fnirs_references"("version");

-- CreateIndex
CREATE UNIQUE INDEX "fnirs_references_activeScope_key" ON "fnirs_references"("activeScope");

-- CreateIndex
CREATE INDEX "fnirs_audit_objectId_createdAt_idx" ON "fnirs_audit"("objectId", "createdAt");

-- AddForeignKey
ALTER TABLE "fnirs_subjects" ADD CONSTRAINT "fnirs_subjects_learnerId_fkey" FOREIGN KEY ("learnerId") REFERENCES "learners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_grants" ADD CONSTRAINT "fnirs_grants_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "fnirs_subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_grants" ADD CONSTRAINT "fnirs_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_consents" ADD CONSTRAINT "fnirs_consents_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "fnirs_subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_sessions" ADD CONSTRAINT "fnirs_sessions_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "fnirs_subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_sessions" ADD CONSTRAINT "fnirs_sessions_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_captures" ADD CONSTRAINT "fnirs_captures_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "fnirs_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_events" ADD CONSTRAINT "fnirs_events_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "fnirs_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fnirs_analyses" ADD CONSTRAINT "fnirs_analyses_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "fnirs_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fnirs_subjects" ADD CONSTRAINT "fnirs_identity" CHECK (("learnerId" IS NULL) <> ("alias" IS NULL));
ALTER TABLE "fnirs_sessions" ADD CONSTRAINT "fnirs_age" CHECK ("age" BETWEEN 6 AND 11);
