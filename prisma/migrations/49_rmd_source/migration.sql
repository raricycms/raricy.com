-- migrate.mjs 在同一事务中先升级正文，再执行本文件并记账。
-- 拒绝直接对存量旧数据执行删列 SQL。
DROP TABLE temp.rmd_sources_checked;

DROP TRIGGER IF EXISTS "public_blog_search_content_update";

CREATE TRIGGER "public_blog_search_content_update" AFTER UPDATE OF content ON blog_contents
WHEN OLD.content IS NOT NEW.content BEGIN
  DELETE FROM public_blog_search WHERE rowid = (SELECT rowid FROM blogs WHERE id = NEW.blog_id);
  DELETE FROM public_blog_search_state WHERE blog_id = NEW.blog_id;
END;

ALTER TABLE blog_contents DROP COLUMN syntax_version;
ALTER TABLE clip_text DROP COLUMN syntax_version;
