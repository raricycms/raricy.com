// ─────────────────────────────────────────────────────────────────────────────
// invite-code.ts — 邀请码生成
//
// 码的形状（不可改：库里的存量码、注册侧的 length===12 校验都按它）：
//   raw = 64 位随机数 → base62 编码 → 右填 '0' 到 12 位、再截断为 12
//   · base62 字符集是 0-9A-Za-z 的默认表（数字 + 大写 + 小写）。
//   · 因此产物恒为 12 字符。
// 随机数用 crypto.getRandomValues 取 64 位（比旧版的 random 更均匀）；
// created_at 用 nowForDb() 写入（UTC+8 墙上时间，见 db-time.ts）。
// ─────────────────────────────────────────────────────────────────────────────

import { prisma } from './db';
import { nowForDb } from './db-time';
import { parsePage, parsePerPage } from './pagination';
import type { InviteCode, Prisma } from '@prisma/client';

const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'; // base62 默认表

function base62Encode(n: bigint): string {
  if (n === 0n) return '0';
  const base = 62n;
  let out = '';
  while (n > 0n) {
    out = CHARSET[Number(n % base)] + out;
    n = n / base;
  }
  return out;
}

export const INVITE_CODE_LENGTH = 12;

export async function createInviteCode(
  db: Prisma.TransactionClient,
  data: Pick<InviteCode, 'createdAt'> & Partial<Pick<InviteCode, 'issuedBy' | 'expiresAt'>>,
) {
  const buf = new Uint8Array(8); // 64 位
  crypto.getRandomValues(buf);
  let raw = 0n;
  for (const b of buf) raw = (raw << 8n) | BigInt(b);

  const code = base62Encode(raw).padEnd(INVITE_CODE_LENGTH, '0').slice(0, INVITE_CODE_LENGTH);

  return db.inviteCode.create({ data: { ...data, code, isUsed: false } });
}

/** 运维签发无有效期的邀请码。 */
export async function generateInviteCode(): Promise<string> {
  const { code } = await createInviteCode(prisma, { createdAt: nowForDb() });
  return code;
}

/** 核销与成员码撤回使用同一条件，写入时再检查有效期。 */
export function activeInviteAt(now: Date): Prisma.InviteCodeWhereInput {
  return { isUsed: false, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
}

export const INVITE_STATUS_LABELS = {
  active: '未使用',
  used: '已使用',
  expired: '已过期',
  revoked: '已撤回',
} as const;

export function inviteStatus(
  row: Pick<InviteCode, 'isUsed' | 'expiresAt' | 'revokedAt'>, now: Date,
): keyof typeof INVITE_STATUS_LABELS {
  if (row.isUsed) return 'used';
  if (row.revokedAt) return 'revoked';
  if (row.expiresAt && row.expiresAt <= now) return 'expired';
  return 'active';
}

// ── 运维列表与撤销 ───────────────────────────────────────────────────────────

export interface InviteCodeListParams {
  page?: number;
  perPage?: number;
  filter?: 'all' | 'unused' | 'used';
}

export async function listInviteCodes(params: InviteCodeListParams = {}) {
  const page = parsePage(params.page);
  const perPage = parsePerPage(params.perPage, 20, 100);

  const now = nowForDb();
  const where =
    params.filter === 'unused'
      ? activeInviteAt(now)
      : params.filter === 'used'
        ? { isUsed: true }
        : {};

  const [total, rows] = await Promise.all([
    prisma.inviteCode.count({ where }),
    prisma.inviteCode.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * perPage,
      take: perPage,
      select: {
        id: true,
        code: true,
        isUsed: true,
        createdAt: true,
        issuedBy: true,
        expiresAt: true,
        revokedAt: true,
        usedBy: true,
        usedByUser: { select: { username: true } },
      },
    }),
  ]);

  const pages = Math.max(1, Math.ceil(total / perPage));
  return {
    codes: rows.map((r) => ({ ...r, status: inviteStatus(r, now), usedByName: r.usedByUser?.username ?? null })),
    total,
    page,
    perPage,
    pages,
    hasPrev: page > 1,
    hasNext: page < pages,
  };
}

/** findInviteCode 的返回行（撤销与运维 CLI 的确认屏共用同一份投影）。 */
const INVITE_CODE_SELECT = {
  id: true,
  code: true,
  isUsed: true,
  createdAt: true,
  issuedBy: true,
  expiresAt: true,
  revokedAt: true,
  usedBy: true,
  usedByUser: { select: { username: true } },
} as const;

/**
 * 按「数字 id」或「12 位码」取一行。
 *
 * 【为什么撤销与确认屏必须共用它】两处各写一份的话会立刻漂移，而且症状很别扭：
 * 确认屏说「找不到邀请码」、服务层却能把它删掉（或反过来）。
 *
 * 【为什么不能像别处那样用列表接口去翻】`listInviteCodes` 按 createdAt 倒序分页、
 * perPage 封顶 100 —— 拿它当查找用，第 100 行之后的码会被误报成「不存在」，
 * 而这里是一次 findUnique，全表都能命中。
 *
 * id 与码的优先级：`String(asId) === key` 形状的先当 id 查（`007` 不当 7），
 * 查不到再当码查 —— 纯数字的码虽然罕见（12 位全数字 ≈ 千万分之一），
 * 不值得为它留一个「查不到」的坑。
 */
export async function findInviteCode(idOrCode: string) {
  const key = idOrCode.trim();
  const asId = Number.parseInt(key, 10);
  if (Number.isInteger(asId) && String(asId) === key) {
    const byId = await prisma.inviteCode.findUnique({ where: { id: asId }, select: INVITE_CODE_SELECT });
    if (byId) return byId;
  }
  return prisma.inviteCode.findUnique({ where: { code: key }, select: INVITE_CODE_SELECT });
}

export type RevokeInviteCodeResult =
  | { ok: true; message: string }
  | { ok: false; code: number; message: string };

/** CLI 撤销保留原有的运维码删除语义；成员码需要留存用于计算配额。 */
export async function revokeInviteCode(
  idOrCode: string,
  actor: { id: string; username: string }
): Promise<RevokeInviteCodeResult> {
  const row = await findInviteCode(idOrCode);

  if (!row) return { ok: false, code: 404, message: '邀请码不存在' };
  if (row.isUsed) {
    return {
      ok: false,
      code: 400,
      message: '该邀请码已被使用，不能撤销（撤销会丢失「谁邀请了谁」的记录）',
    };
  }

  const now = nowForDb();
  const changed = row.issuedBy !== null
    ? await prisma.inviteCode.updateMany({
      where: { id: row.id, ...activeInviteAt(now) },
      data: { revokedAt: now },
    })
    : await prisma.inviteCode.deleteMany({
      where: { id: row.id, OR: [{ isUsed: false }, { isUsed: null }] },
    });
  if (changed.count === 0) return { ok: false, code: 400, message: '该邀请码已失效，无法撤销' };

  // 审计里只出现数字 id 与「撤销」这件事，**不出现码值**（见上方说明）
  const { logAdminAction } = await import('./admin-user-service');
  try {
    await logAdminAction({
      action: 'revoke_invite_code',
      adminId: actor.id,
      objectType: 'invite_code',
      objectId: String(row.id),
      reason: '撤销未使用的邀请码',
    });
  } catch {
    /* 审计写入失败不影响撤销结果 */
  }

  return { ok: true, message: '已撤销该邀请码' };
}
