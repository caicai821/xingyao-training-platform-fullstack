CREATE TYPE "SceneLibraryStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'WITHDRAWN');

ALTER TABLE "scene_assets"
  ADD COLUMN "libraryStatus" "SceneLibraryStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "libraryVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "libraryDraft" JSONB,
  ADD COLUMN "libraryMetadata" JSONB,
  ADD COLUMN "libraryResourceKey" TEXT,
  ADD COLUMN "libraryPublishedAt" TIMESTAMP(3);

CREATE INDEX "scene_assets_libraryStatus_archivedAt_idx" ON "scene_assets"("libraryStatus", "archivedAt");

CREATE TABLE "scene_asset_selections" (
  "id" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "assetVersion" INTEGER NOT NULL,
  "sceneTaskId" TEXT,
  "actorId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "scene_asset_selections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "scene_asset_selections_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "scene_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "scene_asset_selections_sceneTaskId_fkey" FOREIGN KEY ("sceneTaskId") REFERENCES "scene_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "scene_asset_selections_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "scene_asset_selections_actorId_requestId_key" ON "scene_asset_selections"("actorId", "requestId");
CREATE INDEX "scene_asset_selections_sceneTaskId_actorId_createdAt_idx" ON "scene_asset_selections"("sceneTaskId", "actorId", "createdAt");
