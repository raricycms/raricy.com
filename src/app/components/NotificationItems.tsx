'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AtSign,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronRight,
  ChevronUp,
  Fish,
  Heart,
  Layers,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Scale,
  ShieldAlert,
  Trash2,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { NotificationDTO } from '@/lib/notification-service';
import { CHAT_NOTIFY_OBJECT_TYPE } from '@/lib/chat-shared';
import Avatar from './Avatar';
import EmptyState from './EmptyState';
import InlinePendingRegion from './InlinePendingRegion';
import { confirmDialog } from './confirm';
import { showToast } from './toast';

// ─────────────────────────────────────────────────────────────────────────────
// 通知中心（DESIGN.md §6.6 · 完整双向可打断动效版）
//
// 动效物理准则：
//   1. 高度缓存仅增量测量新卡片 ID，绝不触碰已挂载卡片的 transition；
//   2. 整天显隐由 .nday-shell 单轨 grid-template-rows: 1fr ↔ 0fr 驱动，
//      隐藏时保留 .ndeck 上一次非零高度，避免内外双重收缩扭曲缓动曲线；
//   3. 3 层纸面折叠时，前 3 张真实纸面整齐错峰折扇收拢（0/30/60ms），
//      第 4 张起的超量背景卡原地轻收一小段并柔和淡出，杜绝跨屏高速拖影；
//   4. 混合天点击「收起已读」时，若已读卡需跨越大段未读区（> 320px），
//      采取原地轻柔淡隐 + 未读卡平滑上浮补位，杜绝穿越未读卡穿模；
//   5. 「标为已读」「全部已读」「全部 ↔ 未读」全线 0ms 乐观启动动效（失败回滚）。
// ─────────────────────────────────────────────────────────────────────────────

type NotificationTone =
  | 'like'
  | 'comment'
  | 'mention'
  | 'feed'
  | 'appeal'
  | 'warning'
  | 'system'
  | 'default';

interface NotificationVisual {
  icon: LucideIcon;
  tone: NotificationTone;
}

function visualForAction(action: string): NotificationVisual {
  switch (action) {
    case '文章点赞':
      return { icon: Heart, tone: 'like' };
    case '评论回复':
    case '文章评论':
      return { icon: MessageCircle, tone: 'comment' };
    case '评论提及':
    case '讨论提及':
      return { icon: AtSign, tone: 'mention' };
    case '文章投喂':
      return { icon: Fish, tone: 'feed' };
    case '申诉提交':
    case '申诉结果':
      return { icon: Scale, tone: 'appeal' };
    case '禁言通知':
    case '解除禁言':
    case '强制下线':
    case '文章删除':
    case '图片删除':
    case '音频删除':
      return { icon: ShieldAlert, tone: 'warning' };
    case '系统公告':
    case '功能更新':
    case '维护通知':
    case '活动通知':
    case '栏目发文提醒':
    case '用户提醒':
      return { icon: Megaphone, tone: 'system' };
    default:
      return { icon: Bell, tone: 'default' };
  }
}

const ANONYMOUS_ACTOR_ACTIONS = new Set(['评论回复', '文章评论', '评论提及']);

interface Destination {
  href: string;
  label: string;
  kind: 'blog' | 'chat' | 'audit';
}

function destinationFor(n: NotificationDTO): Destination | null {
  if (!n.object.id) return null;
  if (n.object.type === 'blog') {
    if (n.action === '文章删除') return null;
    return { href: `/blog/${n.object.id}`, label: '查看文章', kind: 'blog' };
  }
  if (n.object.type === CHAT_NOTIFY_OBJECT_TYPE) {
    return {
      href: `/chat?channel=${encodeURIComponent(n.object.id)}`,
      label: '查看讨论',
      kind: 'chat',
    };
  }
  if (n.object.type === 'admin_action_log') {
    return { href: `/audit/${n.object.id}`, label: '操作日志', kind: 'audit' };
  }
  return null;
}

function fmtTime(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const p = (v: number) => String(v).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function machineTime(ts: string | null): string | undefined {
  if (!ts) return undefined;
  return ts.replace(/Z$/, '+08:00');
}

const WEEKDAYS = '日一二三四五六';

function dayKeyOf(ts: string | null): string {
  return ts ? ts.slice(0, 10) : 'unknown';
}

function dayLabel(key: string, todayKey: string, yesterdayKey: string): string {
  if (key === 'unknown') return '更早';
  if (key === todayKey) return '今天';
  if (key === yesterdayKey) return '昨天';
  const [y, m, d] = key.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(`${key}T00:00:00Z`).getUTCDay()];
  return y === Number(todayKey.slice(0, 4))
    ? `${m}月${d}日 周${weekday}`
    : `${y}年${m}月${d}日`;
}

// 格式塔接近律 5 档几何常量
const GAP = 12;          // 同组卡 ↔ 卡
const SUBGROUP_GAP = 24; // 未读区 ↔ 已读区
const READ_SEP_HEIGHT = 38; // 30px 子标题 + 8px 标卡间距
const PEEK_2 = 11;       // 第 2 层叠纸露边
const PEEK_3 = 21;       // 第 3 层叠纸露边
const MAX_FLY_DIST = 340; // 超过此距离的跨区收敛改走就地轻隐，避免穿越多张卡穿模

type LayoutReason = 'init' | 'expand' | 'collapse' | 'mark' | 'delete' | 'filter' | 'resize';

interface LocalItem extends NotificationDTO {
  /** 本条已归入已读叠层池（初始已读为 true；单点「标为已读」保持 false 留在原地，收起已读 / 全部已读变 true）。 */
  inReadPool: boolean;
  /** 已被用户删除，停留在 DOM 中播放退场动画。 */
  deleted?: boolean;
  /** 服务端切换筛选时新补进的条目，触发柔和淡入。 */
  freshlyMerged?: boolean;
}

interface DayGroup {
  key: string;
  label: string;
  allItems: LocalItem[];
  visibleItems: LocalItem[];
}

function buildInitialItems(initial: NotificationDTO[]): LocalItem[] {
  return initial.map((n) => ({ ...n, inReadPool: n.read, deleted: false }));
}

function buildDayOrder(items: LocalItem[], todayKey: string, yesterdayKey: string) {
  const seen = new Set<string>();
  const order: { key: string; label: string }[] = [];
  for (const n of items) {
    const key = dayKeyOf(n.timestamp);
    if (!seen.has(key)) {
      seen.add(key);
      order.push({ key, label: dayLabel(key, todayKey, yesterdayKey) });
    }
  }
  return order;
}

function buildInitialDayStacked(
  items: LocalItem[],
  filter: 'all' | 'unread'
): Record<string, boolean> {
  const stacked: Record<string, boolean> = {};
  if (filter === 'unread') return stacked;
  const byDay = new Map<string, LocalItem[]>();
  for (const n of items) {
    if (n.deleted) continue;
    const k = dayKeyOf(n.timestamp);
    const arr = byDay.get(k);
    if (arr) arr.push(n);
    else byDay.set(k, [n]);
  }
  for (const [k, list] of byDay) {
    stacked[k] = list.length >= 2 && list.every((x) => x.read);
  }
  return stacked;
}

interface CardSlotLayout {
  y: number;
  h: number;
  scaleX: number;
  opacity: number;
  z: number;
  stagger: number;
  /** 远距离跨区收敛时走瞬移到位 + 柔和淡入，不穿越中间卡片 */
  noMoveTransition?: boolean;
  role: '' | 'is-stack-front' | 'is-stack-2' | 'is-stack-3' | 'is-stack-hidden' | 'is-gone';
  stackAction: '' | 'expand-day' | 'expand-read';
  stackGroup: '' | 'day' | 'read';
  pillText: string;
  pillUnread: boolean;
}

interface DayDeckProps {
  group: DayGroup;
  activeFilter: 'all' | 'unread';
  isStacked: boolean;
  isReadExpanded: boolean;
  reason: LayoutReason;
  busy: string | null;
  onToggleDayStack: (dayKey: string) => void;
  onExpandDay: (dayKey: string) => void;
  onExpandRead: (dayKey: string) => void;
  onFoldRead: (dayKey: string) => void;
  onMarkOne: (id: string) => void;
  onDeleteOne: (id: string) => void;
  onOpenCard: (n: LocalItem, dest: Destination) => void;
}

function DayDeck({
  group,
  activeFilter,
  isStacked,
  isReadExpanded,
  reason,
  busy,
  onToggleDayStack,
  onExpandDay,
  onExpandRead,
  onFoldRead,
  onMarkOne,
  onDeleteOne,
  onOpenCard,
}: DayDeckProps) {
  const deckRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const prevYRef = useRef<Map<string, number>>(new Map());
  const lastDeckHeightRef = useRef<number>(0);
  const heightsRef = useRef<Record<string, number>>({});
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [measured, setMeasured] = useState(false);
  const [readyToAnimate, setReadyToAnimate] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [hoverGroup, setHoverGroup] = useState<'' | 'day' | 'read'>('');

  // 首帧测量并绘制到位后，在两帧后自动解除 .is-instant，确保刚进页面悬停叠层即刻有平滑过渡
  useEffect(() => {
    if (!measured) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setReadyToAnimate(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [measured]);

  const allIdsKey = group.allItems.map((x) => x.id).join(',');

  // 增量测量：只测尚未记录高度的新卡片，绝不触碰已有卡片的 transition
  useLayoutEffect(() => {
    let changed = false;
    const next = { ...heightsRef.current };
    for (const item of group.allItems) {
      if (next[item.id] !== undefined) continue;
      const el = cardRefs.current.get(item.id);
      if (!el) continue;
      const prevH = el.style.height;
      const prevT = el.style.transition;
      el.style.transition = 'none';
      el.style.height = 'auto';
      next[item.id] = el.offsetHeight;
      el.style.height = prevH;
      void el.offsetHeight;
      el.style.transition = prevT;
      changed = true;
    }
    if (changed || !measured) {
      heightsRef.current = next;
      setHeights(next);
      setMeasured(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allIdsKey]);

  // 容器宽度变化（视口缩放）时全量重测
  useEffect(() => {
    const deck = deckRef.current;
    if (!deck || typeof ResizeObserver === 'undefined') return;
    let prevW = deck.clientWidth;
    let rafId = 0;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? prevW;
      if (Math.abs(w - prevW) <= 1) return;
      prevW = w;
      const next: Record<string, number> = {};
      for (const [id, el] of cardRefs.current) {
        const prevH = el.style.height;
        const prevT = el.style.transition;
        el.style.transition = 'none';
        el.style.height = 'auto';
        next[id] = el.offsetHeight;
        el.style.height = prevH;
        void el.offsetHeight;
        el.style.transition = prevT;
      }
      heightsRef.current = next;
      setResizing(true);
      setHeights(next);
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => setResizing(false));
    });
    ro.observe(deck);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const vis = group.visibleItems;
  const isEmpty = vis.length === 0;
  const stacked = activeFilter === 'all' && vis.length >= 2 && isStacked;

  // 计算每张持久卡的目标几何与角色
  const computed = useMemo(() => {
    const slots = new Map<string, CardSlotLayout>();
    let deckHeight = lastDeckHeightRef.current;
    let showReadSep = false;
    let readSepY = 0;
    let readPoolCount = 0;
    let showFoldReadBtn = false;
    let totalReadCount = 0;

    if (!measured) {
      return { slots, deckHeight: 0, showReadSep, readSepY, readPoolCount, showFoldReadBtn, totalReadCount };
    }

    const hOf = (id: string) => heights[id] || 136;
    const visIds = new Set(vis.map((x) => x.id));

    // 不在当前可见集中的持久卡（删除或筛选隐藏）：保留上次 y 原地柔和淡出
    for (const n of group.allItems) {
      if (visIds.has(n.id)) continue;
      const prevY = prevYRef.current.get(n.id) ?? 0;
      slots.set(n.id, {
        y: Math.max(0, prevY - 6),
        h: hOf(n.id),
        scaleX: 0.975,
        opacity: 0,
        z: 1,
        stagger: 0,
        role: 'is-gone',
        stackAction: '',
        stackGroup: '',
        pillText: '',
        pillUnread: false,
      });
    }

    // 整天归零时，保留 .ndeck 上次非零高度，只让外层 .nday-shell 执行纯粹单轨 1fr ↔ 0fr 折叠！
    if (vis.length === 0) {
      return {
        slots,
        deckHeight: lastDeckHeightRef.current,
        showReadSep: false,
        readSepY: 0,
        readPoolCount: 0,
        showFoldReadBtn: false,
        totalReadCount: 0,
      };
    }

    if (stacked) {
      const h0 = hOf(vis[0].id);
      const unreadInDay = vis.filter((x) => !x.read).length;
      const moreCount = vis.length - 1;

      vis.forEach((n, idx) => {
        const prevY = prevYRef.current.get(n.id);
        if (idx === 0) {
          slots.set(n.id, {
            y: 0,
            h: h0,
            scaleX: 1,
            opacity: 1,
            z: 40,
            stagger: 0,
            role: 'is-stack-front',
            stackAction: 'expand-day',
            stackGroup: 'day',
            pillText: unreadInDay ? `${unreadInDay} 未读，还有 ${moreCount} 条` : `还有 ${moreCount} 条`,
            pillUnread: unreadInDay > 0,
          });
        } else if (idx === 1) {
          slots.set(n.id, {
            y: PEEK_2,
            h: h0,
            scaleX: 0.955,
            opacity: 1,
            z: 30,
            stagger: reason === 'collapse' ? 28 : 0,
            role: 'is-stack-2',
            stackAction: '',
            stackGroup: 'day',
            pillText: '',
            pillUnread: false,
          });
        } else if (idx === 2) {
          slots.set(n.id, {
            y: PEEK_3,
            h: h0,
            scaleX: 0.91,
            opacity: 0.96,
            z: 20,
            stagger: reason === 'collapse' ? 56 : 0,
            role: 'is-stack-3',
            stackAction: '',
            stackGroup: 'day',
            pillText: '',
            pillUnread: false,
          });
        } else {
          // 超量背景卡（第 4 张起）：收回时只轻收一小段即淡出，绝不跨屏 1800px 狂奔制造拖影
          const tuckedY =
            reason === 'collapse' && prevY !== undefined && prevY > PEEK_3 + 120
              ? Math.min(prevY - 36, PEEK_3 + 140)
              : PEEK_3;
          slots.set(n.id, {
            y: tuckedY,
            h: h0,
            scaleX: 0.91,
            opacity: 0,
            z: 10,
            stagger: 0,
            role: 'is-stack-hidden',
            stackAction: '',
            stackGroup: 'day',
            pillText: '',
            pillUnread: false,
          });
        }
      });

      deckHeight = h0 + (vis.length === 2 ? PEEK_2 : PEEK_3);
    } else {
      const topList = activeFilter === 'unread' ? vis : vis.filter((x) => !x.read || !x.inReadPool);
      const poolList = activeFilter === 'unread' ? [] : vis.filter((x) => x.read && x.inReadPool);
      const newlyReadCount = topList.filter((x) => x.read).length;
      const totalReadInDay = vis.filter((x) => x.read).length;

      showFoldReadBtn = activeFilter === 'all' && newlyReadCount > 0 && totalReadInDay >= 2;
      totalReadCount = totalReadInDay;
      readPoolCount = poolList.length;

      const hasPoolStack = topList.length > 0 && poolList.length >= 2;
      const foldPool = hasPoolStack && !isReadExpanded;

      let cursor = 0;
      topList.forEach((n, idx) => {
        const h = hOf(n.id);
        const stagger = reason === 'expand' ? Math.min(idx * 26, 78) : 0;
        slots.set(n.id, {
          y: cursor,
          h,
          scaleX: 1,
          opacity: 1,
          z: Math.max(10, 45 - idx),
          stagger,
          role: '',
          stackAction: '',
          stackGroup: '',
          pillText: '',
          pillUnread: false,
        });
        cursor += h + GAP;
      });

      if (foldPool) {
        if (topList.length > 0) cursor += SUBGROUP_GAP - GAP;
        readSepY = cursor;
        const baseY = cursor;
        const hr0 = hOf(poolList[0].id);

        poolList.forEach((n, idx) => {
          const prevY = prevYRef.current.get(n.id);
          const farJump =
            reason === 'collapse' && prevY !== undefined && Math.abs(baseY - prevY) > MAX_FLY_DIST;

          if (idx === 0) {
            slots.set(n.id, {
              y: baseY,
              h: hr0,
              scaleX: 1,
              opacity: 1,
              z: 35,
              stagger: 0,
              noMoveTransition: farJump,
              role: 'is-stack-front',
              stackAction: 'expand-read',
              stackGroup: 'read',
              pillText: `已读 ${poolList.length} 条`,
              pillUnread: false,
            });
          } else if (idx === 1) {
            slots.set(n.id, {
              y: baseY + PEEK_2,
              h: hr0,
              scaleX: 0.955,
              opacity: 1,
              z: 25,
              stagger: reason === 'collapse' && !farJump ? 28 : 0,
              noMoveTransition: farJump,
              role: 'is-stack-2',
              stackAction: '',
              stackGroup: 'read',
              pillText: '',
              pillUnread: false,
            });
          } else if (idx === 2) {
            slots.set(n.id, {
              y: baseY + PEEK_3,
              h: hr0,
              scaleX: 0.91,
              opacity: 0.96,
              z: 15,
              stagger: reason === 'collapse' && !farJump ? 56 : 0,
              noMoveTransition: farJump,
              role: 'is-stack-3',
              stackAction: '',
              stackGroup: 'read',
              pillText: '',
              pillUnread: false,
            });
          } else {
            const tuckedY =
              reason === 'collapse' && prevY !== undefined && prevY > baseY + PEEK_3 + 120
                ? Math.min(prevY - 36, baseY + PEEK_3 + 140)
                : baseY + PEEK_3;
            slots.set(n.id, {
              y: tuckedY,
              h: hr0,
              scaleX: 0.91,
              opacity: 0,
              z: 5,
              stagger: 0,
              noMoveTransition: farJump,
              role: 'is-stack-hidden',
              stackAction: '',
              stackGroup: 'read',
              pillText: '',
              pillUnread: false,
            });
          }
        });
        deckHeight = baseY + hr0 + (poolList.length === 2 ? PEEK_2 : PEEK_3);
      } else {
        if (hasPoolStack) {
          cursor += SUBGROUP_GAP - GAP;
          showReadSep = true;
          readSepY = cursor;
          cursor += READ_SEP_HEIGHT;
        }
        poolList.forEach((n, idx) => {
          const h = hOf(n.id);
          const stagger = reason === 'expand' ? Math.min(idx * 28, 84) : 0;
          slots.set(n.id, {
            y: cursor,
            h,
            scaleX: 1,
            opacity: 1,
            z: Math.max(5, 30 - idx),
            stagger,
            role: '',
            stackAction: '',
            stackGroup: '',
            pillText: '',
            pillUnread: false,
          });
          cursor += h + GAP;
        });
        deckHeight = Math.max(0, cursor - GAP);
      }
    }

    return { slots, deckHeight, showReadSep, readSepY, readPoolCount, showFoldReadBtn, totalReadCount };
  }, [group.allItems, vis, heights, measured, stacked, activeFilter, isReadExpanded, reason]);

  // 提交渲染后更新上一帧坐标与高度缓存（避免在 render 期间修改 ref 导致 StrictMode 偏差）
  useLayoutEffect(() => {
    if (!measured) return;
    if (vis.length > 0 && computed.deckHeight > 0) {
      lastDeckHeightRef.current = computed.deckHeight;
    }
    for (const [id, slot] of computed.slots) {
      if (slot.role !== 'is-gone') {
        prevYRef.current.set(id, slot.y);
      }
    }
  }, [measured, vis.length, computed]);

  const canToggleDay = activeFilter === 'all' && vis.length >= 2;
  const instant = !measured || !readyToAnimate || resizing;

  return (
    <section
      className={`nday-shell${isEmpty ? ' is-hidden' : ''}${instant ? ' is-instant' : ''}`}
      aria-label={group.label}
      aria-hidden={isEmpty || undefined}
    >
      <div className="nday-shell__inner">
        <div className="nday__head">
          <button
            type="button"
            className={`nday__trigger${stacked ? ' is-stacked' : ''}`}
            disabled={!canToggleDay}
            tabIndex={isEmpty ? -1 : 0}
            aria-expanded={canToggleDay ? !stacked : undefined}
            onClick={() => {
              setHoverGroup('');
              onToggleDayStack(group.key);
            }}
          >
            <span>{group.label}</span>
            <span className="nday__count numeric">{vis.length}</span>
            {canToggleDay && <ChevronUp className="nday__chev" size={14} strokeWidth={2} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className={`btn btn-secondary nday__fold-btn${computed.showFoldReadBtn ? ' is-visible' : ''}`}
            tabIndex={computed.showFoldReadBtn && !isEmpty ? 0 : -1}
            aria-hidden={!computed.showFoldReadBtn || undefined}
            onClick={() => {
              if (!computed.showFoldReadBtn) return;
              setHoverGroup('');
              onFoldRead(group.key);
            }}
          >
            <ChevronUp size={14} strokeWidth={2} aria-hidden="true" />
            <span>收起已读</span>
            <span className="nday__fold-count numeric">{computed.totalReadCount}</span>
          </button>
        </div>

        <div
          ref={deckRef}
          className={`ndeck${measured ? ' is-positioned' : ''}${instant ? ' is-instant' : ''}${
            hoverGroup === 'day' ? ' is-hover-day' : hoverGroup === 'read' ? ' is-hover-read' : ''
          }`}
          style={measured ? { height: `${computed.deckHeight}px` } : undefined}
        >
          {measured && (
            <div
              className={`nread-sep${computed.showReadSep ? '' : ' is-hidden'}`}
              style={{ transform: `translate3d(0, ${computed.readSepY}px, 0)` }}
              aria-hidden={!computed.showReadSep}
            >
              <button
                type="button"
                className="nday__trigger"
                tabIndex={computed.showReadSep && !isEmpty ? 0 : -1}
                onClick={() => {
                  setHoverGroup('');
                  onFoldRead(group.key);
                }}
              >
                <span>已读</span>
                <span className="nday__count numeric">{computed.readPoolCount}</span>
                <ChevronUp className="nday__chev" size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          )}

          {group.allItems.map((n) => {
            const visual = visualForAction(n.action);
            const TypeIcon = visual.icon;
            const dest = destinationFor(n);
            const isAnon = !n.actor.id && ANONYMOUS_ACTOR_ACTIONS.has(n.action);
            const isSystem = !n.actor.id && !isAnon;
            const slot = computed.slots.get(n.id);
            const role = slot?.role ?? '';
            const isFront = role === 'is-stack-front';
            const isGone = role === 'is-gone' || !!n.deleted || (activeFilter === 'unread' && n.read);
            const isBack = role === 'is-stack-2' || role === 'is-stack-3' || role === 'is-stack-hidden';
            const interactiveDisabled = isFront || isBack || isGone;

            const cardStyle: CSSProperties | undefined =
              measured && slot
                ? ({
                    '--ty': `${slot.y}px`,
                    '--sx': String(slot.scaleX),
                    '--stagger': `${slot.stagger}ms`,
                    height: `${slot.h}px`,
                    zIndex: slot.z,
                    opacity: slot.opacity,
                    pointerEvents: slot.opacity === 0 ? 'none' : undefined,
                  } as CSSProperties)
                : undefined;

            const actorName = n.actor.id
              ? n.actor.username || '用户'
              : isAnon
                ? '匿名读者'
                : '系统';

            const CtxIcon =
              dest?.kind === 'chat' ? MessageSquare : dest?.kind === 'audit' ? Scale : BookOpen;

            return (
              <article
                key={n.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(n.id, el);
                  else cardRefs.current.delete(n.id);
                }}
                className={`${isGone ? '' : 'notification-card '}ncard${n.read ? ' ncard--read' : ' unread ncard--unread'}${
                  dest ? ' ncard--link' : ''
                }${role ? ` ${role}` : ''}${slot?.noMoveTransition ? ' ncard--snap' : ''}${
                  n.freshlyMerged ? ' ncard--fresh' : ''
                }`}
                data-id={n.id}
                data-stack-group={slot?.stackGroup || undefined}
                aria-busy={busy === n.id || undefined}
                aria-hidden={isBack || isGone || undefined}
                style={cardStyle}
                onMouseEnter={() => {
                  if (isFront && slot?.stackGroup) setHoverGroup(slot.stackGroup);
                }}
                onMouseLeave={() => {
                  if (isFront) setHoverGroup('');
                }}
                onClick={() => {
                  if (isGone) return;
                  if (slot?.stackAction === 'expand-day') {
                    setHoverGroup('');
                    onExpandDay(group.key);
                    return;
                  }
                  if (slot?.stackAction === 'expand-read') {
                    setHoverGroup('');
                    onExpandRead(group.key);
                    return;
                  }
                  if (dest) {
                    onOpenCard(n, dest);
                  }
                }}
              >
                <div className="ncard__av-wrap ncard__inner">
                  {n.actor.id ? (
                    <>
                      <Link
                        href={`/u/${n.actor.id}`}
                        className="ncard__av-link"
                        tabIndex={interactiveDisabled ? -1 : 0}
                        data-no-progress={interactiveDisabled ? 'true' : undefined}
                        aria-label={actorName}
                        onClick={(e) => {
                          if (interactiveDisabled) {
                            e.preventDefault();
                            return;
                          }
                          e.stopPropagation();
                        }}
                      >
                        <Avatar
                          userId={n.actor.id}
                          frameUrl={n.actor.frameUrl}
                          alt={actorName}
                          className="ncard__avatar"
                        />
                      </Link>
                      <span
                        className={`ncard__badge ncard__badge--${visual.tone}`}
                        aria-hidden="true"
                      >
                        <TypeIcon size={11} strokeWidth={2.2} />
                      </span>
                    </>
                  ) : isSystem ? (
                    <span
                      className={`ncard__av-sys ncard__av-sys--${visual.tone}`}
                      aria-hidden="true"
                    >
                      <TypeIcon size={18} strokeWidth={1.75} />
                    </span>
                  ) : (
                    <>
                      <span className="ncard__av-anon" aria-hidden="true">
                        <UserRound size={18} strokeWidth={1.75} />
                      </span>
                      <span
                        className={`ncard__badge ncard__badge--${visual.tone}`}
                        aria-hidden="true"
                      >
                        <TypeIcon size={11} strokeWidth={2.2} />
                      </span>
                    </>
                  )}
                </div>

                <div className="ncard__col ncard__inner">
                  <div className="ncard__top">
                    <div className="ncard__actor">
                      <span className="ncard__who-wrap">
                        <span className="ncard__dot" aria-hidden="true" />
                        {n.actor.id ? (
                          <Link
                            href={`/u/${n.actor.id}`}
                            className="ncard__who ncard__who--link"
                            tabIndex={interactiveDisabled ? -1 : 0}
                            data-no-progress={interactiveDisabled ? 'true' : undefined}
                            onClick={(e) => {
                              if (interactiveDisabled) {
                                e.preventDefault();
                                return;
                              }
                              e.stopPropagation();
                            }}
                          >
                            {actorName}
                          </Link>
                        ) : (
                          <span className="ncard__who">{actorName}</span>
                        )}
                      </span>
                      <span className="ncard__verb">{n.action}</span>
                    </div>

                    {n.timestamp && (
                      <div className="ncard__top-right">
                        <time
                          className="ncard__time numeric"
                          dateTime={machineTime(n.timestamp)}
                        >
                          {fmtTime(n.timestamp)}
                        </time>
                      </div>
                    )}
                  </div>

                  {n.detail && <p className="ncard__body">{n.detail}</p>}

                  <div className="ncard__foot">
                    {dest ? (
                      <Link
                        href={dest.href}
                        className="ncard__ctx"
                        tabIndex={interactiveDisabled ? -1 : 0}
                        data-no-progress={interactiveDisabled ? 'true' : undefined}
                        onClick={(e) => {
                          if (interactiveDisabled) {
                            e.preventDefault();
                            return;
                          }
                          e.stopPropagation();
                          if (!n.read) {
                            e.preventDefault();
                            onOpenCard(n, dest);
                          }
                        }}
                      >
                        <CtxIcon size={12} strokeWidth={1.9} aria-hidden="true" />
                        <span>{dest.label}</span>
                      </Link>
                    ) : (
                      <span />
                    )}

                    <div className="ncard__foot-right">
                      <span
                        className={`ncard__stack-pill numeric${slot?.pillUnread ? ' has-unread' : ''}`}
                        aria-hidden={!isFront}
                      >
                        {slot?.pillText ? (
                          <>
                            <Layers size={12} strokeWidth={2} aria-hidden="true" />
                            <span>{slot.pillText}</span>
                          </>
                        ) : null}
                      </span>

                      <div className="ncard__ops">
                        <button
                          type="button"
                          className="ncard__mark-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMarkOne(n.id);
                          }}
                          disabled={busy !== null || n.read || isGone}
                          tabIndex={n.read || interactiveDisabled ? -1 : 0}
                          aria-hidden={n.read || undefined}
                          aria-label="标为已读"
                        >
                          <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                          <span>标为已读</span>
                        </button>
                        <button
                          type="button"
                          className="ncard__icon-btn ncard__icon-btn--danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteOne(n.id);
                          }}
                          disabled={busy !== null || isGone}
                          tabIndex={interactiveDisabled ? -1 : 0}
                          aria-label="删除通知"
                          data-tooltip="删除"
                        >
                          <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        {dest && (
                          <span className="ncard__mobile-go" aria-hidden="true">
                            <ChevronRight size={15} strokeWidth={2} />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

interface Props {
  initial: NotificationDTO[];
  filter: 'all' | 'unread';
  page: number;
  initialAllTotal: number;
  initialUnread: number;
  today: string;
}

export default function NotificationItems({
  initial,
  filter,
  page,
  initialAllTotal,
  initialUnread,
  today,
}: Props) {
  const router = useRouter();
  const yesterday = useMemo(() => {
    const ms = new Date(`${today}T00:00:00.000Z`).getTime() - 86_400_000;
    return new Date(ms).toISOString().slice(0, 10);
  }, [today]);

  const [trackedPage, setTrackedPage] = useState(page);
  const [trackedFilter, setTrackedFilter] = useState(filter);
  const [activeFilter, setActiveFilter] = useState<'all' | 'unread'>(filter);
  const [items, setItems] = useState<LocalItem[]>(() => buildInitialItems(initial));
  const [dayOrder, setDayOrder] = useState<{ key: string; label: string }[]>(() =>
    buildDayOrder(buildInitialItems(initial), today, yesterday)
  );
  const [allTotal, setAllTotal] = useState(initialAllTotal);
  const [unread, setUnread] = useState(initialUnread);
  const [busy, setBusy] = useState<string | null>(null);
  const [dayStacked, setDayStacked] = useState<Record<string, boolean>>(() =>
    buildInitialDayStacked(buildInitialItems(initial), filter)
  );
  const [readExpanded, setReadExpanded] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState<LayoutReason>('init');

  // 翻页（page 变化）：瞬时切换至新一页
  if (trackedPage !== page) {
    const nextItems = buildInitialItems(initial);
    setTrackedPage(page);
    setTrackedFilter(filter);
    setActiveFilter(filter);
    setItems(nextItems);
    setDayOrder(buildDayOrder(nextItems, today, yesterday));
    setAllTotal(initialAllTotal);
    setUnread(initialUnread);
    setDayStacked(buildInitialDayStacked(nextItems, filter));
    setReadExpanded({});
    setReason('init');
  } else if (trackedFilter !== filter) {
    // 服务端筛选路由抵达：保留现有 DOM 中的卡片与过渡，无损合并新补进的条目
    setTrackedFilter(filter);
    setActiveFilter(filter);
    setAllTotal(initialAllTotal);
    setUnread(initialUnread);
    setReason('filter');

    const prevMap = new Map(items.map((x) => [x.id, x]));
    const serverIds = new Set(initial.map((x) => x.id));
    const merged: LocalItem[] = [];

    for (const srv of initial) {
      const existing = prevMap.get(srv.id);
      merged.push(
        existing
          ? { ...srv, inReadPool: srv.read ? existing.inReadPool : false, deleted: false, freshlyMerged: false }
          : { ...srv, inReadPool: srv.read, deleted: false, freshlyMerged: true }
      );
    }
    if (filter === 'unread') {
      for (const old of items) {
        if (!old.deleted && !serverIds.has(old.id)) {
          merged.push({ ...old, freshlyMerged: false });
        }
      }
    }
    merged.sort((a, b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? ''));

    const daySet = new Set(dayOrder.map((d) => d.key));
    const nextOrder = [...dayOrder];
    for (const n of merged) {
      const k = dayKeyOf(n.timestamp);
      if (!daySet.has(k)) {
        daySet.add(k);
        nextOrder.push({ key: k, label: dayLabel(k, today, yesterday) });
      }
    }
    nextOrder.sort((a, b) => {
      if (a.key === 'unknown') return 1;
      if (b.key === 'unknown') return -1;
      return b.key.localeCompare(a.key);
    });

    setItems(merged);
    setDayOrder(nextOrder);

    if (filter === 'all') {
      const initStacked = buildInitialDayStacked(merged, 'all');
      setDayStacked((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(initStacked)) {
          if (next[k] === undefined) next[k] = v;
        }
        return next;
      });
    }
  }

  // 吸顶白胶囊检测
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const updateStuck = () => {
      const top = sentinel.getBoundingClientRect().top;
      setStuck(top <= 74);
    };
    updateStuck();
    window.addEventListener('scroll', updateStuck, { passive: true });
    window.addEventListener('resize', updateStuck, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateStuck);
      window.removeEventListener('resize', updateStuck);
    };
  }, []);

  const unreadOnly = activeFilter === 'unread';
  const readTotal = Math.max(0, allTotal - unread);

  const groups = useMemo<DayGroup[]>(() => {
    const allMap = new Map<string, LocalItem[]>();
    const visMap = new Map<string, LocalItem[]>();
    for (const n of items) {
      const key = dayKeyOf(n.timestamp);
      const a = allMap.get(key);
      if (a) a.push(n);
      else allMap.set(key, [n]);

      if (!n.deleted && (!unreadOnly || !n.read)) {
        const v = visMap.get(key);
        if (v) v.push(n);
        else visMap.set(key, [n]);
      }
    }
    return dayOrder.map((d) => ({
      key: d.key,
      label: d.label,
      allItems: allMap.get(d.key) ?? [],
      visibleItems: visMap.get(d.key) ?? [],
    }));
  }, [items, dayOrder, unreadOnly]);

  const totalVisibleCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.visibleItems.length, 0),
    [groups]
  );

  const handleSwitchFilter = useCallback(
    (next: 'all' | 'unread', e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (next === activeFilter) return;
      setReason('filter');
      setActiveFilter(next);
      router.push(next === 'unread' ? '/notifications?filter=unread' : '/notifications', {
        scroll: false,
      });
    },
    [activeFilter, router]
  );

  const handleToggleDayStack = useCallback((dayKey: string) => {
    setDayStacked((prev) => {
      const next = !prev[dayKey];
      setReason(next ? 'collapse' : 'expand');
      return { ...prev, [dayKey]: next };
    });
  }, []);

  const handleExpandDay = useCallback((dayKey: string) => {
    setReason('expand');
    setDayStacked((prev) => ({ ...prev, [dayKey]: false }));
  }, []);

  const handleExpandRead = useCallback((dayKey: string) => {
    setReason('expand');
    setReadExpanded((prev) => ({ ...prev, [dayKey]: true }));
  }, []);

  const handleFoldRead = useCallback(
    (dayKey: string) => {
      const nextItems = items.map((x) => {
        if (!x.deleted && dayKeyOf(x.timestamp) === dayKey && x.read) {
          return { ...x, inReadPool: true };
        }
        return x;
      });
      const dayVis = nextItems.filter(
        (x) => !x.deleted && dayKeyOf(x.timestamp) === dayKey
      );
      const shouldStackDay = dayVis.length >= 2 && dayVis.every((x) => x.read);

      setReason('collapse');
      setItems(nextItems);
      setReadExpanded((prev) => ({ ...prev, [dayKey]: false }));
      if (shouldStackDay) {
        setDayStacked((prev) => ({ ...prev, [dayKey]: true }));
      }
    },
    [items]
  );

  // 0ms 乐观更新单条已读（零网络等待迟滞；失败时精准回滚并 Toast）
  const markOne = useCallback(
    async (id: string) => {
      const target = items.find((n) => n.id === id);
      if (!target || target.read || busy === 'all' || busy === 'read') return;

      const snapshotItems = items;
      const snapshotUnread = unread;

      setReason('mark');
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnread((prev) => Math.max(0, prev - 1));

      try {
        const res = await fetch(`/api/notifications/${id}/read`, {
          method: 'POST',
          credentials: 'same-origin',
        });
        const data = await res.json();
        if (data.code !== 200) {
          setItems(snapshotItems);
          setUnread(snapshotUnread);
          showToast('操作失败: ' + (data.message ?? ''), 'error');
        }
      } catch {
        setItems(snapshotItems);
        setUnread(snapshotUnread);
        showToast('操作失败，请重试', 'error');
      }
    },
    [busy, items, unread]
  );

  const openCard = useCallback(
    (n: LocalItem, dest: Destination) => {
      if (!n.read) {
        void fetch(`/api/notifications/${n.id}/read`, {
          method: 'POST',
          credentials: 'same-origin',
          keepalive: true,
        }).catch(() => {});
        setReason('mark');
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
        setUnread((prev) => Math.max(0, prev - 1));
      }
      router.push(dest.href);
    },
    [router]
  );

  // 0ms 乐观执行「全部已读」（立刻展开整齐 3 层折扇收拢，失败时回滚）
  const markAll = useCallback(async () => {
    if (busy || unread === 0) return;

    const snapshotItems = items;
    const snapshotUnread = unread;
    const snapshotStacked = dayStacked;
    const snapshotExpanded = readExpanded;

    const nextItems = items.map((n) =>
      n.deleted ? n : { ...n, read: true, inReadPool: true }
    );
    const nextStacked: Record<string, boolean> = {};
    if (!unreadOnly) {
      const byDay = new Map<string, LocalItem[]>();
      for (const n of nextItems) {
        if (n.deleted) continue;
        const k = dayKeyOf(n.timestamp);
        const arr = byDay.get(k);
        if (arr) arr.push(n);
        else byDay.set(k, [n]);
      }
      for (const [k, list] of byDay) {
        nextStacked[k] = list.length >= 2;
      }
    }

    setBusy('all');
    setReason('collapse');
    setItems(nextItems);
    setDayStacked(nextStacked);
    setReadExpanded({});
    setUnread(0);

    try {
      const res = await fetch('/api/notifications/read-all', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.code === 200) {
        showToast(data.message ?? '已全部标为已读', 'success');
      } else {
        setItems(snapshotItems);
        setUnread(snapshotUnread);
        setDayStacked(snapshotStacked);
        setReadExpanded(snapshotExpanded);
        showToast('操作失败: ' + (data.message ?? ''), 'error');
      }
    } catch {
      setItems(snapshotItems);
      setUnread(snapshotUnread);
      setDayStacked(snapshotStacked);
      setReadExpanded(snapshotExpanded);
      showToast('操作失败，请重试', 'error');
    } finally {
      setBusy(null);
    }
  }, [busy, dayStacked, items, readExpanded, unread, unreadOnly]);

  const deleteOne = useCallback(
    async (id: string) => {
      if (busy) return;
      const ok = await confirmDialog({
        title: '删除通知',
        message: '确定要删除这条通知吗？此操作不可恢复。',
        confirmText: '删除',
        tone: 'danger',
      });
      if (!ok) return;
      const target = items.find((n) => n.id === id);
      setBusy(id);
      try {
        const res = await fetch(`/api/notifications/${id}/delete`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        const data = await res.json();
        if (data.code === 200) {
          setReason('delete');
          setItems((prev) => prev.map((n) => (n.id === id ? { ...n, deleted: true } : n)));
          setAllTotal((prev) => Math.max(0, prev - 1));
          if (target && !target.read) setUnread((prev) => Math.max(0, prev - 1));
          showToast('通知已删除', 'success');
        } else {
          showToast('操作失败: ' + (data.message ?? ''), 'error');
        }
      } catch {
        showToast('操作失败，请重试', 'error');
      } finally {
        setBusy(null);
      }
    },
    [busy, items]
  );

  const deleteRead = useCallback(async () => {
    if (busy) return;
    const ok = await confirmDialog({
      title: '删除已读通知',
      message: '确定要删除所有已读通知吗？此操作不可恢复。',
      confirmText: '删除已读',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy('read');
    try {
      const res = await fetch('/api/notifications/delete-read', {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.code === 200) {
        setReason('delete');
        setItems((prev) => prev.map((n) => (n.read ? { ...n, deleted: true } : n)));
        const deleted = typeof data.count === 'number' ? data.count : 0;
        setAllTotal((prev) => Math.max(0, prev - deleted));
        showToast(data.message ?? '已删除已读通知', 'success');
      } else {
        showToast('操作失败: ' + (data.message ?? ''), 'error');
      }
    } catch {
      showToast('操作失败，请重试', 'error');
    } finally {
      setBusy(null);
    }
  }, [busy]);

  const segIndex = unreadOnly ? 1 : 0;

  return (
    <>
      <div ref={sentinelRef} className="notifications-sticky-sentinel" aria-hidden="true" />

      <div className={`notifications-toolbar-wrap${stuck ? ' is-stuck' : ''}`}>
        <div className="notifications-toolbar">
          <nav
            className="segmented notifications-seg"
            aria-label="筛选通知"
            style={{ '--seg-i': segIndex, '--seg-n': 2 } as CSSProperties}
          >
            <span className="segmented__thumb" aria-hidden="true" />
            <Link
              href="/notifications"
              className={`segmented__btn${!unreadOnly ? ' is-active' : ''}`}
              aria-current={!unreadOnly ? 'page' : undefined}
              data-no-progress="true"
              onClick={(e) => handleSwitchFilter('all', e)}
            >
              <span>全部</span>
              <span className="notifications-seg__count numeric">{allTotal}</span>
            </Link>
            <Link
              href="/notifications?filter=unread"
              className={`segmented__btn${unreadOnly ? ' is-active' : ''}`}
              aria-current={unreadOnly ? 'page' : undefined}
              data-no-progress="true"
              onClick={(e) => handleSwitchFilter('unread', e)}
            >
              <span>未读</span>
              <span
                className={`notifications-seg__count numeric${unread > 0 ? ' notifications-seg__count--unread' : ''}`}
              >
                {unread}
              </span>
            </Link>
          </nav>

          <div className="notifications-bulk">
            <button
              type="button"
              className="notifications-bulk__btn"
              onClick={markAll}
              disabled={busy !== null || unread === 0}
            >
              <CheckCheck size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>全部已读</span>
            </button>
            <button
              type="button"
              className="notifications-bulk__btn notifications-bulk__btn--danger"
              onClick={deleteRead}
              disabled={busy !== null || readTotal === 0}
            >
              <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>删除已读</span>
            </button>
          </div>
        </div>
      </div>

      <InlinePendingRegion label="加载通知列表…">
        <div className="notifications-list">
          {groups.map((group) => (
            <DayDeck
              key={`${page}-${group.key}`}
              group={group}
              activeFilter={activeFilter}
              isStacked={!!dayStacked[group.key]}
              isReadExpanded={!!readExpanded[group.key]}
              reason={reason}
              busy={busy}
              onToggleDayStack={handleToggleDayStack}
              onExpandDay={handleExpandDay}
              onExpandRead={handleExpandRead}
              onFoldRead={handleFoldRead}
              onMarkOne={markOne}
              onDeleteOne={deleteOne}
              onOpenCard={openCard}
            />
          ))}
        </div>

        {totalVisibleCount === 0 && (
          <div className="notifications-empty-card fade-enter">
            <EmptyState
              icon={Bell}
              title={unreadOnly ? '没有未读通知' : '暂时没有通知'}
              description={unreadOnly ? '所有通知都已读过。' : '收到新的评论、点赞或站务消息后会显示在这里。'}
              action={
                unreadOnly ? (
                  <Link
                    href="/notifications"
                    className="btn btn-primary"
                    data-no-progress="true"
                    onClick={(e) => handleSwitchFilter('all', e)}
                  >
                    查看全部通知
                  </Link>
                ) : undefined
              }
            />
          </div>
        )}
      </InlinePendingRegion>
    </>
  );
}
