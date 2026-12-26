import Link from 'next/link';
import { Search } from 'lucide-react';
import { requireAdmin } from '@/lib/guard';
import { ymdhms } from '@/lib/format';
import { INVITE_STATUS_LABELS } from '@/lib/invite-code';
import { listInvitesForModeration } from '@/lib/member-invite-service';
import AdminPageHeader from '@/app/components/AdminPageHeader';
import AdminPager from '@/app/components/AdminPager';
import InlinePendingRegion from '@/app/components/InlinePendingRegion';
import { InviteActionButton } from '@/app/invites/InviteButtons';
import styles from '@/app/invites/invites.module.scss';

export const metadata = { title: '邀请码管理' };

export default async function AdminInvitesPage({ searchParams }: {
  searchParams: Promise<{ page?: string; issuer?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const issuer = typeof params.issuer === 'string' ? params.issuer.trim() : '';
  const { page, pages, total, rows } = await listInvitesForModeration(params.page, issuer);

  return (
    <>
      <AdminPageHeader title="邀请码管理" />
      <div className="admin-container">
        <form method="GET" className="admin-toolbar">
          <label className="admin-search">
            <span className="admin-search__icon" aria-hidden="true"><Search /></span>
            <input type="search" className="admin-search__input" name="issuer" maxLength={20}
              defaultValue={issuer} placeholder="签发人用户名" aria-label="签发人用户名" />
          </label>
          <button type="submit" className="btn btn-primary admin-toolbar__button">搜索</button>
          {issuer && <Link href="/admin/invites" className="btn btn-secondary admin-toolbar__button">清除</Link>}
          <span className="admin-toolbar__hint">共 {total} 条</span>
        </form>
        <InlinePendingRegion label="加载邀请码列表…">
        {rows.length === 0 ? <p>没有匹配的成员邀请码。</p> : (
          <ul className={styles.list}>
            {rows.map((row) => (
              <li key={row.id} className={styles.panel}>
                <div>
                  <div className={styles.actions}><strong>#{row.id}</strong> {INVITE_STATUS_LABELS[row.status]}</div>
                  <div className={`${styles.meta} meta-row`}>
                    <span>签发人 {row.issuer ?? '—'}</span>
                    <span>生成于 <span className="numeric">{ymdhms(row.createdAt)}</span>（北京时间）</span>
                  </div>
                  {row.redeemer && <div className={styles.meta}>使用者 {row.redeemer}</div>}
                </div>
                {row.status === 'active' && (
                  <div className={styles.actions}>
                    <InviteActionButton mode="revoke" endpoint={`/api/admin/invites/${row.id}`} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <AdminPager page={page} pages={pages} href={(p) => `/admin/invites?page=${p}${issuer ? `&issuer=${encodeURIComponent(issuer)}` : ''}`} />
        </InlinePendingRegion>
      </div>
    </>
  );
}
