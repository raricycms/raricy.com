import { beforeEach, expect, it, vi } from 'vitest';
import { makeUser, prisma, resetDb } from '../helpers/db';
import { getCurrentUser } from '@/lib/auth';
import { nowForDb } from '@/lib/db-time';
import { __resetRateLimitStore } from '@/lib/rate-limit';
import { createAccessToken, createAuthorizationCode, validateAccessToken } from '@/lib/oauth';
import { GET, POST } from '@/app/api/oauth/applications/route';
import { PATCH, DELETE } from '@/app/api/oauth/applications/[id]/route';
import * as admin from '@/app/api/admin/oauth/applications/route';
import * as control from '@/app/api/admin/oauth/applications/[id]/route';

vi.mock('@/lib/auth', async original => ({
  ...await original<typeof import('@/lib/auth')>(), getCurrentUser: vi.fn(),
}));
vi.mock('@/lib/password', async original => ({
  ...await original<typeof import('@/lib/password')>(), hashPassword: async () => 'fake-secret-hash',
}));

const callback = 'https://example.org/cb';
const input = { name: 'example', redirectUris: [callback] };
const request = (body: unknown = input, method = 'POST') => new Request('https://raricy.test/api/oauth/applications', {
  method, body: JSON.stringify(body),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const login = vi.mocked(getCurrentUser);
beforeEach(async () => {
  await resetDb();
  __resetRateLimitStore();
  login.mockResolvedValue(null);
});

async function member(role: 'core' | 'admin' | 'owner' = 'core') {
  const user = await makeUser({ role });
  const actor = await prisma.user.update({ where: { id: user.id },
    data: { createdAt: new Date(nowForDb().getTime() - 7 * 86_400_000) } });
  login.mockResolvedValue(actor);
  return actor;
}

it('拒绝未登录、非成员、未满七天和禁言中的账号，事务内复核角色', async () => {
  expect((await GET()).status).toBe(401);
  expect((await POST(request())).status).toBe(401);
  login.mockResolvedValue(await makeUser());
  expect((await GET()).status).toBe(403);
  expect((await POST(request())).status).toBe(403);
  login.mockResolvedValue(await makeUser({ role: 'core' }));
  expect((await POST(request())).status).toBe(403);
  const actor = await member();
  login.mockResolvedValue({ ...actor, isBanned: true });
  expect((await POST(request())).status).toBe(403);
  login.mockResolvedValue(actor);
  await prisma.user.update({ where: { id: actor.id }, data: { role: 'user' } });
  expect((await POST(request())).status).toBe(403);
  expect(await prisma.oAuthApplication.count()).toBe(0);
});

it('并发争抢最后名额只有一次成功，自行暂停仍计入名额', async () => {
  await member();
  const first = await (await POST(request())).json();
  expect(first.clientSecret).toBeTruthy();
  expect((await DELETE(request({}, 'DELETE'), ctx(first.application.id))).status).toBe(200);
  expect((await POST(request())).status).toBe(200);
  const responses = await Promise.all([POST(request()), POST(request())]);
  expect(responses.map(r => r.status).sort()).toEqual([200, 429]);
  const list = await (await GET()).json();
  expect(list.applications).toHaveLength(3);
  expect(JSON.stringify(list)).not.toContain('clientSecret');
  expect(JSON.stringify(list)).not.toContain(first.clientSecret);
});

it('成员只能管理自己的应用，无法借后台、伪造归属或变更状态字段越权', async () => {
  const creator = await member();
  const app = (await (await POST(request())).json()).application;
  expect((await admin.GET()).status).toBe(403);
  expect((await admin.POST(request())).status).toBe(403);
  expect((await PATCH(request({ name: 'new' }), ctx(app.id))).status).toBe(200);
  expect((await PATCH(request({ pausedByCreator: true }), ctx(app.id))).status).toBe(400);
  await member();
  expect((await (await GET()).json()).applications).toEqual([]);
  expect((await POST(request({ ...input, createdById: creator.id }))).status).toBe(400);
  expect((await PATCH(request({ name: 'other' }), ctx(app.id))).status).toBe(404);
  expect((await DELETE(request({}, 'DELETE'), ctx(app.id))).status).toBe(404);
  expect(await prisma.oAuthApplication.findUnique({ where: { id: app.id } })).toMatchObject({
    name: 'new', createdById: creator.id, disabledAt: null,
  });
});

it('暂停撤销授权，后台停用可覆盖自主暂停，仅站长可解除', async () => {
  const creator = await member();
  const app = (await (await POST(request())).json()).application;
  const target = ctx(app.id);
  const token = await createAccessToken(app.id, creator.id, ['profile']);
  await createAuthorizationCode(app.id, creator.id, callback, ['profile']);
  expect((await PATCH(request({ disabled: true }), target)).status).toBe(200);
  expect((await PATCH(request({ disabled: false }), target)).status).toBe(200);
  expect(await validateAccessToken(token.token)).toBeNull();
  expect(await prisma.oAuthAuthorizationCode.count({ where: { usedAt: null } })).toBe(0);
  await DELETE(request({}, 'DELETE'), target);
  await member('admin');
  expect((await admin.GET()).status).toBe(200);
  expect((await admin.POST(request())).status).toBe(403);
  expect((await control.PATCH(request({ name: 'other', disabled: true }), target)).status).toBe(403);
  expect((await control.DELETE(request({}, 'DELETE'), target)).status).toBe(200);
  expect((await control.PATCH(request({ disabled: false }), target)).status).toBe(403);
  login.mockResolvedValue(creator);
  for (const patch of [{ disabled: true }, { disabled: false }, { name: 'rename' }]) {
    expect((await PATCH(request(patch), target)).status).toBe(403);
  }
  await member('owner');
  expect((await control.PATCH(request({ disabled: false }), ctx(app.clientId))).status).toBe(200);
  expect(await validateAccessToken(token.token)).toBeNull();
});

it('创建和编辑均校验主页和回调，保留本机调试和精确匹配', async () => {
  await member();
  const redirectUris = [callback, 'http://localhost:3000/cb', 'http://127.0.0.1/cb', 'http://[::1]/cb'];
  const app = (await (await POST(request({ ...input, redirectUris }))).json()).application;
  expect(app.redirectUris).toEqual(redirectUris);
  for (const uri of ['http://example.org', 'http://localhost.example.org', 'javascript:alert(1)',
    'https://a@b/cb', 'https://a/cb#frag', 'https://*.example.org', '//host', 123]) {
    expect((await PATCH(request({ redirectUris: [uri] }), ctx(app.id))).status).toBe(400);
  }
  expect((await POST(request({ ...input, homepageUrl: 'javascript:alert(1)' }))).status).toBe(400);
  expect((await POST(request({ ...input, redirectUris: ['http://example.org'] }))).status).toBe(400);
  expect((await PATCH(request({ disabled: 'false' }), ctx(app.id))).status).toBe(400);
});
