import Link from 'next/link';
import { ymdhms } from '@/lib/format';
import { getCurrentUser } from '@/lib/auth';
import { redirectToLogin } from '@/lib/guard';
import { INVITE_STATUS_LABELS } from '@/lib/invite-code';
import { listOwnInvites } from '@/lib/member-invite-service';
import PageHeader from '@/app/components/PageHeader';
import { CopyInviteButton, InviteActionButton } from './InviteButtons';
import styles from './invites.module.scss';

export const metadata = { title: '我的邀请码', robots: { index: false, follow: false } };

export default async function InvitesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await getCurrentUser();
  if (!user) return redirectToLogin('/invites');

  const result = await listOwnInvites(user, (await searchParams).page);
  const messages = {
    membership: <>认证成员资格后可生成邀请码。<Link href="/authentic">认证成员资格</Link></>,
    banned: '禁言期间无法生成邀请码。',
    unknownAge: '无法确认账号的注册时间。',
    tooNew: `注册满 7 天后开放（北京时间 ${ymdhms(result.unlockAt)}）。`,
  };

  return (
    <div className={styles.page}>
      <PageHeader title="我的邀请码" />
      <section className={styles.panel} aria-labelledby="invite-quota">
        <div>
          <h2 id="invite-quota">本周额度</h2>
          <p>{result.reason ? messages[result.reason] : `还可生成 ${result.remaining} 个，每周 ${result.limit} 个。`}</p>
          {!result.reason && <p className={styles.meta}>北京时间 {ymdhms(result.resetsAt)} 刷新，剩余额度不累积。</p>}
          <p className={styles.meta}>每码限用一次，生成后 7 天内有效。过期或撤回均不退额度。</p>
        </div>
        <InviteActionButton mode="issue" endpoint="/api/invites" disabled={result.remaining === 0} />
      </section>

      <section aria-labelledby="invite-history">
        <h2 id="invite-history">生成记录</h2>
        {result.rows.length === 0 ? <p>还没有生成过邀请码。</p> : (
          <ul className={styles.list}>
            {result.rows.map((row) => (
              <li key={row.id} className={styles.panel}>
                <div>
                  <div className={styles.actions}>
                    <code>{row.code}</code>
                    <span>{INVITE_STATUS_LABELS[row.status]}</span>
                  </div>
                  <p className={styles.meta}>到期 {ymdhms(row.expiresAt)}（北京时间）</p>
                </div>
                {row.status === 'active' && (
                  <div className={styles.actions}>
                    <CopyInviteButton code={row.code} />
                    <InviteActionButton mode="revoke" endpoint={`/api/invites/${row.id}`} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {result.pages > 1 && (
          <nav className={styles.actions} aria-label="邀请码分页">
            {result.page > 1 && <Link className="btn btn-secondary" href={`/invites?page=${result.page - 1}`}>上一页</Link>}
            <span>{result.page} / {result.pages}</span>
            {result.page < result.pages && <Link className="btn btn-secondary" href={`/invites?page=${result.page + 1}`}>下一页</Link>}
          </nav>
        )}
      </section>
    </div>
  );
}
