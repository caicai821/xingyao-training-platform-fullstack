-- 脚本版本号唯一：并发保存/重新生成不再产生重复版本号（配合服务端 P2002 重试）
DROP INDEX IF EXISTS "script_versions_scriptId_version_idx";
CREATE UNIQUE INDEX "script_versions_scriptId_version_key" ON "script_versions"("scriptId", "version");