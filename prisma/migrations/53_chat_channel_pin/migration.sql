-- 私聊会话置顶：NULL = 未置顶，非空 = 置顶时间（单列事实源，仅私聊成员可置顶，大区恒置顶）。
ALTER TABLE "chat_members" ADD COLUMN "pinned_at" DATETIME;
