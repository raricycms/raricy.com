import Link from 'next/link';
import { History } from 'lucide-react';
import TradeNav from './TradeNav';
import PageHeader from '@/app/components/PageHeader';
import EmptyState from '@/app/components/EmptyState';
import { redirect, forbidden } from 'next/navigation';
import { getCurrentUser, isCoreUser } from '@/lib/auth';
import { isFocusFishTradeBlocked } from '@/lib/focus-mode';
import { loginUrlWithNext } from '@/lib/safe-url';
import { getBalance } from '@/lib/fish-service';
import {
  listOpenPositions,
  listSettledPositions,
  displaySymbol,
  MARKET_FEE_RATE,
  MIN_STAKE_FISH,
  type SettledPositionView,
} from '@/lib/market-service';
// 杠杆档位能不能选，取决于**强平引擎此刻在不在跑**（服务端也会据此拒单，见那里的注释）
import { isLiquidationRunning } from '@/lib/market-liquidator';
// 方向徽标（零依赖模块 —— 页面与服务端共用同一份词表）
import { DIRECTION_BADGES } from '@/lib/market-leverage';
import { getCachedQuotes, getCandles, MARKET_SYMBOLS } from '@/lib/market-price';
import { fmtFish, signedFish } from '@/lib/fish-amount';
import { formatFeeRate } from '@/lib/market-math';
import { formatPrice } from '@/lib/market-chart';
import {
  DEFAULT_INTERVAL,
  candleKey,
  sparkCloses,
  type CandleTuple,
} from '@/lib/market-candles';
import TradePanel, { type QuoteView, type PositionProp } from './TradePanel';

// 鱼干练手盘 —— 投入鱼干买入一个绑定真实加密价格的仓位。
//
// 【档位 core+】与签到、投喂同档。它是**签到之外第二条 core+ 赚取渠道**：赚了凭空
// 加进用户余额、亏了少发给他 —— **没有「系统水池」那一行**，它表现为全站鱼干总量的
// 增减（见 docs/architecture.md §6.3）。
// 没有突破「非核心账号没有鱼干赚取渠道」这条口径 —— 只是把 core+ 的路多开了一条。
//
// 【为什么自己进门而不用 requireCoreUser】回跳地址显式写死 `/fish/trade`：练手盘从
// /fish 面板点进来，直连 / 书签时没有可用的 referer。`access-control.spec` 钉住了这条 next。
// 非 core 一律 forbidden()（与页面、接口同档）；历史持仓/平仓入口已随档位口径恢复 403 删除。
export const dynamic = 'force-dynamic';

export default async function FishTradePage() {
  const user = await getCurrentUser();
  if (!user) redirect(loginUrlWithNext('/fish/trade'));
  if (user.archivedAt) forbidden();
  if (isFocusFishTradeBlocked(user)) forbidden();
  if (!isCoreUser(user)) forbidden();

  const [balance, positions, settled, quoteData, candleEntries] = await Promise.all([
    getBalance(user.id),
    listOpenPositions(user.id),
    // 「最近结清」：take 比显示的多取一条，用来判「还有更多」—— 别把这个上限当全量历史
    listSettledPositions(user.id, SETTLED_PREVIEW + 1),
    getCachedQuotes(),
    // 标的列表是 MARKET_SYMBOLS 的单一真相源，这里不硬编码币名。
    // 每个标的都拉一次（默认周期）顺带把服务端那份 K 线缓存**预热** —— 切标的那一次
    // 于是只走本站一跳，不再打出站请求。
    Promise.all(MARKET_SYMBOLS.map(async (s) => [s, await getCandles(s, DEFAULT_INTERVAL)] as const)),
  ]);

  // 只有**首个标的**的整批 K 线进 payload（1000 根 × 6 项，实测 57,668 字节 ≈ 56KB，
  // 两个标的就是两倍）。
  // 另一个标的的走势线走 sparks（每人 72 个数），切过去时由客户端按需取。
  const first = MARKET_SYMBOLS[0];
  const candleSets: Record<string, CandleTuple[]> = {
    [candleKey(first, DEFAULT_INTERVAL)]: candleEntries.find(([s]) => s === first)?.[1] ?? [],
  };
  const sparks: Record<string, number[]> = Object.fromEntries(
    candleEntries.map(([s, list]) => [s, sparkCloses(list)])
  );

  // 展示用报价。**缺价就是 null** —— 页面显示「—」与「行情暂不可用」，
  // 绝不编一个价出来让人照着按下买入（同 /api/fish/trade/quote 的口径）。
  const quotes: QuoteView[] = MARKET_SYMBOLS.map((s) => {
    const q = quoteData.quotes.find((x) => x.symbol === s);
    return {
      symbol: s,
      display: displaySymbol(s),
      price: q?.price ?? null,
      changePercent: q?.changePercent ?? null,
      stale: q?.stale ?? false,
      // 首屏这一份与轮询拿到的那份要同形（见 TradePanel 的 QuoteView）。同样不渲染。
      source: q?.source ?? 'poll',
    };
  });

  const positionProps: PositionProp[] = positions.map((p) => ({
    id: p.id,
    symbol: p.symbol,
    display: displaySymbol(p.symbol),
    direction: p.direction,
    stake: p.stake,
    entryPrice: p.entryPrice,
    leverage: p.leverage,
    liquidationPrice: p.liquidationPrice,
    openedAt: p.openedAt.toISOString(),
  }));

  return (
    <div className="content-wrapper fish-page">
      <PageHeader title="鱼干练手盘" back={{ href: '/fish', label: '返回账户' }} />
      <TradeNav current="trade" />
      <details className="trade-subtitle">
        <summary>交易规则</summary>
        <p>
          使用小鱼干做多或做空真实行情。杠杆放大盈亏，投入可能全部亏损；不产生欠款。
          平仓手续费为名义本金的 {formatFeeRate(MARKET_FEE_RATE)}，成交时获取实时价格。
        </p>
      </details>

      <TradePanel
        balance={balance}
        positions={positionProps}
        initialQuotes={quotes}
        sparks={sparks}
        candleSets={candleSets}
        feeRate={MARKET_FEE_RATE}
        minStake={MIN_STAKE_FISH}
        leverageEnabled={isLiquidationRunning()}
      />

      <SettledList rows={settled.slice(0, SETTLED_PREVIEW)} hasMore={settled.length > SETTLED_PREVIEW} />
    </div>
  );
}

/** 「最近结清」显示几笔。取数时多取一条判「还有更多」（见上面 listSettledPositions 的调用）。 */
const SETTLED_PREVIEW = 10;

/** 结清时刻。库内是「UTC+8 墙上时间贴 Z」，读它必须走 getUTC*（db-time-guard 规则 5）。 */
function fmtSettledAt(d: Date | null): string {
  if (!d) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/**
 * 「最近结清」—— 平掉 / 爆掉的每一笔逐条列出。
 *
 * 【为什么它必须在页面上】结清之后那笔仓位从上方的「我的持仓」里消失，而流水页**没有它的
 * 条目**（实发为 0 时不写流水）。没有这一块，用户就只剩「仓位没了、账上什么都没留下」。
 *
 * 【口径与统计页一致】盈亏 = 实发 − 投入，来自 `market_positions`（见 listSettledPositions）。
 * ⚠️ **别改成从流水求和** —— 强平与实发为 0 的平仓都不写流水。
 *
 * 【与 /fish/trade/history 的两份渲染是**刻意**的，不要再合并成一张组件】两处的信息
 * 层级不同：这里是「最近 10 笔」的概览行（带方向角标、只在杠杆仓显示倍数、给结清价、
 * 时间只到分钟）；历史页是窄栏里的分页明细（方向用文字恒显示、倍数恒显示、状态用
 * 「平仓」而非「卖出/平空」、不带结清价、时间精确到秒）。把两者抽成一个「字段取并集」
 * 的组件的代价是：概览行为多出用不上的列、历史页被迫改文案。同语义的 **金额/时间
 * 文本**已经抽走（`signedFish` / `ymdhm` / `ymdhms`），剩下的差异是信息架构。
 */
function SettledList({ rows, hasMore }: { rows: SettledPositionView[]; hasMore: boolean }) {
  return (
    <section className="trade-card trade-settled">
      <div className="trade-settled__head">
        <h2 className="trade-settled__title">最近结清</h2>
        <Link href="/fish/trade/history" className="trade-settled__more">
          全部交易记录
        </Link>
      </div>
      {rows.length === 0 ? (
        <EmptyState variant="compact" icon={History} title="还没有已结清的交易" />
      ) : (
        <>
          <ul className="trade-settled__list">
            {rows.map((r) => (
              <li className="trade-settled__row" key={r.id} data-position-id={r.id}>
                <span className="trade-settled__name">{displaySymbol(r.symbol)}</span>
                {/* 方向角标**恒显示**（同持仓行）：1× 空头既没有倍数角标、又没有方向
                    的话，它与一笔无关紧要的 1× 多单长得一模一样。 */}
                <span className={`trade-settled__dir trade-settled__dir--${r.direction}`}>
                  {DIRECTION_BADGES[r.direction]}
                </span>
                {/* 倍数角标只在杠杆仓出现（1 倍是默认档，加个「1×」只是噪音 —— 同持仓行） */}
                {r.leverage > 1 && <span className="trade-settled__lev numeric">{r.leverage}×</span>}
                <span
                  className={`trade-settled__tag${
                    r.status === 'liquidated' ? ' trade-settled__tag--liquidated' : ''
                  }`}
                >
                  {r.status === 'liquidated' ? '爆仓' : r.direction === 'short' ? '平空' : '卖出'}
                </span>
                <span className="trade-settled__meta meta-row numeric">
                  <span>投入 {fmtFish(r.stake)}</span>
                  <span>结清价 {formatPrice(r.exitPrice)}</span>
                  <span>{fmtSettledAt(r.closedAt)}</span>
                </span>
                <span
                  className={`numeric trade-settled__pnl${
                    r.profit == null ? '' : r.profit >= 0 ? ' trade-settled__pnl--up' : ' trade-settled__pnl--down'
                  }`}
                >
                  {r.profit == null ? '—' : signedFish(r.profit)}
                </span>
              </li>
            ))}
          </ul>
          {hasMore && (
            <p className="trade-settled__note numeric">
              只显示最近 {SETTLED_PREVIEW} 笔，更早的已结清记录不在本页。
            </p>
          )}
        </>
      )}
    </section>
  );
}
