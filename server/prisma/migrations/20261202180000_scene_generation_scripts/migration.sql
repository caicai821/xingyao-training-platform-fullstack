CREATE TYPE "ScriptSource" AS ENUM ('LEGACY', 'GOAL', 'PROFILE');

ALTER TABLE "training_goals" ADD COLUMN "generationBrief" TEXT;

ALTER TABLE "training_scripts"
    ALTER COLUMN "goalId" DROP NOT NULL,
    ADD COLUMN "source" "ScriptSource" NOT NULL DEFAULT 'LEGACY',
    ADD COLUMN "scenePrompt" TEXT,
    ADD COLUMN "profileWindowStart" TIMESTAMP(3),
    ADD COLUMN "profileWindowEnd" TIMESTAMP(3);

ALTER TABLE "scene_tasks" ADD COLUMN "verbatimPrompt" BOOLEAN NOT NULL DEFAULT false;
