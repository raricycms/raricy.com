import { registerUser } from '@/lib/account-service';
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';
import { apiErr } from '@/lib/format';
import { cookies } from 'next/headers';
import { PasswordWorkBusyError } from '@/lib/password';
import { allowPasswordAttempt } from '@/lib/password-budget';
import { clientIp } from '@/lib/request-ip';
import { RULES } from '@/lib/rate-limit';

// POST /api/auth/register：先限频，再由账户服务用有效的一次性邀请码建 core 账号。
export async function POST(req: Request) {
  let body: {
    username?: string;
    email?: string;
    password?: string;
    invite_code?: string;
  };
  try {
    body = await req.json();
  } catch {
    return apiErr(400, '请求体格式错误');
  }

  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      ['username', 'email', 'password', 'invite_code'].some(
        key => body[key as keyof typeof body] !== undefined && typeof body[key as keyof typeof body] !== 'string'
      )) return apiErr(400, '请求体格式错误');

  if (!allowPasswordAttempt('register', clientIp(req), RULES.passwordPerIp)) {
    return apiErr(429, '注册过于频繁，请稍后再试');
  }

  let result;
  try {
    result = await registerUser({
      username: body.username ?? '',
      email: body.email ?? '',
      password: body.password ?? '',
      inviteCode: body.invite_code ?? null,
    });
  } catch (e) {
    if (e instanceof PasswordWorkBusyError) return apiErr(429, e.message);
    throw e;
  }

  if (!result.ok || !result.user) {
    return apiErr(result.code, result.message);
  }

  // 注册成功后立即登录（与 login route 一致：签发携带 session_version 快照的会话）
  const token = await createSessionToken({
    uid: result.user.id,
    sv: result.user.sessionVersion,
  });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, await sessionCookieOptions());

  return Response.json({
    code: 200,
    message: result.message,
    user: {
      id: result.user.id,
      username: result.user.username,
      role: result.user.role,
    },
  });
}
