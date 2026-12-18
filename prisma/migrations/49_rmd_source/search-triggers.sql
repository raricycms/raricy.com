DROP TRIGGER IF EXISTS "public_blog_search_content_update";

CREATE TRIGGER "public_blog_search_content_update" AFTER UPDATE OF content ON blog_contents
WHEN OLD.content IS NOT NEW.content BEGIN
  DELETE FROM public_blog_search WHERE rowid = (SELECT rowid FROM blogs WHERE id = NEW.blog_id);
  DELETE FROM public_blog_search_state WHERE blog_id = NEW.blog_id;
END;
