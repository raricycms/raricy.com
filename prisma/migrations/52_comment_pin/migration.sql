-- 作者多条置顶评论：NULL = 未置顶，非空 = 置顶时间（单列事实源，仅允许置顶未删除根评论）。
ALTER TABLE "blog_comments" ADD COLUMN "pinned_at" DATETIME;
