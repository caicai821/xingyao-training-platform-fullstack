ALTER TYPE "SceneTaskStatus" ADD VALUE 'CANCELLED';
ALTER TABLE "scene_tasks" ADD COLUMN "lastProgressAt" TIMESTAMP(3);
