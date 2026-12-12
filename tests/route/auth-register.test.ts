import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma, resetDb } from '../helpers/db';
import { POST as register } from '@/app/api/auth/register/route';
import { __resetRateLimitStore, recordRateLimitHit, RULES } from '@/lib/rate-limit';
import { SESSION_COOKIE } from '@/lib/session';

const { setCookie } = vi.hoisted(() => ({ setCookie: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: setCookie }) }));

const REGISTER_IP = '192.0.2.25';
const INVITE_CODE = 'register001A';

function request(username: string, inviteCode?: string) {
  return new Request('http://localhost/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': REGISTER_IP },
    body: JSON.stringify({
      username,
      email: `${username}@example.com`,
      password: 'password123',
      invite_code: inviteCode,
    }),
  });
}

beforeEach(async () => {
  await resetDb();
  __resetRateLimitStore();
  setCookie.mockClear();
  await prisma.inviteCode.create({
    data: { code: INVITE_CODE, isUsed: false, createdAt: new Date() },
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('公开注册', () => {
  it('无需人机验证；有效邀请码只能创建一个账号并建立会话', async () => {
    // 老部署仍可能保留环境变量；注册不再依赖第三方校验。
    vi.stubEnv('TURNSTILE_AVAILABLE', 'True');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'test-only-not-a-real-secret');
    const fetchMock = vi.fn(() => { throw new Error('注册不应调用外部服务'); });
    vi.stubGlobal('fetch', fetchMock);

    const first = await register(request('invited_user', INVITE_CODE));
    expect(first.status).toBe(200);
    const { user } = await first.json();
    expect(user).toMatchObject({ username: 'invited_user', role: 'core' });
    expect(setCookie).toHaveBeenCalledWith(SESSION_COOKIE, expect.any(String), expect.any(Object));
    expect(await prisma.inviteCode.findUnique({ where: { code: INVITE_CODE } }))
      .toMatchObject({ isUsed: true, usedBy: user.id });

    expect((await register(request('second_user', INVITE_CODE))).status).toBe(400);
    expect(await prisma.user.count()).toBe(1);
    expect(setCookie).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, 'short', 'noSuchCode12'])('拒绝无效邀请码 %s', async (code) => {
    expect((await register(request('denied_user', code))).status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
    expect(setCookie).not.toHaveBeenCalled();
  });

  it('接口限频仍拒绝过量注册请求，且不核销有效邀请码', async () => {
    // 直接填满测试进程内的预算，只调用一次 handler 验证其拒绝语义。
    for (let i = 0; i < RULES.passwordPerIp.limit; i++) recordRateLimitHit(`password:ip:${REGISTER_IP}`);
    expect((await register(request('limited_user', INVITE_CODE))).status).toBe(429);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.inviteCode.findUnique({ where: { code: INVITE_CODE } }))
      .toMatchObject({ isUsed: false, usedBy: null });
  });
});
