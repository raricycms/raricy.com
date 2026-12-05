// 成员邀请码的配额、归属及撤回。注册和补码的核销由 account-service 负责。
import type { Prisma } from '@prisma/client';
import { hasAdminRights, isCoreUser, isCurrentlyBanned, type SafeUser } from './auth';
import { prisma } from './db';
import { dayStart, nowForDb } from './db-time';
import { activeInviteAt, createInviteCode, inviteStatus, type RevokeInviteCodeResult } from './invite-code';
import { parsePage } from './pagination';

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const PAGE_SIZE = 20;
const WEEKLY_LIMITS = { core: 3, admin: 5, owner: 10 } as const;
const ACTOR_SELECT = {
  id: true, role: true, createdAt: true, sessionVersion: true, archivedAt: true, isBanned: true, banUntil: true,
} as const;
type InviteActor = Prisma.UserGetPayload<{ select: typeof ACTOR_SELECT }>;
type InviteSession = Pick<SafeUser, 'id' | 'sessionVersion'>;
type IssueBlock = 'membership' | 'banned' | 'unknownAge' | 'tooNew';

function eligibility(user: InviteActor, now: Date) {
  const unlockAt = user.createdAt && new Date(user.createdAt.getTime() + WEEK_MS);
  const limit = isCoreUser(user) ? WEEKLY_LIMITS[user.role as keyof typeof WEEKLY_LIMITS] : 0;
  const reason: IssueBlock | null = !limit ? 'membership'
    : isCurrentlyBanned(user) ? 'banned'
    : !unlockAt ? 'unknownAge'
    : unlockAt > now ? 'tooNew'
    : null;
  return { limit, reason, unlockAt };
}

function weekAt(now: Date) {
  const monday = dayStart(now.toISOString().slice(0, 10));
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return { monday, resetsAt: new Date(monday.getTime() + WEEK_MS) };
}

function issuedDuringWeek(issuedBy: string, { monday, resetsAt }: ReturnType<typeof weekAt>) {
  return { issuedBy, createdAt: { gte: monday, lt: resetsAt } };
}

async function currentActor(tx: Prisma.TransactionClient, session: InviteSession) {
  const actor = await tx.user.findUnique({ where: { id: session.id }, select: ACTOR_SELECT });
  return actor && actor.sessionVersion === session.sessionVersion ? actor : null;
}

type IssueResult = { ok: true } | { ok: false; code: number; message: string };

export async function issueMemberInvite(session: InviteSession): Promise<IssueResult> {
  // SQLite 的串行事务把角色校验、已签发数量和写入放在同一次提交。
  return prisma.$transaction(async (tx) => {
    const actor = await currentActor(tx, session);
    if (!actor) return { ok: false, code: 401, message: '请重新登录' };

    const now = nowForDb();
    const { limit, reason } = eligibility(actor, now);
    if (reason === 'membership') return { ok: false, code: 403, message: '请先认证成员资格' };
    if (reason === 'banned') return { ok: false, code: 403, message: '禁言期间无法生成邀请码' };
    if (reason) return { ok: false, code: 403, message: '账号注册满 7 天后可生成邀请码' };

    const used = await tx.inviteCode.count({ where: issuedDuringWeek(actor.id, weekAt(now)) });
    if (used >= limit) return { ok: false, code: 429, message: '本周邀请码额度已用完' };

    await createInviteCode(tx, {
      issuedBy: actor.id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + WEEK_MS),
    });
    return { ok: true };
  });
}

export async function listOwnInvites(user: SafeUser, rawPage: unknown) {
  const now = nowForDb();
  const week = weekAt(now);
  const policy = eligibility(user, now);
  const where = { issuedBy: user.id };
  const [total, used] = await Promise.all([
    prisma.inviteCode.count({ where }),
    prisma.inviteCode.count({ where: issuedDuringWeek(user.id, week) }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(parsePage(rawPage), pages);
  const rows = await prisma.inviteCode.findMany({
    where,
    orderBy: { id: 'desc' },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: { id: true, code: true, isUsed: true, createdAt: true, expiresAt: true, revokedAt: true },
  });

  return {
    ...policy,
    resetsAt: week.resetsAt,
    remaining: policy.reason ? 0 : Math.max(0, policy.limit - used),
    page,
    pages,
    rows: rows.map((row) => ({ ...row, status: inviteStatus(row, now) })),
  };
}

export async function listInvitesForModeration(rawPage: unknown, issuer: string) {
  const now = nowForDb();
  const where: Prisma.InviteCodeWhereInput = {
    issuedBy: { not: null },
    ...(issuer && { issuedByUser: { username: issuer, archivedAt: null } }),
  };
  const total = await prisma.inviteCode.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(parsePage(rawPage), pages);
  const person = { select: { username: true, archivedAt: true } } as const;
  const rows = await prisma.inviteCode.findMany({
    where,
    orderBy: { id: 'desc' },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true, isUsed: true, createdAt: true, expiresAt: true, revokedAt: true,
      issuedByUser: person, usedByUser: person,
    },
  });
  return {
    page, pages, total,
    rows: rows.map(({ issuedByUser, usedByUser, ...row }) => ({
      ...row,
      status: inviteStatus(row, now),
      issuer: issuedByUser && !issuedByUser.archivedAt ? issuedByUser.username : null,
      redeemer: usedByUser && !usedByUser.archivedAt ? usedByUser.username : null,
    })),
  };
}

export async function revokeMemberInvite(
  session: InviteSession, id: number, scope: 'own' | 'moderation',
): Promise<RevokeInviteCodeResult> {
  const { logAdminActionTx } = await import('./admin-user-service');
  return prisma.$transaction(async (tx) => {
    const actor = await currentActor(tx, session);
    if (!actor) return { ok: false, code: 401, message: '请重新登录' };
    if (scope === 'moderation' && !hasAdminRights(actor)) {
      return { ok: false, code: 403, message: '需要管理员权限' };
    }

    const where = { id, issuedBy: scope === 'own' ? actor.id : { not: null } };
    const now = nowForDb();
    const changed = await tx.inviteCode.updateMany({
      where: { ...where, ...activeInviteAt(now) },
      data: { revokedAt: now },
    });
    if (changed.count === 0) {
      const exists = await tx.inviteCode.findFirst({ where, select: { id: true } });
      return exists
        ? { ok: false, code: 409, message: '只能撤回未使用且有效的邀请码' }
        : { ok: false, code: 404, message: '邀请码不存在' };
    }

    if (scope === 'moderation') {
      await logAdminActionTx(tx, {
        action: 'revoke_invite_code', adminId: actor.id, objectType: 'invite_code',
        objectId: String(id), reason: '撤回成员邀请码', visibility: 'internal',
      });
    }
    return { ok: true, message: '已撤回邀请码' };
  });
}
