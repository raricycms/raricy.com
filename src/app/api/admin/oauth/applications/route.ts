import { getCurrentUser, hasAdminRights } from '@/lib/auth';
import { apiErr, apiOk } from '@/lib/format';
import { appDetails, listOAuthApplications } from '@/lib/oauth';
import { registerApp } from '@/app/api/oauth/applications/_handlers';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return apiErr(401, '请先登录');
  if (!hasAdminRights(user)) return apiErr(403, '权限不足');
  const apps = await listOAuthApplications();
  return apiOk({ applications: apps.map(a => ({ ...appDetails(a), creator: a.createdBy.username })) });
}

export function POST(req: Request) {
  return registerApp('admin', req);
}
