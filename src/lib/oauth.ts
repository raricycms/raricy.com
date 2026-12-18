// ─────────────────────────────────────────────────────────────────────────────
// oauth.ts — OAuth 2.0 Authorization Code 核心库（raricy 作为 IdP）
//
// 协议：RFC 6749 §4.1（Authorization Code Grant）。
// 范围：v1 仅 `profile` scope，第三方应用只能读取 raricy 用户的 id/username/avatar。
//
// 安全约定：
//   • 不透明 token（32 字节 base64url），DB 仅存 SHA-256 哈希作为 PK —— 不可逆，
//     即使库被盗攻击者也无法恢复原始 token。
//   • client_secret 用 werkzeug 兼容 scrypt（与 User.passwordHash 一致），自带盐，
//     不依赖 SECRET_KEY 轮换。
//   • redirect_uri 严格精确匹配（OAuth 2.0 Security BCP §4.1：无通配/前缀/子串）。
//   • 所有时间戳走 nowForDb()（UTC+8 墙上时间），与历史数据语义一致。
//   • 绝不打印原始 token/code/client_secret 到日志。
// ─────────────────────────────────────────────────────────────────────────────

import { createHash, randomBytes } from 'node:crypto';
import { hasAdminRights, isCoreUser, isCurrentlyBanned, isOwner, type SafeUser } from './auth';
import { prisma } from './db';
import { nowForDb } from './db-time';
import { hashPassword, verifyPassword, PasswordWorkBusyError } from './password';
import { generateShortId } from './short-id';
import type { OAuthApplication, Prisma } from '@prisma/client';

type OAuthGrantDb = Pick<Prisma.TransactionClient, 'oAuthAuthorizationCode' | 'oAuthAccessToken'>;

// ── 常量 ─────────────────────────────────────────────────────────────────────

export const CODE_TTL_MS = 10 * 60 * 1000; // 10 分钟（RFC 6749 §4.1.2 推荐上限）
export const ACCESS_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 天
export const ACCESS_TOKEN_TTL_SEC = Math.floor(ACCESS_TOKEN_TTL_MS / 1000);

export const SUPPORTED_SCOPES = ['profile'] as const;
export type Scope = (typeof SUPPORTED_SCOPES)[number];

/** RFC 6749 §5.2 标准错误码 → HTTP 状态码（除 invalid_client 用 401，其余一律 400）。 */
const OAUTH_ERROR_STATUS: Record<string, number> = {
  invalid_request: 400,
  invalid_client: 401,
  invalid_grant: 400,
  unauthorized_client: 400,
  unsupported_grant_type: 400,
  invalid_scope: 400,
  insufficient_scope: 403,
  server_error: 500,
};
export function oauthErr(error: string, description?: string) {
  const status = OAUTH_ERROR_STATUS[error] ?? 400;
  return Response.json(
    { error, error_description: description ?? '' },
    {
      status,
      headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' },
    }
  );
}

// ── 生成 / 哈希 ──────────────────────────────────────────────────────────────

/** base64url 编码（无 padding）。 */
function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randB64url(bytes: number): string {
  return b64url(randomBytes(bytes));
}

export function generateClientId(): string {
  return randB64url(24);
}
export function generateClientSecret(): string {
  return randB64url(32);
}
export function generateAuthorizationCode(): string {
  return randB64url(32);
}
export function generateAccessToken(): string {
  return randB64url(32);
}

/** SHA-256 hex（64 字符），code/token 入库 PK 用。 */
export function hashOpaqueToken(plain: string): string {
  return createHash('sha256').update(plain, 'utf8').digest('hex');
}

// ── Redirect URI 校验 ────────────────────────────────────────────────────────

const MAX_REDIRECT_URI_LEN = 2048;

/** 解析 JSON 字符串形式的 redirect_uris 列表（应用层）。失败抛 Error 让上层 400。 */
export function parseRedirectUris(json: string): string[] {
  let arr: unknown;
  try {
    arr = JSON.parse(json);
  } catch {
    throw new Error('redirect_uris 不是合法 JSON');
  }
  if (!Array.isArray(arr)) throw new Error('redirect_uris 必须是数组');
  const out: string[] = [];
  for (const v of arr) {
    if (typeof v !== 'string') throw new Error('redirect_uri 必须是字符串');
    if (!v) continue;
    if (v.length > MAX_REDIRECT_URI_LEN) throw new Error('redirect_uri 过长');
    out.push(v);
  }
  return out;
}

// redirect_uri 的比较一律在调用方用 `allowed.includes(redirectUri)`：**精确字符串相等**，
// 无通配 / 无前缀 / 无子串（OAuth 2.0 Security BCP §4.1）——别在这里另写一个匹配函数，
// 也别改成 startsWith，否则 "https://app.example.com.attacker.com/" 会被放行。

// ── Scope 工具 ───────────────────────────────────────────────────────────────

/** 规范化 scope 字符串：去重、过滤未注册、保持首次出现顺序。空集合返回 []。 */
export function normalizeScopes(input: string | null | undefined): Scope[] {
  if (!input) return [];
  const set = new Set<string>(SUPPORTED_SCOPES);
  const seen = new Set<Scope>();
  const out: Scope[] = [];
  for (const tok of input.split(/\s+/).filter(Boolean)) {
    if (!set.has(tok)) continue;
    if (seen.has(tok as Scope)) continue;
    seen.add(tok as Scope);
    out.push(tok as Scope);
  }
  return out;
}

export function scopesToString(scopes: Scope[]): string {
  return scopes.join(' ');
}

export function parseStoredScopes(json: string): Scope[] {
  return normalizeScopes(json);
}

export function hasScope(scopes: Scope[], required: Scope): boolean {
  return scopes.includes(required);
}

// ── 客户端鉴权（HTTP Basic 优先，body 字段兜底） ─────────────────────────────

export interface ClientAuthOk {
  ok: true;
  app: OAuthApplication;
}
export interface ClientAuthFail {
  ok: false;
  reason: 'missing_credentials' | 'invalid_client' | 'disabled' | 'rate_limited';
}
export type ClientAuthResult = ClientAuthOk | ClientAuthFail;

/** 从 Authorization 头解析 Basic auth（RFC 6749 §2.3.1）。 */
function parseBasicAuth(headerValue: string | null): { clientId: string; clientSecret: string } | null {
  if (!headerValue) return null;
  const m = /^Basic\s+(.+)$/i.exec(headerValue);
  if (!m) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(m[1], 'base64').toString('utf8');
  } catch {
    return null;
  }
  const idx = decoded.indexOf(':');
  if (idx < 0) return null;
  return {
    clientId: decoded.slice(0, idx),
    clientSecret: decoded.slice(idx + 1),
  };
}

/**
 * 鉴权流程：
 *   1. 先尝试 HTTP Basic（RFC 6749 §2.3.1 推荐做法，对密码字段也走 TLS）。
 *   2. 兜底 body 内的 client_id / client_secret（仅用于不便加 header 的客户端）。
 *   3. 校验 disabled_at：禁用应用一律拒。
 *   4. 网络入口传入 reserveAttempt，同步预留密码校验额度；超限不运行 scrypt。
 *   5. verifyPassword(scrypt) 验 client_secret。
 */
export async function authenticateClient(
  headerAuth: string | null,
  bodyClientId?: string | null,
  bodyClientSecret?: string | null,
  reserveAttempt?: (clientId: string) => boolean
): Promise<ClientAuthResult> {
  const basic = parseBasicAuth(headerAuth);
  const clientId = basic?.clientId ?? bodyClientId ?? '';
  const clientSecret = basic?.clientSecret ?? bodyClientSecret ?? '';
  if (!clientId || !clientSecret) return { ok: false, reason: 'missing_credentials' };

  const app = await prisma.oAuthApplication.findUnique({ where: { clientId } });
  if (!app) return { ok: false, reason: 'invalid_client' };
  if (app.disabledAt) return { ok: false, reason: 'disabled' };

  // 查到启用的应用后才建桶，避免任意伪造 client_id 产生无限新桶。
  // 必须在 scrypt 前同步查并记：错误密钥也耗额度，并发请求不能共享剩余名额。
  if (reserveAttempt && !reserveAttempt(app.clientId)) {
    return { ok: false, reason: 'rate_limited' };
  }

  let ok;
  try {
    ok = await verifyPassword(clientSecret, app.clientSecretHash);
  } catch (e) {
    if (e instanceof PasswordWorkBusyError) return { ok: false, reason: 'rate_limited' };
    throw e;
  }
  if (!ok) return { ok: false, reason: 'invalid_client' };

  return { ok: true, app };
}

// ── 授权码生命周期 ────────────────────────────────────────────────────────────

export interface MintedCode {
  code: string; // 明文，仅此刻可见
  expiresAt: Date;
}

export async function createAuthorizationCode(
  applicationId: string,
  userId: string,
  redirectUri: string,
  scopes: Scope[]
): Promise<MintedCode> {
  const code = generateAuthorizationCode();
  const codeHash = hashOpaqueToken(code);
  const now = nowForDb();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS);
  await prisma.oAuthAuthorizationCode.create({
    data: {
      codeHash,
      applicationId,
      userId,
      redirectUri,
      scopes: scopesToString(scopes),
      expiresAt,
      createdAt: now,
    },
  });
  return { code, expiresAt };
}

export type ConsumeResult =
  | { ok: true; userId: string; scopes: Scope[] }
  | { ok: false; error: 'invalid' | 'expired' | 'already_used' | 'redirect_mismatch' };

/**
 * 单次消费：原子 `update where { codeHash, applicationId, redirectUri, usedAt: null }`，
 * 在 SQLite 单写者模式下天然串行化，恰好一次成功。
 *
 * 【为什么 redirectUri 必须进 where】RFC 6749 §4.1.3 要求授权码**绑定**签发时的
 * redirect_uri。若只校验「是注册过的 URI 之一」，一个注册了多个回调地址的应用就
 * 出现了缺口：为 A 回调签发的 code 可以用同一应用的 B 回调兑换到 token（code 注入）。
 * 放进 where 还顺带修掉一个语义问题 —— 不匹配的尝试不再把 code 标记为已用。
 *
 * 不匹配时再查一次原行以区分「不存在」/「已用」/「过期」/「redirect_uri 不一致」。
 */
export async function consumeAuthorizationCode(
  code: string,
  applicationId: string,
  redirectUri: string,
  db: OAuthGrantDb = prisma
): Promise<ConsumeResult> {
  const codeHash = hashOpaqueToken(code);
  const now = nowForDb();
  const updateRes = await db.oAuthAuthorizationCode.updateMany({
    where: {
      codeHash,
      applicationId,
      redirectUri,
      usedAt: null,
      expiresAt: { gt: now },
      application: { disabledAt: null },
    },
    data: { usedAt: now },
  });
  if (updateRes.count === 1) {
    const row = await db.oAuthAuthorizationCode.findUnique({ where: { codeHash } });
    if (!row) return { ok: false, error: 'invalid' };
    return {
      ok: true,
      userId: row.userId,
      scopes: parseStoredScopes(row.scopes),
    };
  }
  // 未匹配：定位原因（用于给客户端更明确的错误）
  const row = await db.oAuthAuthorizationCode.findUnique({ where: { codeHash } });
  if (!row) return { ok: false, error: 'invalid' };
  if (row.usedAt) return { ok: false, error: 'already_used' };
  if (row.expiresAt <= now) return { ok: false, error: 'expired' };
  if (row.applicationId !== applicationId) return { ok: false, error: 'invalid' };
  if (row.redirectUri !== redirectUri) return { ok: false, error: 'redirect_mismatch' };
  return { ok: false, error: 'invalid' };
}

// ── Access Token 生命周期 ────────────────────────────────────────────────────

export interface MintedToken {
  token: string;
  expiresIn: number; // 秒
}

export async function createAccessToken(
  applicationId: string,
  userId: string,
  scopes: Scope[],
  db: OAuthGrantDb = prisma
): Promise<MintedToken> {
  const token = generateAccessToken();
  const tokenHash = hashOpaqueToken(token);
  const now = nowForDb();
  const expiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_MS);
  await db.oAuthAccessToken.create({
    data: {
      tokenHash,
      applicationId,
      userId,
      scopes: scopesToString(scopes),
      expiresAt,
      createdAt: now,
    },
  });
  return { token, expiresIn: ACCESS_TOKEN_TTL_SEC };
}

/** 网络兑换必须走这一出口：消费授权码与令牌落库同事务，撤权不能插入两步之间。 */
export async function exchangeAuthorizationCode(
  code: string,
  applicationId: string,
  redirectUri: string
): Promise<({ ok: true; scopes: Scope[] } & MintedToken) | Extract<ConsumeResult, { ok: false }>> {
  return prisma.$transaction(async (tx) => {
    // 条件更新首先取得 SQLite 写锁，并实时检查应用启用状态。
    // 解绑/停用若先提交，这里拒绝；兑换若先提交，撤权会一并吊销刚签发的令牌。
    const consumed = await consumeAuthorizationCode(code, applicationId, redirectUri, tx);
    if (!consumed.ok) return consumed;
    const minted = await createAccessToken(applicationId, consumed.userId, consumed.scopes, tx);
    return { ok: true, ...minted, scopes: consumed.scopes };
  });
}

export interface ValidatedToken {
  applicationId: string;
  userId: string;
  scopes: Scope[];
}

export async function validateAccessToken(rawToken: string): Promise<ValidatedToken | null> {
  if (!rawToken || rawToken.length > 256) return null;
  const tokenHash = hashOpaqueToken(rawToken);
  const row = await prisma.oAuthAccessToken.findUnique({
    where: { tokenHash },
    include: { application: { select: { disabledAt: true } } },
  });
  if (!row) return null;
  if (row.application.disabledAt) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt <= nowForDb()) return null;
  return {
    applicationId: row.applicationId,
    userId: row.userId,
    scopes: parseStoredScopes(row.scopes),
  };
}

/** 异步写 lastUsedAt，fire-and-forget，失败也不影响主流程。 */
export async function touchAccessTokenUsage(rawToken: string): Promise<void> {
  try {
    const tokenHash = hashOpaqueToken(rawToken);
    await prisma.oAuthAccessToken.update({
      where: { tokenHash },
      data: { lastUsedAt: nowForDb() },
      select: { tokenHash: true },
    });
  } catch {
    // 静默：用法计数不应阻断 userinfo 响应
  }
}

// ── 应用注册与管理 ───────────────────────────────────────────────────

export interface CreateAppInput {
  name: string;
  description?: string | null;
  homepageUrl?: string | null;
  redirectUris: string[];
}

export interface CreatedApp {
  application: OAuthApplication;
  clientId: string;
  clientSecret: string; // 仅此次返回，调用方负责展示给创建者
}

export const APP_LIMIT = 3;
type Actor = Pick<SafeUser, 'id' | 'role' | 'sessionVersion' | 'archivedAt' | 'isBanned' | 'banUntil' | 'createdAt'>;
export type AppAccess = { actor: Actor; mode: 'self' | 'admin' };

export class AppError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function registrationBlock(actor: Actor, count: number) {
  if (isCurrentlyBanned(actor)) return new AppError('禁言期间无法注册应用', 403);
  if (isOwner(actor)) return null;
  if (!actor.createdAt || nowForDb().getTime() - actor.createdAt.getTime() < 7 * 86_400_000) {
    return new AppError('账号注册满 7 天后可创建应用', 403);
  }
  return count >= APP_LIMIT ? new AppError('每人最多创建 3 个应用，停用仍占名额', 429) : null;
}

// 严格按原文保存与匹配，URL 解析只用于检查协议、主机和展示目标。
export function appUrl(raw: string, callback = false): URL | null {
  if (typeof raw !== 'string' || raw.length > MAX_REDIRECT_URI_LEN ||
      !/^https?:\/\/[^/\\?#]/i.test(raw) || /[\s\\\x00-\x1f\x7f]/.test(raw) ||
      raw.split('/')[2].includes('@') || (callback && raw.includes('#'))) return null;
  try {
    const url = new URL(raw);
    if (url.hostname.includes('*') || url.username || url.password) return null;
    if (url.protocol === 'https:') return url;
    return callback && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

export interface UpdateAppPatch extends Partial<CreateAppInput> {
  disabled?: boolean;
}

function appFields(input: UpdateAppPatch) {
  const data: { name?: string; description?: string | null; homepageUrl?: string | null; redirectUris?: string } = {};
  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 80) {
      throw new AppError('应用名应为 1 至 80 个字符');
    }
    data.name = input.name.trim();
  }
  if (input.description !== undefined) {
    if (input.description !== null && (typeof input.description !== 'string' || input.description.length > 500)) {
      throw new AppError('说明最多 500 个字符');
    }
    data.description = input.description?.trim() || null;
  }
  if (input.homepageUrl !== undefined) {
    if (input.homepageUrl !== null && input.homepageUrl !== '' && !appUrl(input.homepageUrl)) {
      throw new AppError('主页必须是有效的 HTTPS 地址');
    }
    data.homepageUrl = input.homepageUrl || null;
  }
  if (input.redirectUris !== undefined) {
    const uris = input.redirectUris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || uris.some(u => !appUrl(u, true))) {
      throw new AppError('请填写 1 至 10 个无片段的 HTTPS 回调地址，仅本机回调可用 HTTP');
    }
    data.redirectUris = JSON.stringify([...new Set(uris)]);
  }
  return data;
}

async function currentActor(tx: Prisma.TransactionClient, access: AppAccess) {
  const actor = await tx.user.findUnique({
    where: { id: access.actor.id },
    select: { id: true, role: true, sessionVersion: true, archivedAt: true, isBanned: true, banUntil: true, createdAt: true },
  });
  if (!actor || actor.sessionVersion !== access.actor.sessionVersion) throw new AppError('请重新登录', 401);
  if (!isCoreUser(actor) || isCurrentlyBanned(actor) || (access.mode === 'admin' && !hasAdminRights(actor))) {
    throw new AppError('无权操作应用', 403);
  }
  return actor;
}

// CLI 使用已核验的站长 ID。网页传入会话，写入事务内复核资格和名额。
export async function createOAuthApplication(
  input: CreateAppInput,
  creator: string | AppAccess
): Promise<CreatedApp> {
  const { name, description, homepageUrl, redirectUris } = appFields(input);
  if (!name || !redirectUris) throw new AppError('请填写应用名和回调地址');
  const clientId = generateClientId();
  const clientSecret = generateClientSecret();
  const clientSecretHash = await hashPassword(clientSecret);
  const application = await prisma.$transaction(async (tx) => {
    const createdById = typeof creator === 'string' ? creator : creator.actor.id;
    if (typeof creator !== 'string') {
      const actor = await currentActor(tx, creator);
      if (creator.mode === 'admin' && !isOwner(actor)) throw new AppError('仅站长可在后台创建应用', 403);
      const block = registrationBlock(actor, await tx.oAuthApplication.count({ where: { createdById } }));
      if (block) throw block;
    }
    return tx.oAuthApplication.create({
      data: {
        id: generateShortId(12), clientId, clientSecretHash, name, description, homepageUrl,
        redirectUris, createdById, createdAt: nowForDb(),
      },
    });
  });
  return { application, clientId, clientSecret };
}

export async function listOAuthApplications(createdById?: string) {
  return prisma.oAuthApplication.findMany({
    where: { createdById }, orderBy: { createdAt: 'desc' },
    include: { createdBy: { select: { username: true } } },
  });
}

export function appDetails(a: OAuthApplication) {
  let redirectUris: string[] = [];
  try { redirectUris = parseRedirectUris(a.redirectUris); } catch { /* 保留修复旧配置的入口 */ }
  return {
    id: a.id, clientId: a.clientId, name: a.name, description: a.description,
    homepageUrl: a.homepageUrl && appUrl(a.homepageUrl) ? a.homepageUrl : null,
    redirectUris, createdAt: a.createdAt?.toISOString() ?? null, disabledAt: a.disabledAt?.toISOString() ?? null,
    pausedByCreator: a.pausedByCreator,
  };
}

export async function updateOAuthApplication(
  id: string,
  patch: UpdateAppPatch,
  access?: AppAccess
): Promise<OAuthApplication> {
  const fields = appFields(patch);
  const { disabled } = patch;
  if (disabled !== undefined && typeof disabled !== 'boolean') throw new AppError('停用状态格式错误');
  if (!Object.keys(fields).length && disabled === undefined) throw new AppError('缺少更新字段');
  return prisma.$transaction(async (tx) => {
    const actor = access && await currentActor(tx, access);
    const self = access?.mode === 'self';
    const previous = await tx.oAuthApplication.findUnique({ where: { id } });
    if (!previous || (self && previous.createdById !== actor?.id)) throw new AppError('应用不存在', 404);
    if (self && previous.disabledAt && !previous.pausedByCreator) {
      throw new AppError('应用已被后台停用，请联系站长', 403);
    }
    if (!self && actor && !isOwner(actor) && (disabled !== true || Object.keys(fields).length)) {
      throw new AppError('管理员只能停用应用', 403);
    }
    const application = await tx.oAuthApplication.update({
      where: { id },
      data: {
        ...fields,
        ...(disabled === undefined ? {} : {
          disabledAt: disabled ? nowForDb() : null, pausedByCreator: disabled && self,
        }),
      },
    });
    // 恢复时也撤销遗留授权。后台可对已经自行暂停的应用追加停用。
    if (disabled || (disabled === false && previous.disabledAt)) {
      await tx.oAuthAccessToken.updateMany({
        where: { applicationId: id, revokedAt: null },
        data: { revokedAt: nowForDb() },
      });
      await tx.oAuthAuthorizationCode.updateMany({
        where: { applicationId: id, usedAt: null },
        data: { usedAt: nowForDb() },
      });
    }
    return application;
  });
}

export async function disableOAuthApplication(id: string): Promise<OAuthApplication> {
  return updateOAuthApplication(id, { disabled: true });
}

export async function enableOAuthApplication(id: string): Promise<OAuthApplication> {
  return updateOAuthApplication(id, { disabled: false });
}

/** 用 clientId 或主 id 任一查找（CLI 友好）。 */
export async function findApplication(idOrClientId: string): Promise<OAuthApplication | null> {
  return prisma.oAuthApplication.findFirst({
    where: { OR: [{ id: idOrClientId }, { clientId: idOrClientId }] },
  });
}

// ── 用户连接管理（settings 页用） ───────────────────────────────────────────
//
// 【列表粒度 = 应用，不是 token】
// v1 不发放 refresh_token，外部应用每次走一遍授权流程都会新签一条 90 天 token。
// 「登录一次跳一次 /oauth/authorize」的集成方式很常见，于是同一用户在同一应用名下
// 会积累多条存活 token。若列表按 token 展开，用户看到的就是同一个网站重复 N 行；
// 而「解除绑定」若只吊销其中一条，用户以为解绑了、应用手里却还有 N-1 条有效凭证
// （真安全漏洞）。故此处一律**按 applicationId 聚合**，解除也**按应用整体撤销**。
//
// 不选「重复授权时自动吊销旧 token」那条路：外部应用可能在多个实例/设备上各存一份
// 令牌，静默吊销会让没重新授权过的那个实例突然 401。聚合显示对第三方零影响。

export interface UserConnection {
  applicationId: string; // 解除绑定时 DELETE /api/oauth/connections/<applicationId>
  applicationName: string;
  applicationHomepageUrl: string | null;
  applicationDisabled: boolean;
  scopes: Scope[]; // 该应用名下所有存活 token 的 scope 并集（按首次出现顺序）
  tokenCount: number; // 存活 token 条数；>1 即用户重复授权过同一个应用
  firstAuthorizedAt: Date; // 最早一次授权
  lastAuthorizedAt: Date; // 最近一次授权
  expiresAt: Date; // 最晚到期时刻（最后一条 token 失效的时间）
  lastUsedAt: Date | null; // 最近一次被调用；从未调用过为 null
}

/** listUserConnections 的聚合输入行（DB 侧已滤掉已撤销 / 已过期）。 */
export interface ConnectionTokenRow {
  applicationId: string;
  scopes: string;
  createdAt: Date | null;
  expiresAt: Date;
  lastUsedAt: Date | null;
  application: {
    id: string;
    name: string;
    homepageUrl: string | null;
    disabledAt: Date | null;
  };
}

/**
 * 把 token 行聚合成「一应用一行」。纯函数，便于直接单测聚合口径。
 * `now` 显式传入而不是内部取：createdAt 允许为 null（schema 如此），缺失时按 now 兜底，
 * 传参才能让结果可预期。
 */
export function aggregateConnections(
  rows: ConnectionTokenRow[],
  now: Date
): UserConnection[] {
  const byApp = new Map<string, UserConnection>();

  for (const r of rows) {
    const createdAt = r.createdAt ?? now;
    const existing = byApp.get(r.applicationId);
    if (!existing) {
      byApp.set(r.applicationId, {
        applicationId: r.applicationId,
        applicationName: r.application.name,
        applicationHomepageUrl: r.application.homepageUrl && appUrl(r.application.homepageUrl) ? r.application.homepageUrl : null,
        // 兼容修复前停用但未吊销的 token：仍展示绑定，允许用户主动解绑。
        applicationDisabled: r.application.disabledAt != null,
        scopes: parseStoredScopes(r.scopes),
        tokenCount: 1,
        firstAuthorizedAt: createdAt,
        lastAuthorizedAt: createdAt,
        expiresAt: r.expiresAt,
        lastUsedAt: r.lastUsedAt,
      });
      continue;
    }

    existing.tokenCount += 1;
    if (createdAt < existing.firstAuthorizedAt) existing.firstAuthorizedAt = createdAt;
    if (createdAt > existing.lastAuthorizedAt) existing.lastAuthorizedAt = createdAt;
    if (r.expiresAt > existing.expiresAt) existing.expiresAt = r.expiresAt;
    if (r.lastUsedAt && (!existing.lastUsedAt || r.lastUsedAt > existing.lastUsedAt)) {
      existing.lastUsedAt = r.lastUsedAt;
    }
    for (const s of parseStoredScopes(r.scopes)) {
      if (!existing.scopes.includes(s)) existing.scopes.push(s);
    }
  }

  // 最近授权的排在前面（与旧的 orderBy createdAt desc 观感一致）
  return [...byApp.values()].sort(
    (a, b) => b.lastAuthorizedAt.getTime() - a.lastAuthorizedAt.getTime()
  );
}

export async function listUserConnections(userId: string): Promise<UserConnection[]> {
  const now = nowForDb();
  const rows = await prisma.oAuthAccessToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    select: {
      applicationId: true,
      scopes: true,
      createdAt: true,
      expiresAt: true,
      lastUsedAt: true,
      application: { select: { id: true, name: true, homepageUrl: true, disabledAt: true } },
    },
  });
  return aggregateConnections(rows, now);
}

export interface RevokeApplicationResult {
  /** 该用户名下是否有这个应用的绑定记录（false → 路由回 404）。 */
  found: boolean;
  /** 本次实际撤销的 token 条数（已撤销的不重复计数）。 */
  revoked: number;
}

/**
 * 解除「用户 ↔ 应用」的整个绑定：撤销全部令牌与尚未兑换的授权码。
 *
 * 【为什么不是一个 token 一个 token 地解】设置页按应用聚合展示，按钮文案也是
 * 「解除与 X 的绑定」；用户的心智模型是「这个网站再也不许读我的资料了」。
 * 只吊销一条会留下仍然有效的凭证 —— 那是静默的越权，不是解绑。
 */
export async function revokeUserApplicationTokens(
  userId: string,
  applicationId: string
): Promise<RevokeApplicationResult> {
  return prisma.$transaction(async (tx) => {
    const now = nowForDb();
    // 先写再读：与兑换事务串行，避免「查到旧状态 → 对方签发 → 撤权漏掉新令牌」。
    const res = await tx.oAuthAccessToken.updateMany({
      where: { userId, applicationId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.oAuthAuthorizationCode.updateMany({
      where: { userId, applicationId, usedAt: null },
      data: { usedAt: now },
    });
    const tokens = await tx.oAuthAccessToken.count({ where: { userId, applicationId } });
    const codes = await tx.oAuthAuthorizationCode.count({ where: { userId, applicationId } });
    return { found: tokens + codes > 0, revoked: res.count };
  });
}

// ── siteOrigin：已搬到 src/lib/site-url.ts ──────────────────────────────────
//
// 原先这里有一份内联实现。画报要拼绝对 URL（二维码前缀），于是把它搬到
// site-url.ts 作为**唯一**实现 —— 回退链只有一份，不再各写一遍。
// userinfo 直接从 '@/lib/site-url' 导入。
