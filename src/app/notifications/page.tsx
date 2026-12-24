import { requireCoreUser } from '@/lib/guard';
import {
  listNotifications,
  getUnreadCount,
  getTotalNotificationCount,
} from '@/lib/notification-service';
import { todayStr } from '@/lib/db-time';
import PageHeader from '@/app/components/PageHeader';
import NotificationItems from '@/app/components/NotificationItems';
import SitePager from '@/app/components/SitePager';

export const dynamic = 'force-dynamic';

interface SearchParams {
  page?: string;
  filter?: string;
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireCoreUser();

  const sp = await searchParams;
  const page = parseInt(sp.page || '1', 10);
  // 未知取值一律落回「全部」：过滤参数是用户可改的 URL 片段，
  // 不认识的档位静默当成全部，比 400 更像站内列表页的一贯做法。
  const filter = sp.filter === 'unread' ? 'unread' : 'all';

  const [result, unread, allCount] = await Promise.all([
    listNotifications(user.id, {
      page: Number.isNaN(page) ? 1 : page,
      unreadOnly: filter === 'unread',
    }),
    getUnreadCount(user.id),
    filter === 'unread' ? getTotalNotificationCount(user.id) : Promise.resolve<number | null>(null),
  ]);

  const allTotal = allCount ?? result.total;

  // 翻页链接带着筛选走 —— 丢掉 filter 会变成「在未读里翻到第 2 页，回来却是全部」。
  const qs = (p: number) =>
    filter === 'unread' ? `?filter=unread&page=${p}` : `?page=${p}`;

  return (
    <div className="content-wrapper notifications-page">
      <PageHeader title="我的通知" />

      {/*
        保留持久组件挂载以便切换「全部 / 未读」时 `.segmented__thumb` 平滑滑行 720ms；
        视图切换（filter / page 变化）由组件内部基于 viewKey 同步 state，既兼容软导航翻页，
        又不与单条标记已读 / 删除的就地 setItems 打架。
      */}
      <NotificationItems
        initial={result.notifications}
        filter={filter}
        page={result.page}
        initialAllTotal={allTotal}
        initialUnread={unread}
        // 分组标题的「今天 / 昨天」按服务端墙钟算，避免 SSR 与客户端跨零点不一致。
        today={todayStr()}
      />

      <SitePager page={result.page} pages={result.pages} href={qs} />
    </div>
  );
}
