import { getCurrentUser, hasAdminRights } from '@/lib/auth';
import { apiErr } from '@/lib/format';
import { revokeMemberInvite } from '@/lib/member-invite-service';

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return apiErr(401, '未登录');
  if (!hasAdminRights(user)) return apiErr(403, '需要管理员权限');

  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return apiErr(400, '邀请码 ID 无效');

  const result = await revokeMemberInvite(user, Number(id), 'moderation');
  if (!result.ok) return apiErr(result.code, result.message);
  return Response.json({ code: 200, message: result.message });
}
