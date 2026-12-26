import Link from 'next/link';
import { redirect, forbidden } from 'next/navigation';
import { History } from 'lucide-react';
import { getCurrentUser } from '@/lib/auth';
import { isFocusFishTradeBlocked } from '@/lib/focus-mode';
import { listSettledPositions, settledPositionCount, displaySymbol } from '@/lib/market-service';
import { loginUrlWithNext } from '@/lib/safe-url';
import { fmtFish, signedFish } from '@/lib/fish-amount';
import { ymdhms } from '@/lib/format';
import PageHeader from '@/app/components/PageHeader';
import EmptyState from '@/app/components/EmptyState';
import InlinePendingRegion from '@/app/components/InlinePendingRegion';
import SitePager from '@/app/components/SitePager';
import TradeNav from '../TradeNav';

export const dynamic = 'force-dynamic';
export const metadata = { title: '练手盘交易记录', robots: { index: false, follow: false } };

export default async function TradeHistory({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(loginUrlWithNext('/fish/trade/history'));
  if (user.archivedAt) forbidden();
  if (isFocusFishTradeBlocked(user)) forbidden();

  const sp = await searchParams;
  const page = Math.max(1, parseInt(sp.page || '1', 10) || 1);
  const [rows, total] = await Promise.all([
    listSettledPositions(user.id, 20, (page - 1) * 20),
    settledPositionCount(user.id),
  ]);

  return (
    <div className="content-wrapper fish-page">
      <PageHeader title="练手盘交易记录" back={{ href: '/fish', label: '返回账户' }} />
      <TradeNav current="history" />
      <InlinePendingRegion label="加载交易记录…">
      <section className="trade-card trade-settled">
        {rows.length ? (
          <ul className="trade-settled__list">
            {rows.map((row) => (
              <li className="trade-settled__row" key={row.id} data-position-id={row.id}>
                <span className="trade-settled__name">{displaySymbol(row.symbol)}</span>
                <span className={`trade-settled__dir trade-settled__dir--${row.direction}`}>
                  {row.direction === 'short' ? '做空' : '做多'}
                </span>
                <span className="trade-settled__lev numeric">{row.leverage}×</span>
                <span
                  className={`trade-settled__tag${
                    row.status === 'liquidated' ? ' trade-settled__tag--liquidated' : ''
                  }`}
                >
                  {row.status === 'liquidated' ? '爆仓' : '平仓'}
                </span>
                <span className="trade-settled__meta meta-row numeric">
                  <span>投入 {fmtFish(row.stake)}</span>
                  <time>{ymdhms(row.closedAt)}</time>
                </span>
                <span
                  className={`numeric trade-settled__pnl${
                    row.profit === null
                      ? ''
                      : row.profit >= 0
                        ? ' trade-settled__pnl--up'
                        : ' trade-settled__pnl--down'
                  }`}
                >
                  {row.profit === null ? '—' : signedFish(row.profit)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState variant="compact" icon={History} title="还没有已结清的交易" />
        )}
      </section>
      <SitePager page={page} pages={Math.max(1, Math.ceil(total / 20))} href={(p) => '/fish/trade/history?page=' + p} />
      </InlinePendingRegion>
      <p className="tstats-back-line">
        <Link href="/fish" className="read-btn">
          返回账户
        </Link>
      </p>
    </div>
  );
}
