ALTER TABLE "scene_tasks" ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE INDEX "scene_tasks_archivedAt_idx" ON "scene_tasks"("archivedAt");
