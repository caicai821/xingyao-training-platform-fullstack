-- 保留期清理：upload_files 增加 purgedAt 标记，先标记后删文件，失败可重跑
ALTER TABLE "upload_files" ADD COLUMN "purgedAt" TIMESTAMP(3);