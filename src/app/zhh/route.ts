// 旧地址固定回 410。成员签发统一走「我的邀请码」的 POST 接口。
export const dynamic = 'force-dynamic';

export async function GET() {
  return new Response(
    '本网页入口已停用（410 Gone）。\n请打开账号菜单中的「我的邀请码」（/invites）。',
    {
      status: 410,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
