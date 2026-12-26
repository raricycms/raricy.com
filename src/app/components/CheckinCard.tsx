'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ButtonSpinner from '@/app/components/ButtonSpinner';
import { MedalIcon } from '@/app/components/MedalIcon';
import Avatar from '@/app/components/Avatar';
import DailyQuoteModal from '@/app/components/DailyQuoteModal';
import type { LeaderboardEntry } from '@/lib/checkin-service';

// ── 全局 toast（base.js 注入 window.showToast） ──────────────────────────────
function toast(msg: string, type: string) {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { showToast?: (m: string, t: string) => void };
  if (w.showToast) w.showToast(msg, type);
}

type BtnPhase = 'idle' | 'loading' | 'success' | 'done';

interface Props {
  checkedIn: boolean;
  totalCount: number;
  /** 今天已经到手的签到鱼干（服务端读流水给的真值）。 */
  todayFish: number;
  /** 签一次给多少（服务端常量，别在这儿另写一个数）。 */
  rewardFish: number;
  today: string;
  username: string;
}

export default function CheckinCard({
  checkedIn,
  totalCount,
  todayFish,
  rewardFish,
  today,
  username,
}: Props) {
  const router = useRouter();

  const [count, setCount] = useState(totalCount);
  const [fishToday, setFishToday] = useState(todayFish);
  const [countBounce, setCountBounce] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const quoteTrigger = useRef<HTMLButtonElement>(null);

  const [btnPhase, setBtnPhase] = useState<BtnPhase>(checkedIn ? 'done' : 'idle');

  const doneRef = useRef(checkedIn); // 本次会话是否已完成签到
  const busyRef = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      timers.current.forEach(clearTimeout);
    };
  }, []);
  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      if (mounted.current) fn();
    }, ms);
    timers.current.push(t);
  };

  function bounceCount() {
    setCountBounce(false);
    requestAnimationFrame(() => setCountBounce(true));
  }

  // 点击「每日签到」→ 签到 + 到账是一个请求、一个事务（服务端把建记录与发鱼干
  // 一起提交）。成功或「今天已签到」都直接进已签到态 —— 没有第二步要等。
  async function doCheckinFlow() {
    if (doneRef.current || busyRef.current) return;
    busyRef.current = true;
    setBtnPhase('loading');

    try {
      const res = await fetch('/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      });
      const data = await res.json();

      if (data.code === 200) {
        doneRef.current = true;
        toast(data.message || '签到成功！', 'success');
        setBtnPhase('success');
        setQuoteOpen(true);
        later(() => setBtnPhase('done'), 1050);
        if (data.total_count != null) {
          setCount(data.total_count);
          bounceCount();
        }
        if (data.today_fish != null) setFishToday(data.today_fish);
        // 排行榜（服务端组件）与顶栏签到绿点跟着更新
        router.refresh();
        const w = window as unknown as { updateCheckinIndicator?: () => void };
        if (w.updateCheckinIndicator) w.updateCheckinIndicator();
      } else if (data.code === 401) {
        setBtnPhase('idle');
        toast('登录已过期，请重新登录', 'error');
        later(() => {
          window.location.href = '/login';
        }, 1500);
      } else if (data.already_checked) {
        // 今天已签到（另一个标签页签的 / 本页 state 落后）—— 直接进已签到态
        doneRef.current = true;
        setBtnPhase('done');
        if (data.total_count != null) setCount(data.total_count);
        if (data.today_fish != null) setFishToday(data.today_fish);
        toast(data.message || '今天已签到', 'info');
        setQuoteOpen(true);
      } else {
        setBtnPhase('idle');
        toast(data.message || '操作失败，请稍后重试', 'error');
      }
    } catch {
      setBtnPhase('idle');
      toast('网络异常，请稍后重试', 'error');
    } finally {
      busyRef.current = false;
    }
  }

  const done = btnPhase === 'done' || doneRef.current;
  const btnClass =
    'checkin-button' +
    (btnPhase === 'loading' ? ' checkin-button--popping' : '') +
    (btnPhase === 'success' ? ' checkin-button--success' : '') +
    (btnPhase === 'done' ? ' checkin-button--done' : '');
  const btnText =
    btnPhase === 'loading' ? (
      <>
        <ButtonSpinner />
        <span>签到中…</span>
      </>
    ) : btnPhase === 'success' ? (
      ''
    ) : done ? (
      <>
        <span>已签到</span>
        {fishToday > 0 && <span className="checkin-button__reward numeric">+{fishToday}</span>}
      </>
    ) : (
      <>
        <span>每日签到</span>
        <span className="checkin-button__reward numeric">+{rewardFish}</span>
      </>
    );

  return (
    <div className="checkin-card">
      <div className="checkin-card__inner">
        {/* 左侧是一组信息：问候与日期相邻，累计天数作为这组里的主指标。 */}
        <div className="checkin-card__summary">
          <div className="checkin-card__header">
            <span className="checkin-card__greeting">你好，{username}</span>
            <span className="checkin-card__date numeric">{today}</span>
          </div>
          <div className="checkin-stats">
            <div className="checkin-stats__item">
              <div className={'numeric ' + ('checkin-stats__value' + (countBounce ? ' checkin-stats__value--bounce' : ''))}>
                {count}
              </div>
              <div className="checkin-stats__label">累计签到天数</div>
            </div>
          </div>
        </div>

        {/* 今日任务与今日一言：未签到时只有签到一颗；签到后签到按钮退成状态，
            今日一言变成这一块的主操作。 */}
        <div className="checkin-card__task">
          <button
            className={btnClass}
            onClick={doCheckinFlow}
            disabled={done || btnPhase === 'loading' || btnPhase === 'success'}
          >
            <span
              className={
                'checkin-button__particles' +
                (btnPhase === 'success' ? ' checkin-button__particles--active' : '')
              }
            />
            {btnText}
          </button>
          {done && (
            <button ref={quoteTrigger} type="button" className="daily-quote-primary" onClick={() => setQuoteOpen(true)}>
              查看今日一言
            </button>
          )}
        </div>
      </div>

      {quoteOpen && <DailyQuoteModal onClose={() => setQuoteOpen(false)} returnFocus={quoteTrigger} />}
    </div>
  );
}

// ── 排行榜 ──
const RANK_CLASS: Record<number, string> = {
  1: ' checkin-leaderboard__rank--top1',
  2: ' checkin-leaderboard__rank--top2',
  3: ' checkin-leaderboard__rank--top3',
};

function LeaderboardItem({
  entry,
  unit,
  currentUserId,
}: {
  entry: LeaderboardEntry;
  unit: string;
  currentUserId: string;
}) {
  return (
    <div
      className={
        'checkin-leaderboard__item' +
        (entry.userId === currentUserId ? ' checkin-leaderboard__item--self' : '')
      }
    >
      <span className={`checkin-leaderboard__rank numeric${RANK_CLASS[entry.rank] ?? ''}`}>
        {entry.rank >= 1 && entry.rank <= 3 ? (
          <MedalIcon rank={entry.rank as 1 | 2 | 3} />
        ) : (
          `#${entry.rank}`
        )}
      </span>
      <Link className="checkin-leaderboard__user" href={`/u/${entry.userId}`}>
        {/* 此前这里按 `e.avatarPath` 分支 —— 而那一列**永远是 null**（本站没有
          * 头像上传入口），所以排行榜一直显示灰方块占位。那个判据本身也是错的：
          * 磁盘上的遗留头像文件跟这一列毫无关系（读口会自己找到它们）。
          * <Avatar> 走同一条永不 404 的读口，不需要任何分支。 */}
        <Avatar
          userId={entry.userId}
          frameUrl={entry.frameUrl}
          alt=""
          imgClassName="checkin-leaderboard__avatar"
        />
        <span className="checkin-leaderboard__name">{entry.username}</span>
      </Link>
      <span className="checkin-leaderboard__count">
        <span className="numeric">{entry.value}</span> {unit}
      </span>
    </div>
  );
}

/** 默认只露前十；展开显示服务端给的全部（最多 50），不做内部滚动。 */
const LEADERBOARD_VISIBLE = 10;

// 只剩签到天数榜 —— 早先「签到天数榜 / 累计值榜」的双 tab 已随后者一起下线。
export function CheckinLeaderboards({
  countEntries,
  currentUserId,
}: {
  countEntries: LeaderboardEntry[];
  currentUserId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const topToggleRef = useRef<HTMLButtonElement>(null);
  const visible = expanded ? countEntries : countEntries.slice(0, LEADERBOARD_VISIBLE);
  const selfIndex = countEntries.findIndex((e) => e.userId === currentUserId);
  // 前十之外的人，折叠时仍能看到自己的名次；这里只把服务端已经算好的那一行取出来，
  // 不重排、不重算名次。
  const selfOutside = !expanded && selfIndex >= LEADERBOARD_VISIBLE;
  const selfEntry = selfOutside ? countEntries[selfIndex] : null;

  return (
    <section className="checkin-leaderboard" aria-labelledby="checkin-leaderboard-title">
      <div className="checkin-leaderboard__head">
        <h2 className="checkin-leaderboard__title" id="checkin-leaderboard-title">签到天数榜</h2>
        {countEntries.length > LEADERBOARD_VISIBLE && (
          <button
            ref={topToggleRef}
            type="button"
            className="checkin-leaderboard__toggle"
            aria-expanded={expanded}
            aria-controls="checkin-leaderboard-body"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '收起' : <>展开全部 <span className="numeric">{countEntries.length}</span> 人</>}
          </button>
        )}
      </div>

      {countEntries.length === 0 ? (
        <div className="checkin-empty">还没有人签到，快来抢占第一名吧！</div>
      ) : (
        <div id="checkin-leaderboard-body">
          <div className="checkin-leaderboard__list">
            {visible.map((e) => (
              <LeaderboardItem key={e.userId} entry={e} unit="天" currentUserId={currentUserId} />
            ))}
          </div>
          {selfEntry && (
            <div className="checkin-leaderboard__self">
              <p className="checkin-leaderboard__self-label">你的排名</p>
              <LeaderboardItem entry={selfEntry} unit="天" currentUserId={currentUserId} />
            </div>
          )}
        </div>
      )}

      {/* 展开后底部再给一个收起入口：50 人名单不必滚回顶部。 */}
      {expanded && (
        <div className="checkin-leaderboard__foot">
          <button
            type="button"
            className="checkin-leaderboard__toggle"
            aria-expanded={expanded}
            aria-controls="checkin-leaderboard-body"
            onClick={() => {
              setExpanded(false);
              // 收起后这颗底部按钮会被卸载；焦点回到稳定的顶部入口，
              // 否则键盘用户会被丢到 body 上。
              topToggleRef.current?.focus();
            }}
          >
            收起
          </button>
        </div>
      )}
    </section>
  );
}
