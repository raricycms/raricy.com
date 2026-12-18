import { getCurrentUser, hasAdminRights, isCoreUser, isCurrentlyBanned, isOwner } from '@/lib/auth';
import { apiErr, apiOk } from '@/lib/format';
import { rateLimit } from '@/lib/rate-limit';
import { PasswordWorkBusyError } from '@/lib/password';
import {
  AppError, appDetails, createOAuthApplication, findApplication,
  registrationBlock, updateOAuthApplication, type AppAccess,
} from '@/lib/oauth';

type Mode = AppAccess['mode'];
export type AppContext = { params: Promise<{ id: string }> };

async function withAccess(mode: Mode, action: (access: AppAccess) => Promise<Response>) {
  const actor = await getCurrentUser();
  if (!actor) return apiErr(401, '请先登录');
  if (mode === 'admin' ? !hasAdminRights(actor) : !isCoreUser(actor)) return apiErr(403, '权限不足');
  try {
    return await action({ actor, mode });
  } catch (error) {
    if (error instanceof AppError) return apiErr(error.status, error.message);
    if (error instanceof PasswordWorkBusyError) return apiErr(503, '服务繁忙，请稍后重试');
    throw error;
  }
}

async function readFields(req: Request, patch = false) {
  const body = await req.json().catch(() => null);
  const allowed = ['name', 'description', 'homepageUrl', 'redirectUris'];
  if (patch) allowed.push('disabled');
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !allowed.includes(key))) {
    throw new AppError('请求字段格式错误');
  }
  return body;
}

export function registerApp(mode: Mode, req: Request) {
  return withAccess(mode, async access => {
    const { actor } = access;
    if (mode === 'admin' && !isOwner(actor)) return apiErr(403, '请在开发者中心注册自己的应用');
    const block = registrationBlock(actor, 0);
    if (block) throw block;
    if (!rateLimit(`oauth:register:${actor.id}`, { limit: 6, windowMs: 60_000 }).allowed) {
      return apiErr(429, '创建请求过于频繁，请稍后再试');
    }
    const { application, clientId, clientSecret } = await createOAuthApplication(await readFields(req), access);
    return apiOk({ application: appDetails(application), clientId, clientSecret });
  });
}

export function changeApp(mode: Mode, req: Request, ctx: AppContext) {
  return withAccess(mode, async access => {
    if (isCurrentlyBanned(access.actor)) return apiErr(403, '禁言期间无法操作应用');
    const { id } = await ctx.params;
    const patch = req.method === 'DELETE' ? { disabled: true } : await readFields(req, true);
    const appId = mode === 'admin' ? (await findApplication(id))?.id : id;
    if (!appId) return apiErr(404, '应用不存在');
    return apiOk({ application: appDetails(await updateOAuthApplication(appId, patch, access)) });
  });
}
