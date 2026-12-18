-- 已停用的历史应用均由后台停用，保持仅站长可恢复。
ALTER TABLE "oauth_applications" ADD COLUMN "paused_by_creator" BOOLEAN NOT NULL DEFAULT false;
