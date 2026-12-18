BEGIN IMMEDIATE;

ALTER TABLE blogs DROP COLUMN renderer_override;
ALTER TABLE clipboards DROP COLUMN renderer_override;
DROP TABLE IF EXISTS reactive_source_migrations;

-- 删列不可重放，随事务记账。迁移工具在提交后补全校验值。
INSERT INTO _raricy_migrations (name, applied_at, checksum)
  VALUES ('50_retire_rmd_metadata', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'pending');

COMMIT;
