import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerUser, verifyInviteAndUpgrade } from '@/lib/account-service';
import { nowForDb } from '@/lib/db-time';
import { generateInviteCode } from '@/lib/invite-code';
import { issueMemberInvite, listInvitesForModeration, revokeMemberInvite } from '@/lib/member-invite-service';
import { makeUser, prisma, resetDb, type Role } from '../helpers/db';

const WEEK_MS = 7 * 86_400_000;
// 2026-11-29 23:59:59 北京时间，离周一刷新还有一秒。
const SUNDAY = Date.parse('2026-11-29T15:59:59Z');

async function established(role: Role = 'core') {
  const user = await makeUser({ role });
  return prisma.user.update({
    where: { id: user.id }, data: { createdAt: new Date(nowForDb().getTime() - WEEK_MS) },
  });
}

async function issuedBy(issuedBy: string) {
  return prisma.inviteCode.findFirstOrThrow({ where: { issuedBy }, orderBy: { id: 'desc' } });
}

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe('成员邀请码', () => {
  it('发码需要完整七天、成员资格与有效会话，禁言期间暂停', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(SUNDAY);
    const member = await established();
    const ordinary = await established('user');
    clock.mockReturnValue(SUNDAY - 1);
    expect(await issueMemberInvite(member)).toMatchObject({ ok: false, code: 403 });
    clock.mockReturnValue(SUNDAY);
    expect(await issueMemberInvite(ordinary)).toMatchObject({ ok: false, code: 403 });
    expect(await issueMemberInvite(member)).toEqual({ ok: true });

    const banned = await prisma.user.update({ where: { id: member.id }, data: {
      isBanned: true, banUntil: new Date(nowForDb().getTime() + 3600_000), sessionVersion: 1,
    } });
    expect(await issueMemberInvite(member)).toMatchObject({ ok: false, code: 401 });
    expect(await issueMemberInvite(banned)).toMatchObject({ ok: false, code: 403 });
    expect(await prisma.inviteCode.count()).toBe(1);
  });

  it('并发发码受周额度约束，撤回不退额度，周一零点刷新', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(SUNDAY);
    const member = await established();
    const results = await Promise.all(Array.from({ length: 5 }, () => issueMemberInvite(member)));
    expect(results.filter((result) => result.ok)).toHaveLength(3);
    expect(results.filter((result) => !result.ok)).toEqual([
      expect.objectContaining({ code: 429 }), expect.objectContaining({ code: 429 }),
    ]);
    const row = await issuedBy(member.id);
    expect(row.expiresAt?.getTime()).toBe(nowForDb().getTime() + WEEK_MS);
    expect(await revokeMemberInvite(member, row.id, 'own')).toMatchObject({ ok: true });
    expect(await issueMemberInvite(member)).toMatchObject({ ok: false, code: 429 });

    clock.mockReturnValue(SUNDAY + 1000);
    expect(await issueMemberInvite(member)).toEqual({ ok: true });
    expect(await prisma.inviteCode.count({ where: { issuedBy: member.id } })).toBe(4);
  });

  it('当周升降角色按已生成量计算当前档位的剩余额度', async () => {
    const member = await established('admin');
    for (let i = 0; i < 5; i++) expect(await issueMemberInvite(member)).toEqual({ ok: true });
    expect(await issueMemberInvite(member)).toMatchObject({ ok: false, code: 429 });
    await prisma.user.update({ where: { id: member.id }, data: { role: 'owner' } });
    for (let i = 0; i < 5; i++) expect(await issueMemberInvite(member)).toEqual({ ok: true });
    expect(await issueMemberInvite(member)).toMatchObject({ ok: false, code: 429 });
    await prisma.user.update({ where: { id: member.id }, data: { role: 'core' } });
    expect(await issueMemberInvite(member)).toMatchObject({ ok: false, code: 429 });
  });

  it('本人或管理人员可撤回，管理投影和审计不包含码值', async () => {
    const member = await established();
    const peer = await established();
    const admin = await established('admin');
    await issueMemberInvite(member);
    const row = await issuedBy(member.id);
    expect(await revokeMemberInvite(peer, row.id, 'own')).toMatchObject({ ok: false, code: 404 });
    expect(await revokeMemberInvite(peer, row.id, 'moderation')).toMatchObject({ ok: false, code: 403 });
    expect(await revokeMemberInvite(admin, row.id, 'moderation')).toMatchObject({ ok: true });
    expect(await revokeMemberInvite(member, row.id, 'own')).toMatchObject({ ok: false, code: 409 });
    const { rows } = await listInvitesForModeration(1, member.username);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: row.id, status: 'revoked', issuer: member.username });
    expect(rows[0]).not.toHaveProperty('code');

    const log = await prisma.adminActionLog.findFirstOrThrow({ where: { action: 'revoke_invite_code' } });
    expect(log).toMatchObject({ objectId: String(row.id), visibility: 'internal' });
    expect(JSON.stringify(log)).not.toContain(row.code);
  });

  it('注册和补码拒绝撤回或到期的码，存量运维码仍可核销', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(SUNDAY);
    const member = await established();
    const historical = await makeUser({ role: 'user' });
    await issueMemberInvite(member);
    const revoked = await issuedBy(member.id);
    await revokeMemberInvite(member, revoked.id, 'own');
    await issueMemberInvite(member);
    const expired = await issuedBy(member.id);
    const legacy = await generateInviteCode();
    clock.mockReturnValue(SUNDAY + WEEK_MS);

    for (const { code } of [revoked, expired]) {
      expect(await registerUser({ username: 'invite_test', email: 'invite@test.local', password: 'password123', inviteCode: code }))
        .toMatchObject({ ok: false, code: 400 });
      expect(await verifyInviteAndUpgrade(historical.id, code)).toMatchObject({ ok: false, code: 400 });
    }
    expect(await verifyInviteAndUpgrade(historical.id, legacy)).toMatchObject({ ok: true });
    expect(await prisma.user.findUnique({ where: { id: historical.id } })).toMatchObject({ role: 'core' });
    expect(await prisma.inviteCode.findUnique({ where: { code: legacy } })).toMatchObject({ usedBy: historical.id });
  });
});
