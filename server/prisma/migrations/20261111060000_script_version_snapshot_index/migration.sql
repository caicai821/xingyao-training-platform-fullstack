-- 历史快照的 version 是「保存时的脚本版本」：首次生成与编辑前归档
-- 合法地共享同一版本号，[scriptId,version] 不应唯一。
-- 并发编辑/重新生成的版本号竞态改由服务层事务内行锁（FOR UPDATE）串行化。
DROP INDEX IF EXISTS "script_versions_scriptId_version_key";
CREATE INDEX IF NOT EXISTS "script_versions_scriptId_version_idx" ON "script_versions"("scriptId", "version");