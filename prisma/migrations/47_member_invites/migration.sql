-- 后台签发及存量邀请码保持无签发人、无有效期。撤回成员码时保留原记录以便计算周配额。
ALTER TABLE "invite_codes" ADD COLUMN "issued_by" TEXT
  REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invite_codes" ADD COLUMN "expires_at" DATETIME;
ALTER TABLE "invite_codes" ADD COLUMN "revoked_at" DATETIME;

CREATE INDEX IF NOT EXISTS "ix_invite_codes_issuer_created" ON "invite_codes"("issued_by", "created_at");
