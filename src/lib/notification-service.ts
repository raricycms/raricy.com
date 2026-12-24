// ─────────────────────────────────────────────────────────────────────────────
// notification-service.ts — 通知业务逻辑
//
// 风格与其它 service 一致：纯函数 + 显式参数。
//   • 列表：recipientId = 当前用户，timestamp 倒序，20/页，带 actor.username 与
//     判定后的 frameUrl（头像框的到期判定只在 frame-service.frameUrlFor 一处做）。
//   • 未读数 / 标记单条已读 / 全部已读 / 批量已读 / 批量删除。
//   • sendNotification 尊重接收者的 notify_* 偏好（除非 force）——
//     旧版虽然收了 force 参数却从头到尾没查过偏好，偏好开关形同摆设；判定只散落在
//     少数调用点。这里真的实现了检查，属**有意的行为改进**
//     （真实库 465 个用户无一关过开关，影响面为零）。
//     映射靠 ACTION_PREF_MAP 精确查表，不做子串嗅探；自由文本调用方显式传 prefKey。
// ─────────────────────────────────────────────────────────────────────────────

import { prisma } from './db';
import { nowForDb } from './db-time';
import { frameUrlFor } from './frame-service';
import { hasSubscriber, publishToUser } from './topbar-bus';
import { CHAT_NOTIFY_OBJECT_TYPE } from './chat-shared';
import { parsePage, parsePerPage } from './pagination';

const DEFAULT_PER_PAGE = 20;

export type NotifyPrefKey = 'notifyLike' | 'notifyEdit' | 'notifyDelete' | 'notifyAdmin';

/**
 * action 字符串 → 通知偏好字段的**精确映射表**。
 *
 * 【为什么是精确表而不是子串嗅探】旧实现按「like → edit → delete → admin」的顺序
 * 找第一个命中的子串，而 /api/admin/notify-user 与 broadcast 的 action 是管理员
 * **自由输入**的：只要正文里带了「删除」二字，`prefForAction('管理员删除通知')`
 * 就会归到 notifyDelete —— 用户开着「管理员通知」，这条管理员通知却被 delete
 * 偏好吞掉。自由文本 × 子串优先级 = 串扰，只能靠精确表根治。
 *
 * 偏好字段的语义以 schema 为准（User.notifyLike / notifyEdit / notifyDelete /
 * notifyAdmin），四个开关都很窄：
 *   notify_like「文章被点赞通知」/ notify_edit「文章被编辑通知」
 *   notify_delete「文章被删除通知」/ notify_admin「管理员通知」
 * key 取自真实库中实际存在的 action，外加代码里在用但库中暂无的两个（文章编辑、图片删除）。
 */
const ACTION_PREF_MAP: Readonly<Record<string, NotifyPrefKey>> = {
  // ── notify_like ──
  文章点赞: 'notifyLike',
  // ── notify_edit ──
  文章编辑: 'notifyEdit',
  // ── notify_delete ──
  文章删除: 'notifyDelete',
  // 图片删除严格说不是「文章」被删，但四个开关里没有更贴的；站长违规删图的调用点
  // （api/images/admin/[id]）本就传 force:true，落在哪个键上实际不影响送达。
  图片删除: 'notifyDelete',
  // 音频删除同上（api/audio/admin/[id]）。
  // ⚠️ 这一行是**刻意登记**的，不是照抄：本文件的纪律是「精确表，不做子串嗅探」，
  // 而漏登记的后果是 prefForAction 返回 null ＝ 「不受偏好拦截、照常发送」——
  // 一条本该受开关管的新通知会静默地绕过用户的设置。删音频那条本就 force:true，
  // 所以实际送达不受影响，但靠遗漏拿到这个结果就错了。
  音频删除: 'notifyDelete',
  // ── notify_admin ──「管理员通知」，含管理动作与站务播报
  禁言通知: 'notifyAdmin',
  解除禁言: 'notifyAdmin',
  系统公告: 'notifyAdmin',
  功能更新: 'notifyAdmin',
  申诉提交: 'notifyAdmin',
  // 下面两条是本次补映射的重点：原先不含任何关键字 → 旧实现返回 null → 关了
  // notifyAdmin 也照发。两者都是「管理类通知」（前者发给管理员，后者是管理决定的回执）。
  申诉结果: 'notifyAdmin',
  栏目发文提醒: 'notifyAdmin',
};

/**
 * 将 action 映射到用户通知偏好字段。**未在表中的 action 返回 null**。
 *
 * 返回 null = 不受偏好拦截、照常发送，这是**有意为之**而非兜底遗漏：
 *   • 评论回复 / 文章评论 —— 从来没有 notify_comment 开关，评论通知一律发；
 *   • 评论 @ 提及（comment-service.createComment）—— 显式传 prefKey: null，同上；
 *   • 讨论 @ 提及（chat-service.notifyChannelMentions）—— 同样无对应开关，调用方
 *     显式传 prefKey: null 声明「不受管辖」，不落到这里查表；
 *   • 文章投喂 —— 同样无对应开关；
 *   • 管理员自由输入的 action（如「维护通知」「活动通知」）—— 猜不准就不猜，
 *     宁可发出去，也不要被错误归类的偏好静默吞掉。需要受管的调用方应显式传 prefKey。
 *
 * 用 Object.hasOwn 而非直接下标：action 是自由文本，`ACTION_PREF_MAP['constructor']`
 * 会顺着原型链摸到 Object.prototype.constructor（一个函数，truthy），
 * 让 prefForAction 返回个非法值。只认自有属性。
 */
export function prefForAction(action: string): NotifyPrefKey | null {
  return Object.hasOwn(ACTION_PREF_MAP, action) ? ACTION_PREF_MAP[action] : null;
}

export interface SendNotificationInput {
  recipientId: string;
  action: string;
  actorId?: string | null;
  objectType?: string | null;
  objectId?: string | null;
  detail?: string | null;
  force?: boolean;
  /**
   * 显式指定本条通知受哪个偏好开关管辖，**优先于 ACTION_PREF_MAP 的查表结果**。
   * 用于 action 是自由文本、查表必然猜不准的调用点（如管理员定向通知一律 notifyAdmin）。
   * 传 null = 显式声明「不受任何偏好拦截」。不传 = 按 action 查表。
   */
  prefKey?: NotifyPrefKey | null;
}

/** 发送通知。接收者不存在返回 null；被偏好拦截（非 force）返回 null；否则返回创建的记录。 */
export async function sendNotification(input: SendNotificationInput) {
  const {
    recipientId,
    action,
    actorId = null,
    objectType = null,
    objectId = null,
    detail = null,
    force = false,
  } = input;

  const recipient = await prisma.user.findUnique({
    where: { id: recipientId },
    select: {
      notifyLike: true,
      notifyEdit: true,
      notifyDelete: true,
      notifyAdmin: true,
    },
  });
  if (!recipient) return null;

  if (!force) {
    // 调用方显式传了 prefKey（含 null）就以它为准，不再靠 action 猜。
    const prefKey = input.prefKey !== undefined ? input.prefKey : prefForAction(action);
    // 偏好字段可空，缺省视为开启（只有显式 false 才拦）
    if (prefKey && recipient[prefKey] === false) return null;
  }

  const created = await prisma.notification.create({
    data: {
      id: crypto.randomUUID(),
      timestamp: nowForDb(),
      action,
      recipientId,
      actorId,
      objectType,
      objectId,
      detail,
      read: false,
    },
  });

  // 未读数 +1 → 推给在线的本人（顶栏铃铛）。不 await：见 pushUnreadCount 的说明。
  void pushUnreadCount(recipientId);
  return created;
}

export interface ListParams {
  page?: number;
  perPage?: number;
  unreadOnly?: boolean;
}

/** 当前用户的通知列表，倒序分页，携带 actor 用户名。 */
export async function listNotifications(userId: string, params: ListParams = {}) {
  const page = parsePage(params.page);
  const perPage = parsePerPage(params.perPage, DEFAULT_PER_PAGE, 100);

  const where = {
    recipientId: userId,
    ...(params.unreadOnly ? { read: false } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      orderBy: { timestamp: 'desc' },
      skip: (page - 1) * perPage,
      take: perPage,
      select: {
        id: true,
        timestamp: true,
        action: true,
        recipientId: true,
        actorId: true,
        objectType: true,
        objectId: true,
        detail: true,
        read: true,
        // 装备两列只为算头像框 —— 出门前换成判定后的 frameUrl（到期判定只许在
        // frame-service.frameUrlFor 一处做，原始列不下发）。
        actor: {
          select: {
            id: true,
            username: true,
            equippedFrameKey: true,
            equippedFrameExpiresAt: true,
          },
        },
      },
    }),
  ]);

  const notifications = rows.map((n) => ({
    id: n.id,
    timestamp: n.timestamp ? n.timestamp.toISOString() : null,
    action: n.action,
    recipientId: n.recipientId,
    actor: n.actor
      ? { id: n.actor.id, username: n.actor.username, frameUrl: frameUrlFor(n.actor) }
      : { id: null, username: 'system', frameUrl: null },
    object: { type: n.objectType, id: n.objectId },
    detail: n.detail,
    read: n.read,
  }));

  const pages = Math.max(1, Math.ceil(total / perPage));
  return { notifications, total, page, perPage, pages, hasPrev: page > 1, hasNext: page < pages };
}

export type NotificationDTO = Awaited<ReturnType<typeof listNotifications>>['notifications'][number];

/** 未读通知数量。 */
export async function getUnreadCount(userId: string) {
  return prisma.notification.count({ where: { recipientId: userId, read: false } });
}

/** 全部通知数量（用于「未读」筛选视图下仍精确展示「全部」计数）。 */
export async function getTotalNotificationCount(userId: string) {
  return prisma.notification.count({ where: { recipientId: userId } });
}

/**
 * 把该用户的**最新未读数**推给顶栏（SSE）。所有会让未读数变化的写路径末尾都调它。
 *
 * 三条纪律，缺一条都会出事：
 *
 * 1. **`hasSubscriber` 必须在任何 await 之前**：没人连着就不该去查库（绝大多数的通知
 *    是发给离线用户的）。顺带让单测零成本 —— 没有订阅者时不产生浮动 Promise，
 *    也就不会在 resetDb() 之后落地。
 * 2. **算值放在 try 里面**：调用点写的是 `void pushUnreadCount(id)`，如果改成
 *    `void publishToUser(id, { count: await getUnreadCount(id) })`，`await` 会先于
 *    publishToUser 求值 —— 异常照样逃逸到调用方去。而 sendNotification 没有 try/catch，
 *    它的调用方各自包着（如 blog-service.toggleLike 在 catch 里回滚 notificationSent），
 *    于是「通知发失败」的假象会让下一次点赞**重发一条通知**。
 * 3. **不 await、不抛**：推送失败不该影响主流程（通知已经写进去了），有兜底轮询收敛。
 *    失败也不打日志 —— 有轮询兜着，日志只会变成噪声。
 */
export async function pushUnreadCount(userId: string): Promise<void> {
  if (!hasSubscriber(userId)) return;
  try {
    publishToUser(userId, { count: await getUnreadCount(userId) });
  } catch {
    /* 推送失败无声：下一次事件或兜底轮询会纠正 */
  }
}

/**
 * 标记单条为已读（限本人）。返回是否命中。
 *
 * 写路径与顶栏推送相邻不是巧合 —— 每一处**改变未读数**的写都必须推一次，
 * 否则「手机上点开看了，电脑上铃铛永远亮着」（比 20s 轮询还差）。
 */
export async function markRead(notificationId: string, userId: string) {
  const res = await prisma.notification.updateMany({
    where: { id: notificationId, recipientId: userId },
    data: { read: true },
  });
  if (res.count > 0) void pushUnreadCount(userId);
  return res.count > 0;
}

/**
 * 把某个讨论会话的未读通知标记为已读（限本人），返回命中条数。
 *
 * 【什么时候调】「读到这个会话了」＝ 该会话里 @ 我的都看见了 —— 唯一调用点是
 * chat-service.markChannelRead（进频道 / 停在频道里看新消息都会推读游标）。
 * 这就是「进了大区，铃铛里那条 @ 自己消掉」的实现；在此之前读游标只推未读，
 * 通知得手动去 /notifications 点已读。
 *
 * 【为什么认 objectType 而不只认 objectId】objectId 是裸字符串，别的通知将来
 * 撞上同一个值不该被误清。只动讨论 @ 提及这一种（口径见 chat-shared 的常量）。
 *
 * 与 markRead / markAllRead 同样的纪律：命中就推一次未读数，否则「手机上进大区看过，
 * 电脑上铃铛还亮着」要等 20s 兜底轮询才纠正。
 */
export async function markChannelNotificationsRead(userId: string, channelId: string) {
  const res = await prisma.notification.updateMany({
    where: {
      recipientId: userId,
      read: false,
      objectType: CHAT_NOTIFY_OBJECT_TYPE,
      objectId: channelId,
    },
    data: { read: true },
  });
  if (res.count > 0) void pushUnreadCount(userId);
  return res.count;
}

/** 标记全部未读为已读，返回标记数量。 */
export async function markAllRead(userId: string) {
  const res = await prisma.notification.updateMany({
    where: { recipientId: userId, read: false },
    data: { read: true },
  });
  if (res.count > 0) void pushUnreadCount(userId);
  return res.count;
}

/**
 * 批量标记为已读（限本人），返回命中条数。
 * 过滤条件只有 id IN (...) + recipient_id，
 * **不带 read=False**，所以已读的条目也会被计入 count（命中即算，非「本次真正翻转的条数」）。
 * recipientId 是越权防线：别人的通知 id 混进来只会匹配不到，不会被改。
 */
export async function batchMarkRead(notificationIds: string[], userId: string) {
  if (!notificationIds.length) return 0;
  const res = await prisma.notification.updateMany({
    where: { id: { in: notificationIds }, recipientId: userId },
    data: { read: true },
  });
  if (res.count > 0) void pushUnreadCount(userId);
  return res.count;
}

/**
 * 批量删除（限本人），返回删除条数。**硬删除** —— Notification 表没有软删字段，
 * 这里是真删行，与站内其它「删除」不同，改动前先看清楚。
 * 同上：recipientId 过滤挡住越权删除别人通知。
 */
export async function batchDelete(notificationIds: string[], userId: string) {
  if (!notificationIds.length) return 0;
  const res = await prisma.notification.deleteMany({
    where: { id: { in: notificationIds }, recipientId: userId },
  });
  // 删掉的可能是未读的 → 未读数会下降。单条删除的路由也走这里，别各写一份。
  if (res.count > 0) void pushUnreadCount(userId);
  return res.count;
}
