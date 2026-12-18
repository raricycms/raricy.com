-- 48_daily_quote_retired_resubmit —— 已下架（retired）的每日一言不再永久封锁同正文投稿。
--
-- 38 号迁移把 'retired' 放进了条件唯一索引 uq_daily_quotes_active_content，导致某条稿件
-- 通过后又被手动下架（例如出处/署名/分类等附加信息需要重投修正）时，无法再投相同正文。
-- 重建条件唯一索引，只对 'pending' 与 'approved' 去重；历史已下架行及其选登/共鸣/收藏保留。
DROP INDEX IF EXISTS "uq_daily_quotes_active_content";
CREATE UNIQUE INDEX IF NOT EXISTS "uq_daily_quotes_active_content"
ON "daily_quotes"("content_key") WHERE "status" IN ('pending', 'approved');
