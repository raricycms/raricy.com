import { getCurrentUser } from '@/lib/auth';
import { apiErr } from '@/lib/format';
import { issueMemberInvite } from '@/lib/member-invite-service';

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return apiErr(401, '未登录');

  const result = await issueMemberInvite(user);
  if (!result.ok) return apiErr(result.code, result.message);
  return Response.json({ code: 201 }, { status: 201 });
}
