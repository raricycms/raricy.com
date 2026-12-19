// GET /api/clipboard/:id — 单个剪贴板正文
//   软删除 → 404；私有且非作者/非站长 → 403。
// PUT /api/clipboard/:id — 编辑剪贴板（登录必需）
//   软删除/不存在 → 404；非作者 → 403；
//   校验通过后返回 { code: 200, message: 'success', id }。

import { getCurrentUser, isOwner, isCoreUser } from '@/lib/auth';
import { apiOk, apiErr } from '@/lib/format';
import { getClipSource, withClipMetadata } from '@/lib/clipboard-query';
import {
  updateClip,
  deleteClip,
  checkRequestedClipFormat,
  clipContentWriteMessage,
  clipContentWriteErrorCode,
  CLIP_TITLE_MAX,
  CLIP_CONTENT_MAX,
} from '@/lib/clipboard-service';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  // 需核心用户。
  // 页面挡了 core，但接口没挡 —— 未认证用户用不了界面，却 curl 得动。
  if (!user) return apiErr(401, '请先登录');
  if (!isCoreUser(user)) return apiErr(403, '需要核心用户权限');

  // 站长可看私有剪贴板
  const result = await getClipSource(id, user.id, isOwner(user));
  if (!result.ok) {
    if (result.reason === 'forbidden') return apiErr(403, '该剪贴板为私有内容');
    return apiErr(404, '剪贴板不存在');
  }

  if (new URL(req.url).searchParams.get('view') === 'source') {
    return Response.json(
      { code: 200, clip: { content: result.clip.content } },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  const clip = withClipMetadata(result.clip);
  return Response.json({
    code: 200,
    message: 'ok',
    clip: {
      id: clip.id,
      title: clip.title,
      author_id: clip.authorId,
      author_name: clip.authorName,
      publicity: clip.publicity,
      content: clip.content,
      // 正文语言的派生标签（由正文推导）。消费方仍可按它
      // 分支显示，但它不再由调用方声明，也不单独存库。
      format: clip.format,
      syntax_version: clip.syntaxVersion,
      version: clip.version,
      created_at: clip.createdAt?.toISOString() ?? null,
    },
  });
}

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return apiErr(401, '请先登录');
  // 需核心用户（core 及以上）。
  // 页面挡了 core，但接口没挡 —— 未认证用户用不了界面，却 curl 得动。
  if (!isCoreUser(user)) return apiErr(403, '需要核心用户权限');

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiErr(400, '请求体格式错误');
  }

  const data = (body ?? {}) as Record<string, unknown>;

  // 校验：类型 + 长度上限
  const { title, content, publicity } = data;
  if (typeof publicity !== 'boolean') {
    return apiErr(400, 'wrong publicity format');
  }
  if (typeof content !== 'string' || content.length > CLIP_CONTENT_MAX) {
    return apiErr(400, 'content too long');
  }
  if (typeof title !== 'string' || title.length < 1 || title.length > CLIP_TITLE_MAX) {
    return apiErr(400, 'title too long');
  }

  // 已废弃的 `format` 只校验白名单（拼错的值照旧 400），不参与存储；正文格式由
  // 正文自己决定（见 clipboard-service.checkRequestedClipFormat）。
  const requestedFormat = checkRequestedClipFormat(data.format);
  if (!requestedFormat.ok) {
    return apiErr(400, clipContentWriteMessage(requestedFormat.reason), {
      error_code: clipContentWriteErrorCode(requestedFormat.reason),
    });
  }

  const result = await updateClip(id, user.id, {
    title,
    content,
    publicity,
  });
  if (!result.ok) {
    if (result.reason === 'forbidden') return apiErr(403, '您不是该文章作者，无法编辑！');
    // 长度类原因在这里理论上不可达（上面已先校验过），但 service 现在也自己设防，
    // 把它们如实映射成与上面同样的文案，避免被误报成「剪贴板不存在」。
    if (result.reason === 'title_too_long') return apiErr(400, 'title too long');
    if (result.reason === 'content_too_long') return apiErr(400, 'content too long');
    if (result.reason === 'reactive_invalid') {
      return apiErr(400, clipContentWriteMessage(result.reason), {
        error_code: clipContentWriteErrorCode(result.reason),
      });
    }
    return apiErr(404, '剪贴板不存在');
  }

  return apiOk({ id: result.id }, 'success');
}

// DELETE /api/clipboard/:id — 软删除剪贴板（登录必需）
//   软删除/不存在 → 404；
//   非作者且非站长 → 403。仅置 ignore=true，数据保留。
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return apiErr(401, '请先登录');
  if (!isCoreUser(user)) return apiErr(403, '需要核心用户权限');

  const result = await deleteClip(id, user.id, isOwner(user));
  if (!result.ok) {
    if (result.reason === 'forbidden') return apiErr(403, '您不是该剪贴板的作者，无法删除！');
    return apiErr(404, '剪贴板不存在');
  }

  return apiOk({}, 'success');
}
