import { changeApp, type AppContext } from '@/app/api/oauth/applications/_handlers';

export function PATCH(req: Request, ctx: AppContext) {
  return changeApp('admin', req, ctx);
}

export function DELETE(req: Request, ctx: AppContext) {
  return changeApp('admin', req, ctx);
}
