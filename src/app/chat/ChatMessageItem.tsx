'use client';

// ─────────────────────────────────────────────────────────────────────────────
// ChatMessageItem.tsx — 单条消息气泡（拍一拍系统行 / 正文 / 图片 / 博客卡 / 回复）
//
// 【为什么单独成文件 + React.memo】消息列表是全页最重的渲染子树：输入框每敲一个
// 字都会 setText → ChatApp 重渲染 → 整棵列表重渲染。包上 memo 后，只要 props 引用
// 不变就跳过（父组件里所有回调都必须是 useCallback 的稳定引用，见 ChatApp）。
//
// 【正文渲染】走 ChatRmdMessage（ReactiveMD，正式消息 final 阶段）；回复摘要 /
// 侧栏预览等只露一行的位置仍按纯文本处理，不进正文渲染管线。临时生成行不是
// ChatMessageDTO，由 ChatApp 单独渲染，不经过本组件。
//
// 消息操作只有两条入口：桌面右键、触屏长按。没有常驻「⋯」按钮 —— 桌面悬停 /
// 键盘聚焦时给气泡轻微变色作可操作提示，移动端按下时同一套叠色。
// 单击正文（移动端轻点 / 桌面左键）打开消息详情浮层 ——
// 移动端的原生选字因此搬到详情里，列表上的长按留给操作面板。
// 具体判据与事件接线见下面的 useMessageInteractions 与 chat-message-interaction.ts。
// ─────────────────────────────────────────────────────────────────────────────

import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import Avatar from '@/app/components/Avatar';
import ChatBubble from '@/app/components/ChatBubble';
import { BookOpenText, ChevronRight, CornerUpLeft } from 'lucide-react';
import { CHAT_DELETED_TEXT, type ChatMessageDTO } from '@/lib/chat-shared';
import {
  LONG_PRESS_MS,
  SWIPE_REPLY_LOCK_PX,
  SWIPE_REPLY_MAX_PX,
  SWIPE_REPLY_TRIGGER_PX,
  hasTextSelection,
  isInteractiveClickTarget,
  isMessageSurfaceTarget,
  isPointInsideRange,
  isPointInsideSelection,
  isPressExcludedTarget,
  movedBeyondTolerance,
} from '@/lib/chat-message-interaction';
import { nowForDb } from '@/lib/db-time';
import ChatRmdMessage from './ChatRmdMessage';
import type { MessageMenuAnchor } from './ChatMessageMenu';

// ── 时间显示：一律 UTC+8 钟面 ─────────────────────────────────────────────────
// 库里时间戳是「UTC+8 墙上时间，贴 Z 标签」（见 src/lib/db-time.ts）—— 也就是说
// toISOString 里那串数字**本身就是 UTC+8 的钟面**。因此一律用 getUTC* 读；用
// getHours() 这类本地 getter 会被浏览器时区再平移一次（UTC 下整体差 8 小时）。
// 「今天 / 昨天」的参照点同理，取 nowForDb()（UTC+8 的现在）。

/** 'HH:mm'（UTC+8 钟面，用于气泡外侧悬停时刻与中轴时间胶囊）。 */
export function fmtClock(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 'MM-DD HH:mm'（UTC+8，搜索结果等摘要场景用）。 */
export function fmtTime(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** UTC+8 日历日键（用于日期分隔线的分组比较）。 */
function dayKeyOf(d: Date): string {
  return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

/** 同一天的消息归为一组（日期分隔线用）。 */
export function dayKey(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return dayKeyOf(d);
}

/** 日期分隔线文案：今天 / 昨天 / M月D日 / YYYY年M月D日。 */
export function fmtDay(ts: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const now = nowForDb(); // UTC+8 的「现在」，否则跨零点前后会把今天判成昨天
  const key = dayKeyOf(d);
  if (key === dayKeyOf(now)) return '今天';
  if (key === dayKeyOf(new Date(now.getTime() - 86_400_000))) return '昨天';
  return d.getUTCFullYear() === now.getUTCFullYear()
    ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
    : `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
}

/**
 * 中轴单轨时间胶囊文案（UTC+8 钟面）：
 *   · 今天首条：「今天 HH:mm」，同日后续胶囊：「HH:mm」
 *   · 昨天：「昨天 HH:mm」
 *   · 今年其他日期：「M月D日 HH:mm」
 *   · 跨年：「YYYY年M月D日 HH:mm」
 */
export function fmtTimeSep(ts: string | null, isFirstOfDay: boolean): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const clock = fmtClock(ts);
  const now = nowForDb();
  const key = dayKeyOf(d);
  if (key === dayKeyOf(now)) return isFirstOfDay ? `今天 ${clock}` : clock;
  if (key === dayKeyOf(new Date(now.getTime() - 86_400_000))) return `昨天 ${clock}`;
  return d.getUTCFullYear() === now.getUTCFullYear()
    ? `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${clock}`
    : `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${clock}`;
}

// ── 中轴时间胶囊 & 连续消息头像合并（统一由中轴胶囊边界驱动）──────────────────
// 同一个人连续发言时，只有这一簇的第一条展示头像（与大区他人昵称），后续气泡紧贴合并；
// 仅当换人、或中间出现中轴胶囊（时间戳 / 拍一拍 / 以下是新消息）时，才重新发起新头像。

/** 相邻消息超过 5 分钟即在中轴插入一颗时间胶囊（并同步打断连续头像簇）。 */
export const CHAT_GROUP_WINDOW_MS = 5 * 60_000;

/** 时间戳 → 毫秒；缺失 / 不可解析返回 NaN（读不出间隔就不合并）。 */
function timeOf(ts: string | null): number {
  if (!ts) return Number.NaN;
  const t = new Date(ts).getTime();
  return Number.isNaN(t) ? Number.NaN : t;
}

/**
 * 标出哪些消息前面要插一颗中轴时间胶囊 —— 返回与入参**等长**的布尔数组。
 * 规则：首条有效消息、跨自然日、距上一条超过 CHAT_GROUP_WINDOW_MS（5 分钟）、
 * 或上一条时间戳不可解析/乱序时插入；当前消息自身时间戳缺失或非法时不渲染空胶囊。
 */
export function markTimeSeparators(messages: ChatMessageDTO[]): boolean[] {
  const seps: boolean[] = [];
  let prevTs = Number.NaN;
  let prevDay = '';

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const ts = timeOf(m.created_at);
    const day = dayKey(m.created_at);

    if (Number.isNaN(ts)) {
      seps.push(false);
      prevTs = Number.NaN;
      prevDay = '';
      continue;
    }

    const show =
      i === 0 ||
      Number.isNaN(prevTs) ||
      day !== prevDay ||
      ts - prevTs < 0 ||
      ts - prevTs > CHAT_GROUP_WINDOW_MS;

    seps.push(show);
    prevTs = ts;
    prevDay = day;
  }
  return seps;
}

/**
 * 标出哪些消息要合并到上一条的头像簇里 —— 返回与入参**等长**的布尔数组。
 * `true` = 同人连续后继（隐藏头像与大区昵称，紧贴上一条气泡）；
 * `false` = 簇首（画头像；若为大区他人消息则画昵称）。
 *
 * 【统一胶囊边界】换人、拍一拍（前后双向断开）、中轴时间胶囊、
 * 「以下是新消息」胶囊、或任一侧时间戳缺失/非法，均发起新的头像。
 */
export function markGroupedMessages(
  messages: ChatMessageDTO[],
  opts?: { timeSeparators?: boolean[]; unreadAnchor?: number }
): boolean[] {
  const seps = opts?.timeSeparators ?? markTimeSeparators(messages);
  const unreadAnchor = opts?.unreadAnchor ?? 0;
  const grouped: boolean[] = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const prev = i > 0 ? messages[i - 1] : null;
    const prevTs = prev ? timeOf(prev.created_at) : Number.NaN;
    const curTs = timeOf(m.created_at);
    const isNewSep =
      unreadAnchor > 0 && m.id > unreadAnchor && (!prev || prev.id <= unreadAnchor);

    const merged =
      !!prev &&
      !m.pat &&
      !prev.pat &&
      !seps[i] &&
      !isNewSep &&
      !Number.isNaN(prevTs) &&
      !Number.isNaN(curTs) &&
      prev.author.id === m.author.id;

    grouped.push(merged);
  }
  return grouped;
}

/**
 * 消息是否 @ 了某人：出现 `@username` 且其后紧跟空白或行尾。
 * 收尾的空白既是「@ta」插入时的固定格式（自动补一个空格），也是边界 ——
 * 否则 @bob 会把 @bobby 也当成提到自己。
 */
export function isMentioned(content: string, username: string): boolean {
  if (!username) return false;
  const needle = `@${username}`;
  for (let i = content.indexOf(needle); i !== -1; i = content.indexOf(needle, i + 1)) {
    const after = content[i + needle.length];
    if (after === undefined || /\s/.test(after)) return true;
  }
  return false;
}

// ── 指针交互（按下反馈 / 长按菜单 / 右键菜单 / 单击详情）──────────────────────
//
// 两端共用一套接线，判据在零依赖的 chat-message-interaction.ts：
//   · 触屏：按下给反馈；滑动取消反馈与长按；长按开菜单；长按后的收尾 click 吞掉。
//   · 鼠标：不接管按下反馈；右键开菜单（选区内的右键放行浏览器菜单）；
//     左键单击正文开详情，拖选结束（有选区 / 有位移）不开详情。
//   · 键盘：contextmenu 事件没有指针坐标，直接贴着消息左上角开菜单。
//
// 【为什么抑制标记要在 click 里消费、再用定时器兜底】触屏长按松手后浏览器仍可能补发
// 一个 click（不同浏览器时序不同）。若不在 click 里吞掉它，菜单刚开就会同屏弹出详情。
// 但某些手势根本不会发 click，抑制标记不能永久留着（否则下一次正常单击被吞），
// 所以另有一个短定时器把它复位。
function useMessageInteractions({
  msg,
  isMine,
  canMenu,
  canDetail,
  canSwipeReply,
  rowRef,
  swipeBadgeRef,
  onOpenMenu,
  onOpenDetail,
  onSwipeReply,
  onSurfaceTap,
}: {
  msg: ChatMessageDTO;
  isMine: boolean;
  canMenu: boolean;
  canDetail: boolean;
  canSwipeReply: boolean;
  rowRef: React.RefObject<HTMLDivElement | null>;
  swipeBadgeRef: React.RefObject<HTMLSpanElement | null>;
  onOpenMenu: (m: ChatMessageDTO, anchor: MessageMenuAnchor) => void;
  onOpenDetail: (m: ChatMessageDTO) => void;
  onSwipeReply?: (m: ChatMessageDTO) => void;
  onSurfaceTap?: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const pointerTypeRef = useRef('');
  const lastTouchDownAtRef = useRef(0);
  const pressRef = useRef<{
    startX: number;
    startY: number;
    timer: ReturnType<typeof setTimeout> | null;
    longPress: boolean;
    swiping: boolean;
    swipeOffset: number;
    swipeReady: boolean;
  } | null>(null);
  /** 长按或滑动快回已消费手势：松手后的 click 必须吞掉。 */
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 鼠标按下点：用来区分「单击」与「拖选 / 拖动」。 */
  const mouseStartRef = useRef<{ x: number; y: number } | null>(null);
  const selectionSnapshotRef = useRef<Range | null>(null);

  const clearSuppressTimer = useCallback(() => {
    if (suppressTimerRef.current) {
      clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
  }, []);

  const resetSwipeVisual = useCallback(() => {
    setSwiping(false);
    const row = rowRef.current;
    if (row) {
      row.style.removeProperty('--chat-swipe-x');
    }
    const badge = swipeBadgeRef.current;
    if (badge) {
      badge.classList.remove('is-ready');
      badge.style.removeProperty('--chat-swipe-p');
    }
  }, [rowRef, swipeBadgeRef]);

  /** 取消按下态、滑动位移与长按计时（纵向滚动 / 指针取消 / 卸载）。 */
  const cancelPress = useCallback(() => {
    const press = pressRef.current;
    if (press?.timer) clearTimeout(press.timer);
    pressRef.current = null;
    setPressed(false);
    resetSwipeVisual();
  }, [resetSwipeVisual]);

  useEffect(
    () => () => {
      const press = pressRef.current;
      if (press?.timer) clearTimeout(press.timer);
      pressRef.current = null;
      clearSuppressTimer();
    },
    [clearSuppressTimer]
  );

  /** 滑动滚动时取消反馈与长按：列表内部滚动不冒泡，用捕获阶段收。 */
  useEffect(() => {
    if (!pressed) return;
    const onScrollOrResize = () => cancelPress();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [pressed, cancelPress]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      pointerTypeRef.current = e.pointerType;
      const touchLike = e.pointerType === 'touch' || e.pointerType === 'pen';
      if (!touchLike) {
        if (e.pointerType === 'mouse' && e.button === 0) {
          mouseStartRef.current = { x: e.clientX, y: e.clientY };
          selectionSnapshotRef.current = null;
        } else if (e.pointerType === 'mouse' && e.button === 2) {
          const selection = document.getSelection();
          if (hasTextSelection(selection) && selection) {
            selectionSnapshotRef.current = selection.getRangeAt(0).cloneRange();
          }
        }
        return;
      }
      if (e.button !== 0) return;
      lastTouchDownAtRef.current = Date.now();
      if (isPressExcludedTarget(e.target)) return;
      if (!isMessageSurfaceTarget(e.target, !!msg.pat)) return;
      clearSuppressTimer();
      suppressClickRef.current = false;
      cancelPress();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 忽略 */
      }
      const state = {
        startX: e.clientX,
        startY: e.clientY,
        timer: null as ReturnType<typeof setTimeout> | null,
        longPress: false,
        swiping: false,
        swipeOffset: 0,
        swipeReady: false,
      };
      pressRef.current = state;
      setPressed(true);
      if (!canMenu) return;
      state.timer = setTimeout(() => {
        const current = pressRef.current;
        if (!current || current.swiping) return;
        current.timer = null;
        current.longPress = true;
        suppressClickRef.current = true;
        setPressed(false);
        try {
          navigator.vibrate?.(12);
        } catch {
          /* 忽略 */
        }
        onOpenMenu(msg, {
          x: current.startX,
          y: current.startY,
          fromKeyboard: false,
          fromTouch: true,
        });
      }, LONG_PRESS_MS);
    },
    [canMenu, clearSuppressTimer, cancelPress, msg, onOpenMenu]
  );

  /** 滑动判定：沿规定方向水平拖动时进入「滑动快回」，否则取消按压与长按。 */
  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const press = pressRef.current;
      if (!press || press.longPress) return;
      const dx = e.clientX - press.startX;
      const dy = e.clientY - press.startY;
      // 他人消息向右滑（dx > 0），自己消息向左滑（dx < 0）
      const signed = isMine ? -dx : dx;

      if (press.swiping) {
        const clamped = Math.max(0, signed);
        // 渐进阻尼：阈值内 0.78 跟手，超过阈值后柔缓收阻
        const visual =
          clamped <= SWIPE_REPLY_TRIGGER_PX
            ? clamped * 0.78
            : SWIPE_REPLY_TRIGGER_PX * 0.78 +
              (clamped - SWIPE_REPLY_TRIGGER_PX) * 0.28;
        const offset = Math.min(SWIPE_REPLY_MAX_PX, visual);
        press.swipeOffset = offset;
        const signedVisual = isMine ? -offset : offset;
        const progress = Math.min(1, clamped / SWIPE_REPLY_TRIGGER_PX);
        const ready = clamped >= SWIPE_REPLY_TRIGGER_PX;
        if (ready && !press.swipeReady) {
          press.swipeReady = true;
          try {
            navigator.vibrate?.(10);
          } catch {
            /* 忽略 */
          }
        } else if (!ready && press.swipeReady) {
          press.swipeReady = false;
        }
        rowRef.current?.style.setProperty('--chat-swipe-x', `${signedVisual.toFixed(1)}px`);
        if (swipeBadgeRef.current) {
          swipeBadgeRef.current.style.setProperty('--chat-swipe-p', progress.toFixed(3));
          swipeBadgeRef.current.classList.toggle('is-ready', ready);
        }
        return;
      }

      // 屏幕左缘 28px 内的右滑让位给「拉出抽屉」手势，不抢成滑动回复
      const fromLeftEdge = !isMine && press.startX <= 28 && dx > 0;
      if (
        canSwipeReply &&
        onSwipeReply &&
        !fromLeftEdge &&
        signed >= SWIPE_REPLY_LOCK_PX &&
        Math.abs(dx) > Math.abs(dy) * 1.35
      ) {
        if (press.timer) {
          clearTimeout(press.timer);
          press.timer = null;
        }
        press.swiping = true;
        setPressed(false);
        setSwiping(true);
        return;
      }

      if (movedBeyondTolerance(dx, dy)) {
        cancelPress();
      }
    },
    [canSwipeReply, cancelPress, isMine, onSwipeReply, rowRef, swipeBadgeRef]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button === 0) {
        const selection = document.getSelection();
        if (hasTextSelection(selection) && selection) {
          selectionSnapshotRef.current = selection.getRangeAt(0).cloneRange();
        }
      }
      const press = pressRef.current;
      if (!press) return;
      if (press.timer) clearTimeout(press.timer);
      const wasLongPress = press.longPress;
      const wasSwiping = press.swiping;
      const triggeredReply = press.swiping && press.swipeReady;
      pressRef.current = null;
      setPressed(false);
      if (wasSwiping) {
        resetSwipeVisual();
        suppressClickRef.current = true;
        clearSuppressTimer();
        suppressTimerRef.current = setTimeout(() => {
          suppressClickRef.current = false;
          suppressTimerRef.current = null;
        }, 400);
        if (triggeredReply) onSwipeReply?.(msg);
        return;
      }
      if (!wasLongPress) return;
      suppressClickRef.current = true;
      clearSuppressTimer();
      suppressTimerRef.current = setTimeout(() => {
        suppressClickRef.current = false;
        suppressTimerRef.current = null;
      }, 800);
    },
    [clearSuppressTimer, msg, onSwipeReply, resetSwipeVisual]
  );

  /** 手指被浏览器接管去滚动时派发 pointercancel —— 与滑动同一条路。 */
  const onPointerCancel = useCallback(() => cancelPress(), [cancelPress]);

  const onContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!canMenu) return;
      const byPointer = e.clientX !== 0 || e.clientY !== 0;
      if (byPointer && !isMessageSurfaceTarget(e.target, !!msg.pat)) return;
      const pointerType =
        (e.nativeEvent as PointerEvent).pointerType ||
        (byPointer ? pointerTypeRef.current : '');
      if (pointerType === 'touch' || pointerType === 'pen') {
        e.preventDefault();
        return;
      }
      if (byPointer) {
        const snapshot = selectionSnapshotRef.current;
        selectionSnapshotRef.current = null;
        if (snapshot && isPointInsideRange(document, e.clientX, e.clientY, snapshot)) return;
        if (isPointInsideSelection(document, e.clientX, e.clientY)) return;
      }
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      onOpenMenu(msg, {
        x: byPointer ? e.clientX : rect.left + 12,
        y: byPointer ? e.clientY : rect.top + 12,
        fromKeyboard: !byPointer,
      });
    },
    [canMenu, msg, onOpenMenu]
  );

  /**
   * 单击正文分流：
   * - 桌面鼠标：左键单击正文打开消息详情（拖选结束不开）；
   * - 触屏设备：轻点气泡不再误弹大弹窗，改为顺手收起软键盘/输入坞面板（「详情与选字」收进长按底部动作表）。
   */
  const onClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.chat-msg__content')) return;
      if (isInteractiveClickTarget(target)) return;
      if (target.closest('img')) return;
      const isTouchTap =
        pointerTypeRef.current === 'touch' ||
        pointerTypeRef.current === 'pen' ||
        Date.now() - lastTouchDownAtRef.current < 800 ||
        (typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(hover: none) and (pointer: coarse)').matches);
      if (isTouchTap) {
        onSurfaceTap?.();
        return;
      }
      if (!canDetail) return;
      if (hasTextSelection(document.getSelection())) return;
      const start = mouseStartRef.current;
      mouseStartRef.current = null;
      if (start && movedBeyondTolerance(e.clientX - start.x, e.clientY - start.y)) return;
      onOpenDetail(msg);
    },
    [canDetail, msg, onOpenDetail, onSurfaceTap]
  );

  return {
    pressed,
    swiping,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onContextMenu,
      onClick,
    },
  };
}

export interface ChatMessageItemProps {
  msg: ChatMessageDTO;
  isMine: boolean;
  /** 私聊中双方均省略昵称表头（顶部大胶囊已标清对方身份）；大区仅对他人簇首显示昵称。 */
  isDirect?: boolean;
  canDelete: boolean;
  currentUserId: string;
  /** 当前用户用户名：正文里 @到自己时高亮整条消息 */
  currentUsername: string;
  /** 被锚点/搜索跳转命中 → 短暂高亮（见 ChatApp 的 jumpToMessage） */
  highlighted?: boolean;
  /** 刚刚实时到达或刚发送的新消息 → 轻柔落位入场 */
  fresh?: boolean;
  /** 首屏 / 切频道从下往上波浪入场延迟（ms；0 = 最底部最新一条，null = 不参与） */
  waveDelayMs?: number | null;
  /**
   * 同一人连续发言的后继（距这一串的第一条 ≤ CHAT_GROUP_WINDOW_MS）
   * → 省略时间 / 用户名 / 头像。判据见 markGroupedMessages，别在调用点另算一套。
   */
  grouped?: boolean;
  /** 私聊里「我发出的最后一条」的送达状态（对方读游标决定）；其他消息不传 */
  receipt?: 'read' | 'unread' | null;
  /** 只有私聊里未删除的消息可保存（大区消息不进保存箱；拍一拍也不进）。 */
  canSave?: boolean;
  /** 桌面右键 / 触屏长按唤出操作菜单，菜单自己负责摆位。 */
  onOpenMenu: (m: ChatMessageDTO, anchor: MessageMenuAnchor) => void;
  /** 单击正文（桌面左键）或触屏菜单「详情与选字」打开消息详情浮层。 */
  onOpenDetail: (m: ChatMessageDTO) => void;
  /** 触屏水平滑动气泡快速回复（对手向右滑、自己向左滑）。 */
  onSwipeReply?: (m: ChatMessageDTO) => void;
  /** 触屏轻点正文：收起软键盘与输入坞浮层。 */
  onSurfaceTap?: () => void;
  onAvatarClick: (m: ChatMessageDTO, el: HTMLButtonElement) => void;
  /** 点击回复摘要 → 跳到被引用的原消息 */
  onJumpToReply: (messageId: number) => void;
  /** 点击图片 → 原位放大（覆盖层），不新开窗口 */
  onImageClick: (url: string) => void;
  /** 正文异步编译 / 引用落位 / 媒体加载导致高度变化**之前**（宿主记录变化前位置）。 */
  onBeforeContentChange?: () => void;
  /** 正文异步编译 / 引用落位 / 媒体加载后的高度变化（宿主按贴底规则跟随）。 */
  onContentChange?: () => void;
}

function ChatMessageItemInner({
  msg,
  isMine,
  isDirect = false,
  canDelete,
  currentUserId,
  currentUsername,
  highlighted = false,
  fresh = false,
  waveDelayMs = null,
  grouped = false,
  receipt = null,
  canSave = false,
  onOpenMenu,
  onOpenDetail,
  onSwipeReply,
  onSurfaceTap,
  onAvatarClick,
  onJumpToReply,
  onImageClick,
  onBeforeContentChange,
  onContentChange,
}: ChatMessageItemProps) {
  const [imgError, setImgError] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const swipeBadgeRef = useRef<HTMLSpanElement>(null);

  // 菜单里有没有可做的动作：没有就放行浏览器原生右键菜单（至少还能复制文字）
  const canMenu = canSave || canDelete || (!msg.is_deleted && !msg.pat);
  // 详情只对「有正文的未删除消息」开放：拍一拍没有正文，删除占位没有可读内容。
  const canDetail = !msg.is_deleted && !msg.pat && msg.content.trim() !== '';
  const canSwipeReply = !msg.is_deleted && !msg.pat;
  const { pressed, swiping, handlers } = useMessageInteractions({
    msg,
    isMine,
    canMenu,
    canDetail,
    canSwipeReply,
    rowRef,
    swipeBadgeRef,
    onOpenMenu,
    onOpenDetail,
    onSwipeReply,
    onSurfaceTap,
  });

  // 拍一拍：无外框轻柔居中行，用两颗轻微胶囊分开双方 ID（本人被拍仅右端亮品牌淡蓝）。
  // 已删除的拍一拍保持居中，只把文案换成删除占位（不能打开详情）。
  // 它的「删除」通过桌面右键 / 触屏长按菜单打开。
  if (msg.pat) {
    const pattedMe = msg.pat.target_id === currentUserId;
    return (
      <div
        className={`chat-pat${pattedMe ? ' chat-pat--me' : ''}${pressed ? ' chat-pat--pressed' : ''}${fresh ? ' chat-pat--fresh' : ''}${waveDelayMs !== null ? ' chat-wave-item' : ''}`}
        style={waveDelayMs !== null ? ({ '--chat-wave-delay': `${waveDelayMs}ms` } as CSSProperties) : undefined}
        {...handlers}
      >
        {msg.is_deleted ? (
          <span className="chat-pat__text">
            <span className="chat-pat__name">{CHAT_DELETED_TEXT.replace(/^\[(.+)\]$/, '$1')}</span>
          </span>
        ) : (
          <span className="chat-pat__text">
            <span className="chat-pat__name">{msg.author.username}</span>
            <span className="chat-pat__verb">拍了拍</span>
            <span className={`chat-pat__name${pattedMe ? ' chat-pat__name--me' : ''}`}>
              {msg.pat.target_name}
            </span>
          </span>
        )}
      </div>
    );
  }

  // 正文里 @到自己 → 整条消息高亮（插入时格式为「@名字 」，见 isMentioned）
  const mentioned = isMentioned(msg.content, currentUsername);

  // 纯图片 / 纯博客引用消息没有正文 → 不画空气泡；已删消息走无括号小型轻胶囊
  const deletedLabel = (msg.content || CHAT_DELETED_TEXT).replace(/^\[(.+)\]$/, '$1');
  const contentBlock = msg.content || msg.is_deleted ? (
    <ChatBubble bubbleKey={msg.is_deleted ? null : msg.author.bubble_key} mentioned={!msg.is_deleted && mentioned}>
      {msg.is_deleted ? (
        <span className="chat-msg__deleted">{deletedLabel}</span>
      ) : (
        <ChatRmdMessage
          messageKey={`msg:${msg.id}`}
          content={msg.content}
          phase="final"
          allowBareImage={!msg.image && !msg.image_missing && !msg.blog && !msg.blog_missing}
          currentUsername={currentUsername}
          onImageClick={onImageClick}
          onBeforeContentChange={onBeforeContentChange}
          onContentChange={onContentChange}
        />
      )}
    </ChatBubble>
  ) : null;

  // 附件一律以 !msg.is_deleted 为门（服务端已对软删消息抹掉附件，这里是第二道）：
  // 否则「删掉的图」在刷新后仍会渲染出来。
  const imageBlock =
    !msg.is_deleted && (msg.image || msg.image_missing) ? (
      <>
        {msg.image && !imgError && (
          <img
            className="chat-msg__image"
            src={msg.image.url}
            alt="讨论图片"
            loading="lazy"
            onClick={() => onImageClick(msg.image!.url)}
            onError={() => setImgError(true)}
          />
        )}
        {msg.image_missing && <div className="chat-msg__image-missing">[图片已删除]</div>}
      </>
    ) : null;

  const replyToMe = !!msg.reply?.author_name && msg.reply.author_name === currentUsername;
  const replyBlock =
    !msg.is_deleted && msg.reply ? (
      <button
        type="button"
        className="chat-msg__reply"
        onClick={() => onJumpToReply(msg.reply!.id)}
        title="跳到这条消息"
      >
        {msg.reply.author_name ? (
          <span className={`chat-msg__reply-name${replyToMe ? ' chat-msg__reply-name--me' : ''}`}>
            {msg.reply.author_name}
          </span>
        ) : null}
        {/* 被引用的是纯图片消息时正文为空 → 用缩略图代替文字（图已删/缺失时服务端
            在 content 里给了占位文案，这里自然回落到文字分支） */}
        {msg.reply.content ? (
          <span className="chat-msg__reply-text">
            {msg.reply.is_deleted
              ? msg.reply.content.replace(/^\[(.+)\]$/, '$1')
              : msg.reply.content}
          </span>
        ) : null}
        {msg.reply.image_url ? (
          <img
            className="chat-msg__reply-thumb"
            src={msg.reply.image_url}
            alt="引用的图片"
            loading="lazy"
          />
        ) : null}
      </button>
    ) : null;

  // 博客引用链接卡（整卡可点 → 博客详情页，1:1 对齐评论区新标准）；博客已删时走占位
  const blogBlock = !msg.is_deleted && msg.blog ? (
    <a className="chat-msg__blog" href={`/blog/${msg.blog.id}`}>
      <span className="chat-msg__blog-icon" aria-hidden="true">
        <BookOpenText strokeWidth={1.75} />
      </span>
      <span className="chat-msg__blog-main">
        <span className="chat-msg__blog-title">{msg.blog.title}</span>
        {msg.blog.description ? (
          <span className="chat-msg__blog-desc">{msg.blog.description}</span>
        ) : null}
        {msg.blog.author ? (
          <span className="chat-msg__blog-author">@{msg.blog.author}</span>
        ) : null}
      </span>
      <ChevronRight className="chat-msg__blog-arrow" strokeWidth={1.9} aria-hidden="true" />
    </a>
  ) : msg.blog_missing ? (
    <div className="chat-msg__blog-missing">[博客已删除]</div>
  ) : null;

  // 昵称表头：仅讨论大区里「他人消息簇首」显示，不再重复挂时间戳；
  // 私聊双方（顶部胶囊已写清对方）与自己右侧消息均省略昵称，气泡直齐头像。
  const showAuthor = !isDirect && !isMine && !grouped;
  const authorRow = showAuthor ? (
    <div className="chat-msg__author">
      {msg.author.id ? (
        <Link className="chat-msg__name" href={`/u/${msg.author.id}`}>
          {msg.author.username}
        </Link>
      ) : (
        <span className="chat-msg__name">{msg.author.username}</span>
      )}
    </div>
  ) : null;

  // 气泡外侧微标（永远住在 .chat-msg__own-blocks 里，严守「贴自己气泡不贴长引用」契约）：
  //   · 时刻（HH:mm）：平时隐身零噪音，桌面悬停气泡 / 键盘聚焦时 240ms 柔显；
  //   · 已读回执（私聊自己最后一条）：常显贴靠气泡左下外侧；DOM 顺序 [时间, 回执] 令右侧
  //     悬停显出时间时回执零位移。
  const clockText = fmtClock(msg.created_at);
  const sideMeta =
    clockText || (isMine && receipt) ? (
      <div className="chat-msg__meta">
        {clockText && <span className="chat-msg__time numeric">{clockText}</span>}
        {isMine && receipt && (
          <span className={`chat-msg__receipt${receipt === 'read' ? ' is-read' : ''}`}>
            {receipt === 'read' ? '已读' : '未读'}
          </span>
        )}
      </div>
    ) : null;

  // 「自己的块」= 气泡 / 图 / 博客卡，**引用块不在其中**（引用是别人的话）。
  // .chat-msg__meta 始终作为直接子节点住在这里，确保悬停时刻与已读回执永远紧贴自己的块。
  const ownBlocks = (
    <div className="chat-msg__own-blocks">
      {sideMeta}
      {contentBlock}
      {imageBlock}
      {blogBlock}
    </div>
  );

  return (
    <div
      ref={rowRef}
      className={`chat-msg${isMine ? ' chat-msg--mine' : ''}${grouped ? ' chat-msg--grouped' : ''}${showAuthor ? ' chat-msg--named' : ''}${highlighted ? ' chat-msg--highlight' : ''}${pressed ? ' chat-msg--pressed' : ''}${swiping ? ' chat-msg--swiping' : ''}${fresh ? ' chat-msg--fresh' : ''}${waveDelayMs !== null ? ' chat-wave-item' : ''}`}
      style={waveDelayMs !== null ? ({ '--chat-wave-delay': `${waveDelayMs}ms` } as CSSProperties) : undefined}
      data-message-id={msg.id}
      {...handlers}
    >
      {canSwipeReply && (
        <span ref={swipeBadgeRef} className="chat-msg__swipe-badge" aria-hidden="true">
          <CornerUpLeft strokeWidth={2.1} />
        </span>
      )}
      {/* 头像不再是直链：点开选项框（拍一拍 / 访问个人主页 / @ta / 取消） */}
      <Avatar
        as="button"
        userId={msg.author.id}
        src={msg.author.avatar_url}
        frameUrl={msg.author.frame_url}
        alt={msg.author.username}
        loading="lazy"
        className="chat-msg__avatar"
        onClick={(e) => onAvatarClick(msg, e.currentTarget)}
        title="拍一拍 / 主页 / @ta"
        ariaLabel={`${msg.author.username} 的操作菜单`}
      />
      <div className="chat-msg__body">
        {authorRow}

        {/* 回复摘要统一在正文上方；独立于 ownBlocks。 */}
        {replyBlock}
        {ownBlocks}
      </div>
    </div>
  );
}

const ChatMessageItem = memo(ChatMessageItemInner);
export default ChatMessageItem;
