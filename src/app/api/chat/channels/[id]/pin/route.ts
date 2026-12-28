import { setChannelPinned } from '@/lib/chat-service';
import { apiErr, apiOk } from '@/lib/format';
import { requireChatUser } from '../../../_auth';

// POST /api/chat/channels/:id/pin — 私聊会话置顶开关
// body: { pinned: boolean }；仅私聊成员可操作，大区恒置顶。
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireChatUser();
  if (user instanceof Response) return user;

  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { pinned?: unknown };
  const pinned = body.pinned === true;

  const res = await setChannelPinned(id, user.id, pinned);
  if (res.ok) return apiOk({ pinned }, pinned ? '已置顶会话' : '已取消置顶');
  if (res.error === 'forbidden') return apiErr(403, '无权操作该会话');
  return apiErr(404, '频道不存在');
}
