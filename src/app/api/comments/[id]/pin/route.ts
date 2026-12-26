import { toggleCommentPin } from '@/lib/comment-service';
import { getCurrentUser, isCoreUser } from '@/lib/auth';
import { apiOk, apiErr } from '@/lib/format';

// POST /api/comments/:id/pin — 切换根评论置顶状态（仅文章作者本人可操作，支持多条置顶）
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return apiErr(401, '请先登录');
  if (!isCoreUser(user)) return apiErr(403, '需要核心用户权限');

  const { id } = await ctx.params;
  const res = await toggleCommentPin(id, user.id);
  if (!res.ok) {
    if (res.error === 'notFound') return apiErr(404, res.message);
    if (res.error === 'forbidden') return apiErr(403, res.message);
    return apiErr(400, res.message);
  }

  return apiOk({ pinned: res.pinned });
}
