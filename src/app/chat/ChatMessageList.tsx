'use client';

// ─────────────────────────────────────────────────────────────────────────────
// ChatMessageList.tsx — 消息列表的内容（日期线 / 连续消息合并 / 折叠条 / 空态）
//
// 【为什么单独成组件 + memo】输入框的正文是 ChatApp 的 state：每敲一个字、每往输入框
// 插一个表情，ChatApp 都重渲染一次，而这段 JSX 里的 `messages.map(...)` 会**重建最多
// DOM_CAP（300）个元素与 props 对象**。ChatMessageItem 自己虽然是 memo，但那挡的是
// 「子组件重渲染」，挡不住这层重建 —— 元素、props 对象、以及随之而来的垃圾回收都要付，
// 而且开销**与列表长度成正比**：
//
//   2026-09 实测（Chromium + CDP 把 CPU 降到 4×/8× ≈ 低端机，讨论大区，DOM 240 条）：
//     敲一个字     列表 50 条 104ms → 240 条 214ms
//     插一个表情   列表 50 条 233ms → 240 条 300ms
//   trace 归因：`EventDispatch`（React 在事件里同步渲染）与列表长度同步增长，中间还夹着
//   一次 `MajorGC`。站长报的「大区里发表情特别卡」就是这一条 —— 私聊短、大区长。
//
// 包上 memo 之后，输入框状态的变化不再碰这棵子树：打字 / 插表情的开销与**列表长度脱钩**
// （剩下的只有输入框自己变高带来的样式重算与排版，那是浏览器侧的活，这层拿不掉）。
//
// ★ 加新 prop 时的纪律 ★
// 这个 memo 是**按引用**比的，任何「每次渲染都新建」的值都会让它永远不命中 ——
// 于是静默退回重构前的行为：不报错、只是又变慢。所以：
//   · 回调一律 useCallback，数组 / 对象一律 useMemo；
//   · 能传原始值就传原始值 —— 空态文案、`isDirect` 这种在调用方算好再传，别把
//     `activeChannel` 整个对象塞进来（它在切频道 / 对账时会换引用）。
//
// 【它不管什么】折叠量、加载更早的游标、滚动、已读回执的判定依据、操作菜单的开关
// 都由 ChatApp 持有，这里只按传进来的值画 —— `<div className="chat-list">`
// （listRef / onScroll）也留在调用方，本组件只渲染它**里面**的内容。
// ─────────────────────────────────────────────────────────────────────────────

import { Fragment, memo, type CSSProperties } from 'react';
import ButtonSpinner from '@/app/components/ButtonSpinner';
import RaricyLoader from '@/app/components/RaricyLoader';
import type { ChatMessageDTO } from '@/lib/chat-shared';
import ChatMessageItem, { dayKey, fmtTimeSep } from './ChatMessageItem';
import type { MessageMenuAnchor } from './ChatMessageMenu';

/** 首次进入 / 切频道时，从最底部向上错峰涌现的条数上限（覆盖大屏整屏连续短气泡）。 */
const WAVE_LIMIT = 24;

/** 分段柔和错峰：近底前 10 条 36ms/阶，再往上 18ms/阶并于 480ms 封顶，整屏齐整不拖沓。 */
function waveDelayMs(fromBottom: number): number {
  if (fromBottom < 10) return fromBottom * 36;
  return Math.min(480, 324 + (fromBottom - 9) * 18);
}

export interface ChatMessageListProps {
  /** 要渲染的那一段（头部已折叠）。**必须是 useMemo 的稳定引用**。 */
  messages: ChatMessageDTO[];
  /** 与 messages **等长**的中轴时间胶囊标记（markTimeSeparators 的产物），同样要稳定引用。 */
  timeSepFlags: boolean[];
  /** 与 messages **等长**的连续消息标记（markGroupedMessages 的产物），同样要稳定引用。 */
  groupedFlags: boolean[];
  /** 头部折叠了多少条（> 0 时把「加载更早」换成「展开更早」）。 */
  folded: number;
  hasMore: boolean;
  loadingOlder: boolean;
  /** 进频道时的已读锚点（0 = 没有），用来插「以下是新消息」分隔线。 */
  unreadAnchor: number;
  newCount: number;
  /** 被跳转命中高亮的那条（见 ChatApp 的 jumpToMessage）。 */
  highlightId: number | null;
  /** id 大于该游标的新消息播一次轻柔落位入场（无需定时器摘除，零二次重渲染）。 */
  freshAfterId?: number;
  /** 当前频道首页是否仍在加载（慢网时延迟显示 RaricyLoader，不误显空态文案）。 */
  loadingChannel?: boolean;
  /** 是否处于从下往上波浪错峰入场阶段（首屏/切频道/回最新）。 */
  waveActive?: boolean;
  /** 我发的最后一条 —— 只有它画送达状态。 */
  lastMineId: number | null;
  /** 私聊：对方读到哪了。 */
  peerLastRead: number;
  currentUserId: string;
  /** 当前用户用户名：正文里 @到自己时整条高亮（ChatMessageItem 判定）。 */
  currentUsername: string;
  isAdmin: boolean;
  /** 私聊才画送达状态；大区不画（那里没有「对方读到哪」这个概念）。 */
  isDirect: boolean;
  /** 一条消息都没有时的空态文案（大区与私聊刻意不同）。 */
  emptyText: string;
  /**
   * 当前频道是否有生成中的临时行（渲染在列表组件之外，见 ChatApp）。
   * 只影响空态判定：有临时行时不显示「还没有消息」——它是布尔值，不会让
   * 每秒数次的快照更新穿透这层 memo。
   */
  hasGenerations?: boolean;
  /** 「已折叠 N 条 · 展开更早」——放回一页由 ChatApp 定（REVEAL_STEP 住那边）。 */
  onRevealOlder: () => void;
  onLoadOlder: () => void;
  /** 桌面右键 / 触屏长按 → 打开操作菜单（回复 / 复制 / 保存 / 删除）。 */
  onOpenMenu: (m: ChatMessageDTO, anchor: MessageMenuAnchor) => void;
  /** 单击正文（桌面）或长按菜单「详情与选字」 → 打开消息详情浮层。 */
  onOpenDetail: (m: ChatMessageDTO) => void;
  /** 触屏滑动气泡快速回复。 */
  onSwipeReply?: (m: ChatMessageDTO) => void;
  /** 触屏轻点正文：收起软键盘与输入坞浮层。 */
  onSurfaceTap?: () => void;
  onAvatarClick: (m: ChatMessageDTO, el: HTMLButtonElement) => void;
  /** 点回复摘要 → 跳到被引用的原消息。 */
  onJumpToReply: (messageId: number) => void;
  /** 点正文里的图床引用图 → 原位放大。 */
  onImageClick: (url: string) => void;
  /**
   * 正文异步编译 / 引用落位 / 媒体加载导致高度变化**之前**通知宿主记录位置
   * （宿主的「贴底才跟随」判定用变化前的快照）。必须是稳定引用。
   */
  onBeforeContentChange?: () => void;
  /**
   * 正文异步编译 / 引用落位 / 媒体加载导致高度变化后通知宿主（贴底才跟随）。
   * 必须是稳定引用：它会进 ChatMessageItem 的 memo 比较。
   */
  onContentChange?: () => void;
}

function ChatMessageListInner({
  messages,
  timeSepFlags,
  groupedFlags,
  folded,
  hasMore,
  loadingOlder,
  unreadAnchor,
  newCount,
  highlightId,
  freshAfterId = Number.POSITIVE_INFINITY,
  loadingChannel = false,
  waveActive = false,
  lastMineId,
  peerLastRead,
  currentUserId,
  currentUsername,
  isAdmin,
  isDirect,
  emptyText,
  hasGenerations = false,
  onRevealOlder,
  onLoadOlder,
  onOpenMenu,
  onOpenDetail,
  onSwipeReply,
  onSurfaceTap,
  onAvatarClick,
  onJumpToReply,
  onImageClick,
  onBeforeContentChange,
  onContentChange,
}: ChatMessageListProps) {
  const topButtonWaveDelay =
    waveActive && messages.length > 0 && messages.length <= WAVE_LIMIT
      ? waveDelayMs(messages.length)
      : null;

  return (
    <>
      {/* DOM 上限：超过 CAP 条时从顶部折叠（消息仍在内存里），
          顶部按钮点一下往下放一页 —— 避免长会话把上万个节点堆在 DOM 里 */}
      {folded > 0 ? (
        <button
          type="button"
          className={`chat-list__older numeric${topButtonWaveDelay !== null ? ' chat-wave-item' : ''}`}
          style={
            topButtonWaveDelay !== null
              ? ({ '--chat-wave-delay': `${topButtonWaveDelay}ms` } as CSSProperties)
              : undefined
          }
          onClick={onRevealOlder}
        >
          已折叠 {folded} 条，展开更早
        </button>
      ) : (
        hasMore &&
        messages.length > 0 && (
          <button
            type="button"
            className={`chat-list__older${topButtonWaveDelay !== null ? ' chat-wave-item' : ''}`}
            style={
              topButtonWaveDelay !== null
                ? ({ '--chat-wave-delay': `${topButtonWaveDelay}ms` } as CSSProperties)
                : undefined
            }
            onClick={onLoadOlder}
            disabled={loadingOlder}
            aria-busy={loadingOlder || undefined}
          >
            {loadingOlder ? (
              <>
                <ButtonSpinner /> 加载中…
              </>
            ) : (
              '加载更早的消息'
            )}
          </button>
        )
      )}
      {messages.length === 0 && !hasGenerations && (
        loadingChannel ? (
          <RaricyLoader size={36} variant="compact" delayMs={180} />
        ) : (
          <div className="chat-list__empty fade-enter">{emptyText}</div>
        )
      )}
      {messages.map((m, i, arr) => {
        const prev = i > 0 ? arr[i - 1] : null;
        const isFirstOfDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at);
        const showTimeSep = !!timeSepFlags[i];
        const timeSepText = showTimeSep ? fmtTimeSep(m.created_at, isFirstOfDay) : '';
        // 同人连续消息：仅在无中轴胶囊隔断（时间/拍一拍/新消息）且同人时合并头像。
        const grouped = groupedFlags[i];
        // 「以下是新消息」分隔线：进频道时的已读位置之后的第一条
        const showNewSep =
          newCount > 0 && unreadAnchor > 0 && m.id > unreadAnchor && (!prev || prev.id <= unreadAnchor);
        // 从下往上错峰延迟：最底一条 = 0ms（最先落位），覆盖整屏最多 WAVE_LIMIT 条。
        const fromBottom = arr.length - 1 - i;
        const waveDelay = waveActive && fromBottom < WAVE_LIMIT ? waveDelayMs(fromBottom) : null;
        return (
          <Fragment key={m.id}>
            {timeSepText && (
              <div
                className={`chat-date-sep${waveDelay !== null ? ' chat-wave-item' : ''}`}
                style={waveDelay !== null ? ({ '--chat-wave-delay': `${waveDelay}ms` } as CSSProperties) : undefined}
              >
                <span className="numeric">{timeSepText}</span>
              </div>
            )}
            {showNewSep && (
              <div
                className={`chat-list__new-sep${waveDelay !== null ? ' chat-wave-item' : ''}`}
                style={waveDelay !== null ? ({ '--chat-wave-delay': `${waveDelay}ms` } as CSSProperties) : undefined}
              >
                以下是新消息
              </div>
            )}
            <ChatMessageItem
              msg={m}
              isMine={m.author.id === currentUserId}
              isDirect={isDirect}
              canDelete={m.author.id === currentUserId || isAdmin}
              currentUserId={currentUserId}
              currentUsername={currentUsername}
              highlighted={highlightId === m.id}
              fresh={m.id > freshAfterId}
              waveDelayMs={waveDelay}
              grouped={grouped}
              receipt={m.id === lastMineId && isDirect ? (peerLastRead >= m.id ? 'read' : 'unread') : null}
              canSave={isDirect && !m.is_deleted && !m.pat}
              onOpenMenu={onOpenMenu}
              onOpenDetail={onOpenDetail}
              onSwipeReply={onSwipeReply}
              onSurfaceTap={onSurfaceTap}
              onAvatarClick={onAvatarClick}
              onJumpToReply={onJumpToReply}
              onImageClick={onImageClick}
              onBeforeContentChange={onBeforeContentChange}
              onContentChange={onContentChange}
            />
          </Fragment>
        );
      })}
    </>
  );
}

const ChatMessageList = memo(ChatMessageListInner);
export default ChatMessageList;
