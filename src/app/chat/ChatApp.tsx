'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import RaricyLoader from '@/app/components/RaricyLoader';
import Avatar from '@/app/components/Avatar';
import { confirmDialog } from '@/app/components/confirm';
import { usePresence } from '@/app/components/useExitTransition';
import { FEEDBACK_MS } from '@/lib/motion';
import { ArrowDown, ArrowRight, ChevronLeft, MessageCircle, User } from 'lucide-react';
import type { ChatChannelDTO, ChatMessageDTO, ChatStreamEvent } from '@/lib/chat-shared';
import {
  CHAT_LOBBY_ID,
  CHAT_LOBBY_TITLE,
  CHAT_DELETED_TEXT,
  CHAT_PREVIEW_MAX,
  CHAT_TEXT_MAX,
  CHAT_CAPTION_MAX,
  stripPreviewTokens,
} from '@/lib/chat-shared';
import { LS_KEY, COOKIE_NAME, COOKIE_MAX_AGE } from '@/lib/chat-sidebar-pref';
// 专注模式空态的「前往设置」锚点：与 /blog 横幅同源（零依赖模块，客户端可用）
import { FOCUS_MODE_SETTINGS_HREF } from '@/lib/focus-mode';
import NewChatModal from './NewChatModal';
import QuoteBlogModal from '../components/QuoteBlogModal';
import AvatarMenu, { type AvatarMenuAnchor } from './AvatarMenu';
import ChatMessageMenu, { type MessageMenuAnchor } from './ChatMessageMenu';
import ChatMessageDetail from './ChatMessageDetail';
import ImageLightbox from '../components/ImageLightbox';
import { isMentioned, markGroupedMessages, markTimeSeparators } from './ChatMessageItem';
import ChatMessageList from './ChatMessageList';
import ChatSidebar from './ChatSidebar';
import RichComposer, { type ComposerBlogQuote } from '../components/RichComposer';
import { usePendingImage } from '../components/usePendingImage';
import { insertAtCaret } from '../components/textarea-insert';
import ChatSearchModal, { SearchButton } from './ChatSearchModal';
import ChatGenerationItem from './ChatGenerationItem';
import ChatRmdProvider from './ChatRmdProvider';
import { useChatGenerations } from './useChatGenerations';
import { useChatScrollActivity } from './useChatScrollActivity';
import { useChatViewport } from './useChatViewport';

declare global {
  interface Window {
    showToast?: (message: string, type?: string) => void;
    /** base.js 暴露的顶栏提示刷新入口（/static/js/core/base.js） */
    updateNotificationCount?: () => void;
  }
}

function toast(message: string, type: string) {
  if (typeof window !== 'undefined' && window.showToast) window.showToast(message, type);
}

/**
 * 复制正文原文。`navigator.clipboard` 在非安全上下文（http 内网 / iframe 限制）里
 * 不可用，落到 textarea + execCommand 的老路 —— 与云剪贴板详情的复制按钮同一口径。
 */
async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 落到 fallback */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-999999px';
    ta.style.top = '-999999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * 低频对账间隔。实时消息走 SSE（/api/chat/stream），这里只负责「以服务端为准」的
 * 兜底：未读数、最后一条预览、别人新发起的会话、成员变更。SSE 断了也能靠它自愈。
 */
const RECONCILE_MS = 60_000;
/**
 * 「我正在看这个会话」报到间隔。
 *
 * 服务端据此在你被 @ 时不发通知（见 src/lib/chat-presence.ts），TTL 是这里的 2.5 倍
 * —— **改大等于让「在看」更容易判不出来**（判不出来就退回照常发通知，多打扰一次）。
 */
const VIEWING_PING_MS = 60_000;
/**
 * 移动端抽屉断点：与 _chat.scss 的 `@media (max-width: 992px)` 对齐。该宽度以下
 * 侧栏是抽屉（折叠态被 CSS 还原成常规宽度），折叠按钮在那里改关抽屉。
 */
const DRAWER_MAX_WIDTH = 992;
/** DOM 上限：同时在 DOM 里的消息条数（超出从顶部折叠，消息仍在内存里）。 */
const DOM_CAP = 300;
/** 折叠后点一次「展开更早」放回的条数。 */
const REVEAL_STEP = 50;
/** 跳转窗口：目标上下各留多少条上下文（约等于 loadOlder 的一页）。 */
const JUMP_CONTEXT = 50;
/**
 * 回前台补齐一次最多并进多少条（还要多要一条来判断后面还有没有）。
 *
 * 与 /api/chat/channels/:id/messages 的默认页大小同值，但**不能 import
 * CHAT_INITIAL_LIMIT** —— 那个常量在 chat-service.ts 里，客户端 import 会把
 * auth → next/headers 一起打进浏览器包。改服务端页大小时这里要跟着看一眼。
 */
const CATCHUP_LIMIT = 50;

type ApiEnvelope = { code: number; message: string; [k: string]: unknown };

async function api(url: string, init?: RequestInit): Promise<ApiEnvelope> {
  const isForm = init?.body instanceof FormData;
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
  });
  // 响应不是 JSON 只可能是「请求根本没到业务代码」：反代 413（图床超过
  // client_max_body_size）/ 网关 502 / 未捕获异常的 500 错误页。带上状态码，
  // 否则只剩一句「请求失败」，排查时无从下手。
  return (await res.json().catch(() => ({
    code: res.status,
    message: `请求失败（HTTP ${res.status}）`,
  }))) as ApiEnvelope;
}

/**
 * 顶栏提示刷新（2s 尾沿节流）。
 *
 * 讨论未读不进通知列表，而是顶栏「讨论」链接上的那个红点（见
 * /api/notifications/count 的 chatUnread），所以「读掉一条 / 来了新消息」都要让
 * 红点重算一次。节流是必要的：在讨论页连着收消息时每条都会触发一次已读上报，
 * 不节流等于每条消息多打一次计数接口。窗口内的请求不丢弃，而是**预约一次收尾
 * 刷新** —— 否则窗口里最后一次变更可能被吞掉（红点停在旧值，直到下一次 20s 心跳）。
 */
const BADGE_REFRESH_MS = 2_000;
let badgeRefreshedAt = 0;
let badgeRefreshTimer: ReturnType<typeof setTimeout> | null = null;
function refreshTopbarBadge() {
  if (typeof window === 'undefined' || !window.updateNotificationCount) return;
  const wait = BADGE_REFRESH_MS - (Date.now() - badgeRefreshedAt);
  if (wait <= 0) {
    badgeRefreshedAt = Date.now();
    window.updateNotificationCount();
    return;
  }
  if (badgeRefreshTimer) return;
  badgeRefreshTimer = setTimeout(() => {
    badgeRefreshTimer = null;
    badgeRefreshedAt = Date.now();
    window.updateNotificationCount?.();
  }, wait);
}

/**
 * 把「本地新建、双方还没发过消息」的私聊补回频道列表。
 *
 * 服务端列表刻意不含空会话（否则任何人点一下「发起私聊」，对方侧栏就凭空多出一行），
 * 但发起方本人要看得见自己刚建的会话 —— 这里从 pending 表补回，并顺手清掉已经在
 * 服务端列表里出现的条目（说明已有消息，此后以服务端为准）。
 */
function withPendingDirects(
  list: ChatChannelDTO[],
  pending: Map<string, ChatChannelDTO>
): ChatChannelDTO[] {
  if (pending.size === 0) return list;
  for (const id of [...pending.keys()]) {
    if (list.some((c) => c.id === id)) pending.delete(id);
  }
  const missing = [...pending.values()].filter((p) => !list.some((c) => c.id === p.id));
  if (!missing.length) return list;
  // 插在大区之后：与「新建会话排在私聊最前」的预期一致，且对账前后位置稳定
  const at = list.findIndex((c) => c.kind === 'lobby');
  const insertAt = at >= 0 ? at + 1 : 0;
  return [...list.slice(0, insertAt), ...missing, ...list.slice(insertAt)];
}

/**
 * 侧栏预览文案。口径与服务端 listChannelsForUser 保持一致（拍一拍 / [图片] / [博客] /
 * 截断），这样 SSE 推送本地累加的预览与下一次对账拉回的服务端预览不会跳变。
 */
function previewOfMessage(m: ChatMessageDTO): string {
  if (m.pat) return `拍了拍 ${m.pat.target_name}`;
  // 内联 token 换成短标记（表情 → [表情]、名片 → @张三），与既有的 [图片]/[博客] 同口径。
  // 以前这里与服务端那份是**两份约定**（注释互相指着对方），现在两处都走 chat-shared 的
  // stripPreviewTokens —— 漂不动了。
  const collapsed = stripPreviewTokens(m.content).replace(/\s+/g, ' ').trim();
  const display = collapsed || (m.image ? '[图片]' : m.blog ? '[博客]' : '');
  return display.length > CHAT_PREVIEW_MAX ? `${display.slice(0, CHAT_PREVIEW_MAX)}…` : display;
}

/**
 * 该会话有没有未读提示（侧栏角标 / 汉堡红点共用同一口径）。
 * 私聊认未读条数；大区只认「未读里 @ 到我」—— 与服务端 listChannelsForUser
 * 的 mention_count 一致，客户端本地累加（SSE）也走这里。
 */
function hasUnreadMark(c: ChatChannelDTO): boolean {
  return c.kind === 'lobby' ? (c.mention_count ?? 0) > 0 : c.unread_count > 0;
}

/** 清掉某频道的未读提示（大区的 @ 计数一并清零，别留下一个孤零零的红点）。 */
function clearUnreadMark(c: ChatChannelDTO): ChatChannelDTO {
  return c.kind === 'lobby'
    ? { ...c, unread_count: 0, mention_count: 0 }
    : { ...c, unread_count: 0 };
}


// ── 主组件 ──────────────────────────────────────────────────────────────────

export default function ChatApp({
  currentUserId,
  currentUsername,
  isAdmin,
  initialChannel,
  initialMessage,
  initialSidebarCollapsed = false,
  initialLobbyBlocked = false,
}: {
  currentUserId: string;
  currentUsername: string;
  isAdmin: boolean;
  initialChannel: string | null;
  /**
   * 深链目标消息（`/chat?channel=…&message=…`，来自「保存的消息」）。
   * 只在挂载时读一次；与 initialChannel 一起决定首屏选中哪个频道并跳到哪条消息。
   */
  initialMessage?: number | null;
  /** SSR 首屏折叠态：/chat 服务端页读 chat_sidebar_collapsed cookie 传入（见 chat-sidebar-pref.ts） */
  initialSidebarCollapsed?: boolean;
  /**
   * 大区是否被专注模式屏蔽的首屏值（服务端按 isFocusLobbyBlocked(user) 传入）：
   * 默认不落大区、大区行不可用。
   * ⚠️ 它是**SSR 冻住的**，另一标签页改了「屏蔽大区」它不会变 —— 所以只当初始值用，
   * 要判「现在大区是否可用」看下面的 `lobbyBlocked`。
   */
  initialLobbyBlocked?: boolean;
}) {
  const router = useRouter();

  const [channels, setChannels] = useState<ChatChannelDTO[]>([]);
  const [activeId, setActiveId] = useState<string | null>(initialChannel);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  /** 当前频道里「我保存过的消息 id」—— 消息菜单里「保存 / 已保存」的显示依据。 */
  const [savedIds, setSavedIds] = useState<Set<number>>(() => new Set());
  const [hasMore, setHasMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState('');
  // 待发图片（选图 / 上传 / 校验的共用逻辑，与评论区同一套）
  const { pendingImage, uploadingImage, pickImage, pickFromLibrary, clearImage } =
    usePendingImage(toast);
  const [replyTarget, setReplyTarget] = useState<ChatMessageDTO | null>(null);
  /** 引用博客草稿（单附件：再选即替换） */
  const [blogQuote, setBlogQuote] = useState<ComposerBlogQuote | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  /** 未读新消息条数（「N 条新消息」浮标 + 「以下是新消息」分隔线的开关）。 */
  const [newCount, setNewCount] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [newChatInitialQuery, setNewChatInitialQuery] = useState('');
  /** 侧栏草稿预览镜像（仅在切频道 / 发送时同步，不因打字触发侧栏重渲染） */
  const [draftPreviews, setDraftPreviews] = useState<Record<string, string>>({});
  const sidebarSearchRef = useRef<HTMLInputElement>(null);
  /** 头像选项框：锚点信息（头像按钮矩形）在点击瞬间实测 */
  const [avatarMenu, setAvatarMenu] = useState<
    { author: ChatMessageDTO['author']; anchor: AvatarMenuAnchor } | null
  >(null);
  /**
   * 消息操作菜单（回复 / 复制 / 保存 / 删除）：桌面右键或触屏长按唤出。
   * 只存「哪条消息 + 菜单锚点」，可用动作在渲染时按当前消息与频道现算 —— 保存态
   * 会随 savedIds 变，存快照会在菜单开着时拿到旧值。
   */
  const [messageMenu, setMessageMenu] = useState<
    { msg: ChatMessageDTO; anchor: MessageMenuAnchor } | null
  >(null);
  /** 消息详情浮层（单击正文打开）：存整条消息，关闭即清空。 */
  const [messageDetail, setMessageDetail] = useState<ChatMessageDTO | null>(null);
  /**
   * 有浮层开着时禁止「正文异步编译后自动贴底」。
   *
   * RMD 编译 / 引用落位 / 图片加载会晚于右键菜单打开；此时自动 scrollToBottom
   * 会触发列表滚动，菜单按既有规则收起 —— 表现为「右键后菜单闪一下就没」。
   * 浮层状态用 ref 镜像，避免回调引用变化穿透 ChatMessageList 的 memo。
   */
  const overlayOpen =
    messageMenu !== null || messageDetail !== null || avatarMenu !== null;
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = overlayOpen;
  // 打开浮层的回调里还要同步置 true：异步编译可能抢在菜单 commit 前触发
  // 「贴底跟随」，滚动事件随后到达会把刚挂上的菜单收掉（右键后闪一下就没）。
  const markOverlayOpen = useCallback(() => {
    overlayOpenRef.current = true;
  }, []);
  /** 切频道时收起旧频道的菜单 / 详情，避免它们挂在新频道上。 */
  const closeMessageOverlays = useCallback(() => {
    setMessageMenu(null);
    setMessageDetail(null);
    setAvatarMenu(null);
  }, []);
  /**
   * 用户主动滚动（滚轮 / 触摸）后的保护窗。
   *
   * 正文异步编译完成时 `isNearBottom()` 可能还是滚动前的旧位置：用户刚往上翻，
   * 回调却看到「还在底部」并把列表拽回去。保护窗内一律不自动跟随，把滚动权
   * 交还给用户；窗口很短，不影响「贴底时新内容继续跟随」。
   */
  const userScrollUntilRef = useRef(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** 递增信号：轻点消息列表空白/气泡时通知 RichComposer 一键收起表情与「+」面板 */
  const [composerDismissTick, setComposerDismissTick] = useState(0);
  const dismissComposerOverlays = useCallback(() => {
    const activeEl = document.activeElement;
    if (activeEl && activeEl === textareaRef.current) {
      textareaRef.current?.blur();
    }
    setComposerDismissTick((n) => n + 1);
  }, []);
  /** 首次频道列表加载完成（区分「加载中」与「专注模式空态」） */
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  /** 首屏加载失败原因；null = 没失败。失败不能与「加载中」同形（见主区渲染）。 */
  const [loadError, setLoadError] = useState<string | null>(null);
  /** 点「重试」时自增，重新触发首屏加载 effect。 */
  const [retryTick, setRetryTick] = useState(0);
  /** 当前会话的消息搜索弹窗 */
  const [searchOpen, setSearchOpen] = useState(false);
  /** 正在输入的人（仅当前频道，3.5 秒无新信号自动移除） */
  const [typingNames, setTypingNames] = useState<string[]>([]);

  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const textRef = useRef(text);
  textRef.current = text;
  /** newCount 的镜像：滚动是高频原生事件，回调里要读最新值，但不必因它重建监听。 */
  const newCountRef = useRef(newCount);
  newCountRef.current = newCount;
  /** 按频道暂存输入框草稿：切走时存、切回时恢复（否则给 A 打一半切到 B 会误发）。 */
  const draftsRef = useRef<Map<string, string>>(new Map());
  /**
   * 首屏初始频道，只在挂载时读一次。
   *
   * URL 里的 `?channel=` 是**应用自己写进去的镜像**（切频道时 router.replace），
   * 不是驱动源 —— 若把它留在「首次加载」effect 的依赖里，每次切频道都会重跑
   * 首次加载：拉一次 /api/chat/poll 再整表替换 channels。而服务端列表**不含
   * 双方都还没发过消息的私聊**（防骚扰，见 listChannelsForUser），于是刚发起的
   * 私聊被冲掉、选中态退回大区 —— 表现为「发起私聊要点两次才成功」（第二次
   * 点的用户相同 → router.replace 目标 URL 没变 → effect 不重跑，才侥幸留下）。
   */
  const initialChannelRef = useRef(initialChannel);
  /**
   * 深链目标消息，也只在挂载时读一次。
   *
   * 【它必须和 initialChannel 一起才成立】`/chat?channel=X&message=N` 两个参数缺一不可：
   * 只有 message 没有 channel 时无法知道去哪找（消息 id 全局唯一，但跳转需要频道上下文
   * 才能按 before/after 拉窗口）。两者都在时才在首屏消息落地后调用 jumpToMessage。
   */
  const initialMessageRef = useRef(initialMessage ?? null);
  /**
   * 首屏深链待办：poll 选好频道、消息落地后由下面的 effect 消费。
   * 存 ref 而不是 state —— 它只消费一次，且设置时机早于消息提交，不需要触发渲染。
   */
  const pendingDeepLinkRef = useRef<{ channelId: string; messageId: number } | null>(null);
  /** savedIds 的镜像：保存/取消的快速连点要读最新值，不能等下一次渲染。 */
  const savedIdsRef = useRef(savedIds);
  savedIdsRef.current = savedIds;
  /**
   * 本地新建、双方还没发过消息的私聊。服务端列表不返回空会话，对账
   * （reconcile）整表替换时要把它们补回侧栏，否则发起私聊后最多 60 秒
   * （或窗口一失焦再聚焦）那一行就自己消失了。频道一旦在服务端列表里出现
   * （有消息了）即从此表移除，之后以服务端为准。
   */
  const pendingDirectRef = useRef<Map<string, ChatChannelDTO>>(new Map());
  /** 本地已读地板：频道 → 已确认读到的最新消息 id（用于压制对账响应造成的未读回跳）。 */
  const readFloorRef = useRef<Map<string, number>>(new Map());
  /** 图片原位放大的覆盖层（点消息里的图不再新开窗口） */
  const [lightbox, setLightbox] = useState<{ url: string } | null>(null);
  /** 跳转高亮：当前被锚点/搜索命中的消息 id（2 秒后自动清除）。 */
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * 仅 id > freshAfterId 的消息视为「实时新到达 / 刚发送」，播一次柔顺落位动画。
   * 每次整页加载/切频道/跳转窗口时刷新为当批最大 id；不用定时器摘除，零二次重渲染。
   */
  const [freshAfterId, setFreshAfterId] = useState<number>(Number.POSITIVE_INFINITY);
  /** 频道首页正在加载（区分「拉取中」与「真无消息」空态）。 */
  const [loadingChannel, setLoadingChannel] = useState(true);
  /** 首屏/切频道/回最新落地时，底部可见气泡自下而上错峰入场，1050ms 后自动摘除。 */
  const [waveActive, setWaveActive] = useState(false);
  const waveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerMessageWave = useCallback(() => {
    if (waveTimerRef.current) clearTimeout(waveTimerRef.current);
    setWaveActive(true);
    waveTimerRef.current = setTimeout(() => {
      waveTimerRef.current = null;
      setWaveActive(false);
    }, 1260);
  }, []);
  /** DOM 上限：从顶部折叠掉的消息条数（内存里仍在）。 */
  const [foldedCount, setFoldedCount] = useState(0);
  /**
   * 历史视图：列表停在一段久远的消息上，而不是最新那段（搜索 / 回复跳转跳远了才会进）。
   *
   * 进入后新消息**不并进列表** —— 列表里没有中间那一段，并进来等于在窗口边缘接出
   * 一条时间不连续的消息；改为只计「N 条新消息」，由浮标 / 发消息换回最新一页。
   */
  const [historyView, setHistoryView] = useState(false);
  const historyViewRef = useRef(historyView);
  historyViewRef.current = historyView;
  /** 进入频道时的已读位置：「以下是新消息」分隔线的锚点。 */
  const unreadAnchorRef = useRef(0);
  /** 上次上报「正在输入」的时刻（客户端 2 秒节流，服务端另有 3 秒兜底） */
  const lastTypingSentRef = useRef(0);
  /** `${channelId}:${userId}` → 自动淡出定时器 */
  const typingTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastIdRef = useRef<number>(0);
  const viewTokenRef = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /**
   * 整屏工作台根元素（.chat-page）。仅用于软键盘让位：`useChatViewport` 会把可视区
   * 下沿写进它的 `--chat-vv-bottom`（见 useChatViewport.ts）。不参与任何其它逻辑。
   */
  const pageRef = useRef<HTMLDivElement>(null);
  useChatViewport(pageRef);

  // ── 移动端抽屉跟手滑移手势（左缘右滑拉出 / 抽屉与遮罩左滑关闭）──────────────
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const anyModalOpenRef = useRef(false);
  anyModalOpenRef.current =
    modalOpen || searchOpen || quoteOpen || lightbox !== null || overlayOpen;

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    let mode: 'open' | 'close' | null = null;
    let locked = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastT = 0;
    let vx = 0;
    let drawerW = 304;

    const getEls = () => ({
      sb: page.querySelector<HTMLElement>('.chat-sidebar'),
      scrim: page.querySelector<HTMLElement>('.chat-drawer-scrim'),
    });

    const cleanupDrag = () => {
      const { sb, scrim } = getEls();
      if (sb) {
        sb.style.transition = '';
        sb.style.transform = '';
      }
      if (scrim) {
        scrim.style.transition = '';
        scrim.style.opacity = '';
        scrim.style.pointerEvents = '';
      }
      mode = null;
      locked = false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (window.innerWidth > DRAWER_MAX_WIDTH) return;
      if (anyModalOpenRef.current) return;
      const t = e.touches[0];
      const isOpen = drawerOpenRef.current;
      if (!isOpen) {
        // 仅在左缘 28px 触发右滑拉出，绝不和气泡水平滑动冲突
        if (t.clientX > 28) return;
        mode = 'open';
      } else {
        mode = 'close';
      }
      const { sb } = getEls();
      drawerW = sb?.offsetWidth || 304;
      locked = false;
      startX = t.clientX;
      startY = t.clientY;
      lastX = t.clientX;
      lastT = performance.now();
      vx = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!mode || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (!locked) {
        if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
          mode = null;
          return;
        }
        if (mode === 'open' && dx > 10 && dx > Math.abs(dy) * 1.4) {
          locked = true;
        } else if (mode === 'close' && dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          locked = true;
        } else {
          return;
        }
        const { sb, scrim } = getEls();
        if (sb) sb.style.transition = 'none';
        if (scrim) {
          scrim.style.transition = 'none';
          scrim.style.pointerEvents = 'auto';
        }
      }

      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      vx = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastT = now;

      const progress =
        mode === 'open'
          ? Math.max(0, Math.min(1, dx / drawerW))
          : Math.max(0, Math.min(1, 1 + dx / drawerW));
      const { sb, scrim } = getEls();
      if (sb) {
        sb.style.transform = `translate3d(${((progress - 1) * drawerW).toFixed(1)}px, 0, 0)`;
      }
      if (scrim) {
        scrim.style.opacity = progress.toFixed(3);
      }
    };

    const onTouchEnd = () => {
      if (!mode) return;
      const wasLocked = locked;
      const curMode = mode;
      const dx = lastX - startX;
      cleanupDrag();
      if (!wasLocked) return;
      if (curMode === 'open') {
        if (dx > Math.min(84, drawerW * 0.28) || vx > 0.35) {
          textareaRef.current?.blur();
          setDrawerOpen(true);
        }
      } else if (curMode === 'close') {
        if (-dx > Math.min(84, drawerW * 0.28) || vx < -0.35) {
          setDrawerOpen(false);
        }
      }
    };

    page.addEventListener('touchstart', onTouchStart, { passive: true });
    page.addEventListener('touchmove', onTouchMove, { passive: false });
    page.addEventListener('touchend', onTouchEnd, { passive: true });
    page.addEventListener('touchcancel', cleanupDrag, { passive: true });
    return () => {
      cleanupDrag();
      page.removeEventListener('touchstart', onTouchStart);
      page.removeEventListener('touchmove', onTouchMove);
      page.removeEventListener('touchend', onTouchEnd);
      page.removeEventListener('touchcancel', cleanupDrag);
    };
  }, []);

  /**
   * 列表滚动活跃度：wheel / touchmove / 高速 scroll 期间暂停 RMD 编译派发，
   * 减速或停止 180ms 后恢复（见 useChatScrollActivity.ts）。document 捕获按
   * target 过滤，不产生 state，也不依赖列表元素的挂载时机。
   */
  useChatScrollActivity(activeId);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeId) ?? null,
    [channels, activeId]
  );

  // ── 列表高度收缩自动跟底（软键盘弹起 / 表情面板展开 / 附件条出现时防遮挡最新消息）──
  // 必须依赖 activeChannel?.id：首屏加载时 activeId 已有初始值但 activeChannel 仍为 null，
  // .chat-list 尚未挂载；等 activeChannel 落地挂载列表后再绑定 ResizeObserver。
  const activeChannelId = activeChannel?.id ?? null;
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let prevHeight = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const nextHeight = el.clientHeight;
      if (prevHeight > 0 && nextHeight > 0 && nextHeight < prevHeight) {
        const prevDistFromBottom = el.scrollHeight - el.scrollTop - prevHeight;
        if (
          prevDistFromBottom < 140 &&
          !historyViewRef.current &&
          !overlayOpenRef.current &&
          pendingJumpRef.current === null &&
          jumpSettleTimerRef.current === null
        ) {
          el.scrollTop = Math.max(0, el.scrollHeight - nextHeight);
        }
      }
      prevHeight = nextHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeChannelId]);

  /**
   * 当前大区是否不可用：SSR 的首屏值 **或** 频道列表里出现了不可用的行。
   * 后者才是「现在」的真相 —— poll 每 60 秒整表替换一次，另一标签页打开
   * 「屏蔽大区」时这边会随之看到一行 `disabled`。只用 initialLobbyBlocked 的话，
   * 主区空态会永远停在「加载中…」（与侧栏那句「暂无会话」互相打架），因为它认的是
   * 冻住的首屏值。
   */
  const lobbyBlocked = initialLobbyBlocked || channels.some((c) => c.disabled);

  /**
   * 任何一个会话有未读提示 → 移动端汉堡按钮上标红点。抽屉拉开时红点隐藏
   * （列表里已经看得见角标，汉堡上再来一个就重复了）。
   */
  const anyUnreadMark = useMemo(() => channels.some(hasUnreadMark), [channels]);

  // DOM 上限：只渲染最后 (总条数 − 折叠数) 条。
  // 自动折叠只增不减（展开由按钮主动减），切频道时 messages 归零 → 折叠数自动失效。
  // 已读回执只标「我发出的最后一条」（私聊里最有用，且不需要逐条渲染状态）
  const lastMineId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].author.id === currentUserId) return messages[i].id;
    }
    return null;
  }, [messages, currentUserId]);
  const peerLastRead = activeChannel?.peer_last_read_message_id ?? 0;

  const maxFold = Math.max(0, messages.length - DOM_CAP);
  const folded = Math.min(foldedCount, maxFold);
  const visibleMessages = useMemo(
    () => (folded > 0 ? messages.slice(folded) : messages),
    [messages, folded]
  );

  /**
   * 中轴时间胶囊与连续头像合并（同源计算）：
   * 同一个人连续发言时，只在无中轴胶囊隔断（时间戳 / 拍一拍 / 以下是新消息）时合并头像；
   * 中间出现任意中轴胶囊即重新发起新头像。与 visibleMessages 一样 memo 掉，不穿透列表渲染。
   */
  const timeSepFlags = useMemo(() => markTimeSeparators(visibleMessages), [visibleMessages]);
  const groupedFlags = useMemo(
    () =>
      markGroupedMessages(visibleMessages, {
        timeSeparators: timeSepFlags,
        unreadAnchor: newCount > 0 ? unreadAnchorRef.current : 0,
      }),
    [visibleMessages, timeSepFlags, newCount]
  );

  /**
   * 「已折叠 N 条 · 展开更早」：放回一页。
   *
   * 【为什么是 useCallback】它作为 prop 传给 ChatMessageList，而那个 memo 是**按引用**
   * 比的 —— 每次渲染新建一个箭头函数会让它永远不命中（于是静默退回「输入框一响、
   * 整棵列表跟着重建」）。REVEAL_STEP 的语义留在这里：折叠量是 ChatApp 的 state。
   */
  const revealOlder = useCallback(() => {
    setFoldedCount((c) => Math.max(0, c - REVEAL_STEP));
  }, []);

  /**
   * 自动折叠：列表**尾部**长了多少条，就把折叠量往上推多少条。
   *
   * 【为什么不是「不到 maxFold 就设成 maxFold」】那是每次渲染都往上钳一次 ——
   * 「展开更早」刚减下去的值，下一拍 effect 又钳回原位：按钮点了没反应，只在中间那一帧
   * 闪一下（用户报的就是这个）。这里跟的是「长了多少」，不是「离上限差多少」。
   *
   * 【为什么只认尾部】首条变了 = 头部拼进了历史（「加载更早」拉回来的），那批正是用户
   * 点名要看的，顺手折掉等于那一下点击什么也没发生。整表替换（切频道 / 回最新 / resync）
   * 各自有 setFoldedCount(0)，也不该按增量算。
   */
  const foldMarkRef = useRef<{ first: number | null; len: number }>({ first: null, len: 0 });
  useEffect(() => {
    const prev = foldMarkRef.current;
    const first = messages[0]?.id ?? null;
    foldMarkRef.current = { first, len: messages.length };
    if (first == null || first !== prev.first || messages.length <= prev.len) return;
    setFoldedCount((c) => c + (messages.length - prev.len));
  }, [messages]);

  // ── 侧栏折叠偏好（对齐 blog.sort 的镜像模型）──────────────────────────────
  // localStorage 长命记忆；cookie（chat_sidebar_collapsed，只存 '1'=折叠）是 SSR
  // 可见镜像，/chat 首屏由服务端按 cookie 直出折叠态，不再「先展开再折叠」跳变。
  // 折叠/展开切换双写；cookie 缺失 + LS='1' 只在旧存量（cookie 镜像引入前或
  // ITP 清 cookie 后）时补建并折叠一次 —— 此后 SSR 首帧即折叠，不再翻转。
  const lsCollapsed = (): boolean => {
    try {
      return localStorage.getItem(LS_KEY) === '1';
    } catch {
      return false; // 隐私模式/被禁 → 放弃记忆，按默认展开走
    }
  };
  const cookieCollapsed = (): boolean => {
    try {
      return document.cookie.split('; ').some((c) => c.startsWith(`${COOKIE_NAME}=1`));
    } catch {
      return false;
    }
  };
  const writeCookie = (collapsed: boolean) => {
    try {
      document.cookie = collapsed
        ? `${COOKIE_NAME}=1; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
        : `${COOKIE_NAME}=; Path=/; SameSite=Lax; Max-Age=0`;
    } catch {
      // cookie 不可用 → 放弃镜像，行为同旧版（每次进入折叠一次）
    }
  };
  const persistCollapsed = (collapsed: boolean) => {
    try {
      localStorage.setItem(LS_KEY, collapsed ? '1' : '0');
    } catch {
      // localStorage 不可用 → 本次会话内折叠仍生效，只是不记忆
    }
    writeCookie(collapsed);
  };

  useEffect(() => {
    if (!cookieCollapsed() && lsCollapsed()) {
      writeCookie(true); // 先补 cookie：StrictMode 双跑时第二次已命中 cookie，幂等
      setSidebarCollapsed(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 已读 ────────────────────────────────────────────────────────────────
  /**
   * 每频道的读上报状态：`inFlight` = 已有一条在飞，`pending` = 在飞期间收到的最新 id。
   *
   * 读游标在服务端已**只增不减**（markChannelRead 用条件更新，重放旧 id 不会把它退回去），
   * 这层「在飞合并」因此不再是正确性补丁，而是省请求：一串连收里只有最后一条会真正推进
   * 游标，中间的请求纯属白打（私聊还会多推一串 read 回执）；回前台补齐一整页消息时，
   * 这种合并能把几十个请求收成 1–2 个。本地地板 / 清角标 / 顶栏红点照常推进。
   */
  const readReportRef = useRef<{ inFlight: Set<string>; pending: Map<string, number> }>({
    inFlight: new Set(),
    pending: new Map(),
  });

  const markRead = useCallback(
    async (channelId: string, upTo: number) => {
      if (!upTo || !document.hasFocus() || document.hidden) return;
      // 本地已读地板：对账返回的未读数若还没反映这次已读，就用它压成 0，
      // 避免「刚清掉的徽标被一个更早发出的响应盖回来」的闪烁。
      readFloorRef.current.set(channelId, upTo);
      const st = readReportRef.current;
      if (st.inFlight.has(channelId)) {
        if (upTo > (st.pending.get(channelId) ?? 0)) st.pending.set(channelId, upTo);
        return;
      }
      st.inFlight.add(channelId);
      try {
        let target = upTo;
        while (target) {
          await api(`/api/chat/channels/${channelId}/read`, {
            method: 'POST',
            body: JSON.stringify({ message_id: target }),
          });
          setChannels((prev) =>
            prev.map((c) => (c.id === channelId ? clearUnreadMark(c) : c))
          );
          // 顶栏「讨论」红点跟着熄（讨论未读归它）
          refreshTopbarBadge();
          // 补发在飞期间攒下的那个 id（只认更大的：更小的报上去等于把游标退回去）
          const next = st.pending.get(channelId) ?? 0;
          st.pending.delete(channelId);
          target = next > target ? next : 0;
        }
      } catch {
        /* 已读失败不阻塞 */
      } finally {
        st.inFlight.delete(channelId);
        st.pending.delete(channelId);
      }
    },
    []
  );

  /**
   * 精确闭式临界阻尼弹簧滚底控制器（ω = 16 rad/s，ζ = 1 永不过冲）：
   * - 初速度为 0，C1 速度连续：起手温柔加速、中段流畅、末段丝柔收敛，杜绝纯指数阻尼首帧暴跳；
   * - 每帧动态追踪最新 `scrollHeight - clientHeight`，连发消息或 RMD 编译/图片增高时
   *   保持当前位置与速度无缝续接，零顿挫、零重启、零二段跳；
   * - 用户一旦主动滚动（wheel / touchmove / 拖滑块）或外部修改 scrollTop 立即中断交还控制权；
   * - `behavior === 'auto'`（首屏 / 切频道 / 重载）先停动画再同步瞬移到底。
   */
  const bottomScrollRef = useRef<{
    rafId: number;
    lastTime: number;
    pos: number;
    vel: number;
    written: number;
    hasWritten: boolean;
  }>({ rafId: 0, lastTime: 0, pos: 0, vel: 0, written: 0, hasWritten: false });

  const stopBottomScroll = useCallback(() => {
    const st = bottomScrollRef.current;
    if (st.rafId) {
      cancelAnimationFrame(st.rafId);
      st.rafId = 0;
    }
    st.lastTime = 0;
    st.vel = 0;
    st.hasWritten = false;
  }, []);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      const el = listRef.current;
      if (!el) return;
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (behavior !== 'smooth' || reduced) {
        stopBottomScroll();
        el.scrollTop = el.scrollHeight;
        return;
      }

      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (maxScroll <= 1 || Math.abs(maxScroll - el.scrollTop) < 0.75) {
        stopBottomScroll();
        el.scrollTop = maxScroll;
        return;
      }

      const st = bottomScrollRef.current;
      // 已经在滑行中 → 保持当前位置与速度，下一帧自动平滑续接最新 maxScroll
      if (st.rafId) return;
      st.pos = el.scrollTop;
      st.vel = 0;
      st.written = el.scrollTop;
      st.hasWritten = false;
      st.lastTime = performance.now();

      const OMEGA = 18;
      const step = (now: number) => {
        const list = listRef.current;
        if (!list || !list.isConnected) {
          stopBottomScroll();
          return;
        }
        // 外部代码或用户拖动滚动条改写了 scrollTop → 立即交还控制权
        if (st.hasWritten && Math.abs(list.scrollTop - st.written) > 3) {
          stopBottomScroll();
          return;
        }
        const target = Math.max(0, list.scrollHeight - list.clientHeight);
        // 首帧钳位 ≤16ms 防 React 挂载卡帧导致首跳；后续帧放宽至 ≤32ms 避免低帧率设备变慢放
        const maxDt = st.hasWritten ? 0.032 : 0.016;
        const dt = Math.min(Math.max((now - st.lastTime) / 1000, 0.001), maxDt);
        st.lastTime = now;

        const d = st.pos - target;
        const exp = Math.exp(-OMEGA * dt);
        const c2 = st.vel + OMEGA * d;
        st.pos = target + (d + c2 * dt) * exp;
        st.vel = (st.vel - c2 * OMEGA * dt) * exp;

        if (Math.abs(target - st.pos) < 0.75 && Math.abs(st.vel) < 14) {
          list.scrollTop = target;
          stopBottomScroll();
          return;
        }
        list.scrollTop = st.pos;
        st.written = list.scrollTop;
        st.hasWritten = true;
        st.rafId = requestAnimationFrame(step);
      };

      st.rafId = requestAnimationFrame(step);
    },
    [stopBottomScroll]
  );

  /** 命中高亮：亮 2 秒后自动清除（跳转的收尾动作，见 jumpToMessage）。 */
  const flashHighlight = useCallback((messageId: number) => {
    setHighlightId(messageId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightId(null), 2000);
  }, []);

  /**
   * 待执行的「滚到底」请求（null = 没有）。见 scrollAfterCommit。
   */
  const scrollAfterCommitRef = useRef<ScrollBehavior | null>(null);

  /**
   * 请求「下一次 messages 提交后滚到底」。
   *
   * 【为什么不能直接 rAF】React 的提交走调度器（并发渲染还会分片让出主线程），
   * rAF 回调完全可能早于提交执行 —— 那一刻 DOM 还是旧的（首次进入频道时列表甚至
   * 是空的），scrollTo 到旧的 scrollHeight 等于没滚，于是停在顶部（实测：手机
   * CPU 降速 4× 必现，scrollHeight 从 550 涨到 2830 而 scrollTop 一直是 0）。
   * 记成待办交给下面的 layout effect：它在提交后、绘制前执行，DOM 一定是最新的，
   * 也不会闪。调用方需保证**本次操作确实会改 messages**，否则待办会留到下一次
   * 提交才执行（把用户从历史里拽回底部）。
   */
  const scrollAfterCommit = useCallback((behavior: ScrollBehavior = 'auto') => {
    scrollAfterCommitRef.current = behavior;
  }, []);

  /**
   * 跳转待办：下次 messages 提交后滚到某条消息。
   *
   * 【为什么同样不能用 rAF】与 scrollAfterCommit 同因 —— 见那边的注解。跳转还多一层：
   * 目标节点是**这次提交**才渲染出来的（窗口替换），rAF 早于提交时 querySelector 直接
   * 找不到节点，表现是「点了搜索结果什么也没发生」。
   */
  const pendingJumpRef = useRef<{ channelId: string; messageId: number } | null>(null);

  /** 跳转落位兜底的定时器（见 ensureJumpLands）。 */
  const jumpSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * 跳转的**落位保证**：平滑滚动是一段可以被打断的动画，这里补一次瞬移。
   *
   * 【为什么需要】`scrollIntoView({behavior:'smooth'})` 在跳转这一刻特别脆：列表刚
   * 整段换成新窗口，行里的异步内容（图床图、用户名片）紧接着才落地，而这段距离动辄
   * 几千像素、动画要跑几百毫秒 —— 期间**任何一次重渲染都可能让浏览器放弃它**。
   * 结果是列表停在窗口顶部、目标行在屏幕外：用户搜到一条消息、点进去，却没被带过去。
   * 实测（e2e 全量跑，只有整轮跑才复现）：`toBeInViewport` 报 viewport ratio 0，
   * 翻帧看列表停在窗口开头，目标在几十条之外。
   *
   * 平滑滚动是**观感**，落到目标才是**功能**。所以动画过后核一次：目标行没有完整落在
   * 列表可视区里就立即对齐（不带 behavior = 瞬移），把功能兜住。
   *
   * 【取舍】这段时间里用户自己滚开了也会被拽回目标 —— 但那是「刚点了搜索结果」的
   * 几百毫秒内，把他带回刚点的目标是对的。定时器只在跳转时挂一次，且用 isConnected
   * 与频道切换兜底（切走了就什么都不做）。
   */
  const ensureJumpLands = useCallback((el: HTMLElement) => {
    if (jumpSettleTimerRef.current) clearTimeout(jumpSettleTimerRef.current);
    jumpSettleTimerRef.current = setTimeout(() => {
      jumpSettleTimerRef.current = null;
      const list = listRef.current;
      if (!list || !el.isConnected) return; // 已被换掉（切频道 / 又跳了一次）
      const row = el.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      if (row.top >= box.top && row.bottom <= box.bottom) return; // 落位了
      el.scrollIntoView({ block: 'center' });
    }, 400);
  }, []);

  useLayoutEffect(() => {
    const jump = pendingJumpRef.current;
    // 频道对不上 = 拉取期间切了频道，这条待办已经作废：既不能滚，也不能吃掉
    // 切频道那次提交挂上的「滚到底」（见 commitMessages → scrollAfterCommit）。
    if (jump && jump.channelId === activeRef.current) {
      pendingJumpRef.current = null;
      scrollAfterCommitRef.current = null; // 跳转优先，别让更早挂上的「滚到底」在下次提交时补刀
      const el = listRef.current?.querySelector<HTMLElement>(
        `[data-message-id="${jump.messageId}"]`
      );
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        flashHighlight(jump.messageId);
        ensureJumpLands(el);
      }
      return;
    }
    const behavior = scrollAfterCommitRef.current;
    if (behavior === null) return;
    // 浮层打开时先不滚：滚动会收起菜单 / 详情。待办保留，等浮层关闭后由
    // 后面同名的 layout effect 消费；切频道会先 closeMessageOverlays。
    if (overlayOpenRef.current) return;
    scrollAfterCommitRef.current = null;
    scrollToBottom(behavior);
  }, [messages, scrollToBottom, flashHighlight, ensureJumpLands]);

  const isNearBottom = useCallback(() => {
    if (bottomScrollRef.current.rafId !== 0) return true;
    const el = listRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  }, []);

  // 浮层关闭后再消费被延后的「滚到底」：发送 / 切频道 / resync 挂在浮层打开期间的
  // 待办不能永远丢掉，也不能在菜单还开着时滚（滚动会把它收起）。
  useLayoutEffect(() => {
    if (overlayOpen) return;
    const behavior = scrollAfterCommitRef.current;
    if (behavior === null) return;
    scrollAfterCommitRef.current = null;
    // 与正文跟随同一套否决：用户刚开始滚动 / 历史视图 / 跳转中都不抢滚动权。
    if (Date.now() < userScrollUntilRef.current) return;
    if (historyViewRef.current) return;
    if (pendingJumpRef.current !== null || jumpSettleTimerRef.current !== null) return;
    scrollToBottom(behavior);
  }, [overlayOpen, scrollToBottom]);

  // 浮层打开期间新消息按未读计数；关掉浮层时若仍贴底，先滚到底让那段内容真正
  // 进入视口，再按 handleListScroll 的「到底即已读」清浮标并推进读游标。
  const wasOverlayOpenRef = useRef(false);
  useEffect(() => {
    if (overlayOpen) {
      wasOverlayOpenRef.current = true;
      return;
    }
    if (!wasOverlayOpenRef.current) return;
    wasOverlayOpenRef.current = false;
    if (newCountRef.current === 0) return;
    // 用户通过滚动 / 历史视图 / 跳转离开底部时保留浮标，不能借关浮层把未读吃掉。
    if (Date.now() < userScrollUntilRef.current) return;
    if (historyViewRef.current) return;
    if (pendingJumpRef.current !== null || jumpSettleTimerRef.current !== null) return;
    if (!isNearBottom()) return;
    scrollToBottom();
    setNewCount(0);
    const aid = activeRef.current;
    if (aid && lastIdRef.current) void markRead(aid, lastIdRef.current);
  }, [overlayOpen, isNearBottom, markRead, scrollToBottom]);

  /**
   * 正文即将增高前记录的「是否贴底」。
   *
   * 【为什么必须在变化前量】`onContentChange` 由 ChatRmdMessage 在 layout effect 里
   * 回调，那时 DOM 高度已经更新：一张图 / 一段剪贴板一次增高超过 140px，原本贴底的
   * 用户会被 `isNearBottom()` 判成离底，跟随就此中断；反过来，用户刚开始往上翻
   * （还没滚出阈值）时编译结果落地，也会被判成贴底把列表拽回去。所以改由视图在
   * 每次会改变高度的提交**之前**调用 `handleContentBeforeChange` 记下快照，
   * 更新后只认这份快照。默认 true：尚无任何异步落位时按贴底处理。
   */
  const nearBottomBeforeChangeRef = useRef(true);
  /**
   * 用户主动滚动（wheel / touch）后的同步窗。
   *
   * 图片的 `load` 事件在布局变化之后才到，不能用它覆盖「变化前」快照；但用户可能
   * 在引用落位之后、图片加载之前滚开。这里在用户滚动后的 700ms 内随滚动事件刷新
   * 快照（程序化 scrollTo / 高度变化引发的滚动不在此窗内），慢加载媒体就会用
   * 用户最后停留的位置，而不是引用落位时的旧位置。
   */
  const nearBottomSyncUntilRef = useRef(0);

  /**
   * 用户自己滑到底 = 已读：清掉「N 条新消息」浮标（连带「以下是新消息」分隔线）
   * 并把读游标推到最新。
   *
   * 【为什么非要有这个监听】newCount 只在「收到消息时不在底部」的分支里累加
   * （见 onStreamMessage），而清零的路径原先只有「点浮标」和「切频道」两条 ——
   * 手动把列表拖到底不经过任何一条，浮标就一直挂着（用户报的 bug）。
   *
   * 阈值与 isNearBottom 一致（140px），所以「浮标出现」与「浮标消失」是同一个
   * 判据，不会出现卡在中间地带反复横跳。绝大多数滚动事件在第一行就早退了。
   */
  const handleListScroll = useCallback(() => {
    // 用户主动滚动后的短窗口：同步「变化前贴底」快照，供随后才 load 完的图片/媒体
    // 使用最新位置；程序化 scrollTo 不经过 wheel/touch，不会打开这个窗口。
    if (Date.now() < nearBottomSyncUntilRef.current) {
      nearBottomBeforeChangeRef.current = !historyViewRef.current && isNearBottom();
    }
    // 历史视图里「滚到底」滚到的是窗口底部，不是最新消息：既不算已读，也不清浮标
    // （那时候 lastIdRef 还停在跳转前的最新 id，标下去等于把没看的消息全标成读过）。
    if (historyViewRef.current) return;
    if (newCountRef.current === 0) return;
    if (!isNearBottom()) return;
    setNewCount(0);
    const aid = activeRef.current;
    // 窗口失焦时 markRead 自己会跳过（没看就不能算读过）→ 顶栏红点保持亮着
    if (aid && lastIdRef.current) void markRead(aid, lastIdRef.current);
  }, [isNearBottom, markRead]);

  /**
   * 正文即将改变高度：记录「变化前」是否贴底。
   * 历史视图 / 跳转进行中（待办未消费或落位定时器未结束）一律记为不贴底 ——
   * 这两种场景下随内容滚到底会把用户从正在看的窗口里拽走。
   */
  const handleContentBeforeChange = useCallback(() => {
    const jumping = pendingJumpRef.current !== null || jumpSettleTimerRef.current !== null;
    nearBottomBeforeChangeRef.current = !historyViewRef.current && !jumping && isNearBottom();
  }, [isNearBottom]);

  /**
   * 临时行/正式消息编译、引用落位、媒体加载后的高度变化：与正式消息同一条跟随
   * 规则 —— 更新前贴底才随内容增高滚动，离底保持阅读锚点。回调必须稳定（列表 memo）。
   *
   * 判定用 `nearBottomBeforeChangeRef` 里**变化前**的快照（见上一段），不再实时量；
   * 同时保留两道硬性否决：
   *   · overlay 打开 → 不滚（滚动会把菜单 / 详情收起，表现为「菜单闪一下」）；
   *   · 300ms 用户滚轮 / 触摸保护窗内 → 不滚（刚翻页时编译结果落地，滚动权归用户）。
   * 历史视图与跳转（pendingJump / jumpSettleTimer）再显式优先一次：即使快照因
   * 异步时序残留为 true，也不把用户从当前窗口拽走。
   *
   * 【为什么直接 scrollToBottom 而不是 scrollAfterCommit】后者是「等下一次 messages
   * 提交再滚」的待办；正文异步编译不会改变 messages，待办会一直挂着不执行。这里
   * 由视图在 layout effect 里回调，DOM 高度已经更新、浏览器尚未 paint，直接滚是安全的。
   */
  const handleMessageContentChange = useCallback(() => {
    if (overlayOpenRef.current) return;
    if (Date.now() < userScrollUntilRef.current) return;
    if (historyViewRef.current) return;
    if (pendingJumpRef.current !== null || jumpSettleTimerRef.current !== null) return;
    if (nearBottomBeforeChangeRef.current) scrollToBottom('smooth');
  }, [scrollToBottom]);

  // ── 拉消息（初始 / 切频道） ────────────────────────────────────────────
  /** 拉频道首页消息（纯网络，不落状态）。 */
  const fetchMessages = useCallback(async (channelId: string): Promise<ChatMessageDTO[] | null> => {
    const data = await api(`/api/chat/channels/${channelId}/messages`);
    if (data.code !== 200 || !Array.isArray(data.messages)) return null;
    return data.messages as ChatMessageDTO[];
  }, []);

  /**
   * 把首页消息落进状态（游标 / 已读 / 滚动 / 从下往上错峰入场）。
   */
  const commitMessages = useCallback(
    (channelId: string, list: ChatMessageDTO[], token: number) => {
      if (token !== viewTokenRef.current || channelId !== activeRef.current) return;
      const maxId = list.length ? list[list.length - 1].id : 0;
      lastIdRef.current = maxId;
      unreadAnchorRef.current = maxId; // 「以下是新消息」分隔线的锚点
      const hasDeepLink =
        pendingDeepLinkRef.current !== null && pendingDeepLinkRef.current.channelId === channelId;
      scrollAfterCommit();
      setLoadingChannel(false);
      setFreshAfterId(maxId);
      setMessages(list);
      setHasMore(list.length >= 50);
      setNewCount(0);
      // 换上来的是「最新一页」→ 退出历史视图；折叠量一并归零（它是按上一次的
      // 列表长度累计出来的，留着会让新列表的「展开更早」点半天没反应）。
      setHistoryView(false);
      setFoldedCount(0);
      if (list.length > 0 && !hasDeepLink) {
        triggerMessageWave();
      } else {
        setWaveActive(false);
      }
      if (maxId) void markRead(channelId, maxId);
    },
    [markRead, scrollAfterCommit, triggerMessageWave]
  );

  /**
   * 拉「当前频道里我保存过的消息 id」—— 消息菜单里「保存 / 已保存」的显示依据。
   *
   * 【为什么单独一条接口】没有把它塞进 ChatMessageDTO：保存状态是**逐用户**的，
   * 而消息 DTO 是所有成员共享的一份序列化结果；塞进去会让「同一页消息对 A/B 渲染
   * 不同」扩散到 SSE 推送、搜索、引用等每一条读路径。这里一次批量取一页，够用且隔离。
   */
  const loadSavedIds = useCallback(async (channelId: string, token: number) => {
    const data = await api(`/api/chat/saved/ids?channel=${encodeURIComponent(channelId)}`);
    if (token !== viewTokenRef.current || channelId !== activeRef.current) return;
    if (data.code === 200 && Array.isArray(data.ids)) {
      setSavedIds(new Set(data.ids as number[]));
    }
  }, []);

  const loadMessages = useCallback(
    async (channelId: string, token: number) => {
      const list = await fetchMessages(channelId);
      if (list) {
        commitMessages(channelId, list, token);
        void loadSavedIds(channelId, token);
      } else if (token === viewTokenRef.current && channelId === activeRef.current) {
        setLoadingChannel(false);
      }
    },
    [fetchMessages, commitMessages, loadSavedIds]
  );

  // ── 对账（低频兜底）────────────────────────────────────────────────────
  const appearanceRequestRef = useRef(0);
  const refreshAppearance = useCallback(async () => {
    if (document.hidden) return;
    const channelId = activeRef.current;
    if (!channelId) return;
    const token = viewTokenRef.current;
    const request = ++appearanceRequestRef.current;
    const ids = [...new Set(messagesRef.current.map((m) => m.author.id))];
    const authors = new Map<string, ChatMessageDTO['author']['bubble_key']>();
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const query = new URLSearchParams({ users: ids.slice(i, i + 100).join(',') });
        const data = await api(`/api/chat/channels/${channelId}/appearance?${query}`, { cache: 'no-store' });
        if (data.code !== 200 || !Array.isArray(data.authors)) return;
        for (const a of data.authors as { id: string; bubble_key: ChatMessageDTO['author']['bubble_key'] }[]) {
          authors.set(a.id, a.bubble_key);
        }
      }
    } catch { return; } // 网络断开时保留现状，由下次快照校正。
    // 不替换消息窗口、不移动滚动位置；历史视图也能更新。旧请求不能覆盖新装备。
    if (request !== appearanceRequestRef.current || token !== viewTokenRef.current || channelId !== activeRef.current) return;
    let changed = false;
    const next = messagesRef.current.map((m) => {
      if (!authors.has(m.author.id) || authors.get(m.author.id) === m.author.bubble_key) return m;
      changed = true;
      return { ...m, author: { ...m.author, bubble_key: authors.get(m.author.id)! } };
    });
    if (changed) { messagesRef.current = next; setMessages(next); }
  }, []);

  // 实时消息走 SSE（见下）；这里只把「频道列表」拉回服务端口径：未读数、最后一条
  // 预览、别人新发起的会话、成员变更。SSE 断了也能靠它自愈。
  const reconcile = useCallback(async () => {
    if (document.hidden) return;
    void refreshAppearance();
    const data = await api('/api/chat/poll');
    if (data.code !== 200) return;
    if (Array.isArray(data.channels)) {
      // 已读地板合并：服务端未读还没反映刚提交的已读时，本地先按 0 显示。
      // 判据：我已读到的 id ≥ 该频道最后一条消息 id ⇒ 必然没有未读。
      const merged = (data.channels as ChatChannelDTO[]).map((c) => {
        const floor = readFloorRef.current.get(c.id) ?? 0;
        const lastId = c.last_message?.id ?? 0;
        return floor > 0 && lastId > 0 && floor >= lastId ? clearUnreadMark(c) : c;
      });
      // 服务端列表不含空会话 → 补回本地刚发起、还没发过消息的私聊
      setChannels(withPendingDirects(merged, pendingDirectRef.current));
      setChannelsLoaded(true);
    }
  }, [refreshAppearance]);

  /** 重新拉当前频道首页（SSE 发来 resync：积压太久、补齐窗口不够）。 */
  const reloadActive = useCallback(() => {
    const aid = activeRef.current;
    if (!aid) return;
    const token = ++viewTokenRef.current;
    void loadMessages(aid, token);
  }, [loadMessages]);

  /**
   * 回到最新（历史视图的出口，也是「N 条新消息」浮标的动作）。
   *
   * 历史视图里列表只有历史那一段，直接滚到底滚到的是**窗口底部**而不是最新消息；
   * 而且这期间的新消息都没并进列表 —— 所以必须整段换回最新一页（commitMessages
   * 会连带清掉历史视图 / 折叠量 / 未读浮标并滚到底）。
   * 非历史视图（只是不在底部）保持原样：平滑滚一下即可，不必重新拉接口。
   */
  const returnToPresent = useCallback(() => {
    if (historyViewRef.current) {
      reloadActive();
      return;
    }
    scrollToBottom('smooth');
    if (lastIdRef.current && activeRef.current) {
      void markRead(activeRef.current, lastIdRef.current);
    }
    setNewCount(0);
  }, [markRead, reloadActive, scrollToBottom]);

  /**
   * 追加一条消息（按 id 去重）。同一条消息会从两条链路回来：发送接口的响应、
   * SSE 推给自己的回声（多标签页同步要靠它）—— 谁先谁后都可能，所以两条路径
   * 必须共用这一个入口，否则同一条消息会出现两个气泡（同 id，React key 也撞）。
   * 返回 false 表示列表里已有这条（调用方可以跳过滚动 / 未读等后续动作）。
   */
  const appendMessage = useCallback((m: ChatMessageDTO): boolean => {
    const prev = messagesRef.current;
    if (prev.some((x) => x.id === m.id)) return false;
    const merged = [...prev, m].sort((a, b) => a.id - b.id);
    messagesRef.current = merged;
    setMessages(merged);
    return true;
  }, []);

  /**
   * 收到一条实时消息。活动频道 → 合并进列表；其他频道 → 本地累加未读 + 更新预览
   * （下一次对账会以服务端为准，所以这里只是让侧栏「跟手」）。
   */
  const onStreamMessage = useCallback(
    (m: ChatMessageDTO) => {
      const aid = activeRef.current;
      if (m.channel_id === aid) {
        // 历史视图：列表停在久远的那一段，新消息接在窗口边缘就是一条时间不连续的消息
        // → 不并进列表，只计数（浮标变成「N 条新消息」，点一下换回最新一页）。
        if (historyViewRef.current) {
          if (m.author.id !== currentUserId) {
            setNewCount((n) => n + 1);
            refreshTopbarBadge(); // 没读掉 → 顶栏红点也要亮，20s 心跳兜底太慢
          }
          return;
        }
        // 自己发的也会被推回来；发送响应可能已经先到 → 按 id 去重（见 appendMessage）
        if (!appendMessage(m)) return;
        lastIdRef.current = Math.max(lastIdRef.current, m.id);
        // 浮层打开时即使贴底也不跟随：滚动会收起菜单 / 详情。这条消息此时仍可能
        // 在视口下方，按未读处理，关闭浮层后用「N 条新消息」浮标带回。
        if (isNearBottom() && !overlayOpenRef.current) {
          scrollAfterCommit('smooth');
          if (document.hasFocus()) void markRead(aid, m.id);
        } else {
          setNewCount((n) => n + 1);
          // 没读掉（不在底部 / 窗口失焦 / 浮层挡着）→ 顶栏红点也要亮，20s 心跳兜底太慢
          refreshTopbarBadge();
        }
        return;
      }

      // 非活动频道：自己的消息（其他标签页发的）/ 已删消息都不算未读
      if (m.author.id === currentUserId || m.is_deleted) return;
      // 顶栏红点跟着亮（讨论未读归它）。放在「新会话」分支之前：别人新发起的
      // 私聊也要点亮红点 —— 那条路径由 reconcile 落列表，不会走到下面的本地累加。
      refreshTopbarBadge();
      if (!channelsRef.current.some((c) => c.id === m.channel_id)) {
        void reconcile(); // 列表里还没有这个会话（别人新发起的私聊）→ 拉一次
        return;
      }
      setChannels((prev) =>
        prev.map((c) => {
          if (c.id !== m.channel_id) return c;
          // 大区：只有 @ 到我才亮红点，普通消息不打扰（与服务端 mention_count 同口径）
          const mentioned = c.kind === 'lobby' && isMentioned(m.content, currentUsername);
          return {
            ...c,
            unread_count: c.unread_count + 1,
            mention_count: mentioned ? (c.mention_count ?? 0) + 1 : c.mention_count,
            last_message: {
              id: m.id,
              content: previewOfMessage(m),
              author_name: m.author.username,
              created_at: m.created_at,
            },
          };
        })
      );
    },
    [
      appendMessage,
      currentUserId,
      currentUsername,
      isNearBottom,
      markRead,
      reconcile,
      scrollAfterCommit,
    ]
  );

  /**
   * 补齐「断开期间漏掉的消息」，只补当前频道。
   *
   * 【为什么非有不可】标签页隐藏时会主动 close 掉 SSE（连接池跨标签页共享，见下面那个
   * effect）；回前台 openStream() 建的是**新的 EventSource 对象** —— 而 last event id 是
   * 对象自己的属性（规范：初值空串），新对象**不带 Last-Event-ID** → 服务端 stream 路由
   * 取到 0，backfill 整段跳过。于是这段缺口谁都不补：服务端不补（没游标）、onopen 只在
   * lastIdRef===0 时补（只有首连）、对账只拉频道列表（没有消息正文）—— 列表就停在旧内容
   * 上，正是「切回前台消息不更新」那个 bug（侧栏角标会动，所以看着像只坏了消息区）。
   *
   * 同理，一帧带 id: 的帧都还没收到过时（lastEventId 仍是空串）断线重连也不带这个头；
   * 半死状态（连着但收不到）更是没人管 —— 所以定时器里也必须调，不能只在回前台调。
   *
   * 【为什么不并进 reconcile】reconcile 是 onStreamMessage 的依赖（见那边「新会话」分支），
   * 反过来调 onStreamMessage 就是循环依赖。职责也不同：那个拉频道列表，这个拉当前频道消息。
   *
   * 【为什么只补当前频道】未读 / 预览由 reconcile 拿服务端真值整表覆盖；这里若把别的频道
   * 的消息也喂进 onStreamMessage 的「非活动频道」分支，就会在那份真值之上再本地累加一次
   * 未读 —— 两个响应谁先到都可能，侧栏角标会凭空多出来。
   */
  const catchUpActive = useCallback(async () => {
    // 隐藏中不拉（回前台还会再调）；历史视图里列表是「过去那一段」的窗口，在窗口边缘接
    // 一条新消息就是不连续（见 onStreamMessage 的同款判断）。游标为 0 = 首屏还没加载完，
    // 那条路自己会拉；这行也是 after=0 的保险 —— parsePosInt 把 0 当成缺省，服务端会返回
    // **最新一页**而不是空集，接上去就是凭空的重复。
    if (document.hidden || historyViewRef.current || !lastIdRef.current) return;
    const aid = activeRef.current;
    if (!aid) return;
    // 与 jumpToMessage 同一套作废语义：拉取期间被切频道 / resync / 整页重载换过列表，
    // 这份响应就作废（不预先 ++ —— 空手而归时不该作废别人在飞的加载）。
    const token = viewTokenRef.current;
    const after = lastIdRef.current;
    // 走频道消息接口而不是 /api/chat/poll：后者要顺带算全部频道的未读 + 预览（全站最重的
    // 接口，而 reconcile 刚在同一拍打过一次），这里只要一个频道的增量；而且它能带 limit ——
    // 多要一条即可**精确**判断积压有没有超过一页（poll 固定 50 条，客户端猜不出是不是截断）。
    try {
      const data = await api(
        `/api/chat/channels/${aid}/messages?after=${after}&limit=${CATCHUP_LIMIT + 1}`
      );
      if (data.code !== 200 || !Array.isArray(data.messages)) return;
      if (token !== viewTokenRef.current || aid !== activeRef.current) return;
      const list = data.messages as ChatMessageDTO[];
      if (!list.length) return;
      // 积压超过一页：after 只取得到「游标之后最早的一页」，接上去列表尾部就不是最新那条
      // 了 —— 看着停在「现在」，其实中间空了一段（与历史视图同一个坑）。整页换新，与
      // resync 的处理一致（commitMessages 会顺带退出历史视图 / 清浮标 / 滚到底）。
      if (list.length > CATCHUP_LIMIT) {
        reloadActive();
        return;
      }
      // 逐条走 SSE 那条路：按 id 去重、推进游标、贴底就滚 + 已读、离底就计「N 条新消息」。
      // **别再写第二份合并逻辑** —— 去重与游标只有 appendMessage / onStreamMessage 一个入口。
      for (const m of list) onStreamMessage(m);
    } catch {
      // 补拉失败不打扰用户（离线切回来正是这个情形）：回前台 / 下一拍对账还会再来
    }
  }, [onStreamMessage, reloadActive]);

  /**
   * 按 id 精确补拉一条正式消息（生成终态 completed 的交接路径）。
   *
   * 【为什么不用 catchUpActive】它依赖 lastIdRef 游标：空频道 lastId=0 时直接退出；
   * 而实时投递失败时若已有更新的消息把游标推高，`after=游标` 的增量查询会**跳过**
   * 这条缺失的 id —— 正式消息已落库，界面上却永远不出现。终态事件自带 message_id，
   * 按它取一条即可，与游标无关。
   *
   * 【为什么 messageId===1 走 before】`after=0` 会被 parsePosInt 当成缺省（非法），
   * 服务端会返回**最新一页**而不是那一条；id=1 只能用 `before=2&limit=1` 取。
   *
   * 请求前后核对频道 / viewToken / 历史视图：拉取期间切频道、整页重载或进入历史视图，
   * 这份结果就不该再落地（历史视图保持当前窗口，不接窗口边缘之外的新消息）。
   * 目标已在列表时直接返回；取不到就安静返回 —— 不盲 reloadActive 把历史窗口换掉，
   * 下一次心跳补齐 / 对账会兜底。
   */
  const fetchMessageById = useCallback(
    async (channelId: string, messageId: number) => {
      if (!Number.isSafeInteger(messageId) || messageId <= 0) return;
      if (activeRef.current !== channelId) return;
      if (historyViewRef.current) return;
      if (messagesRef.current.some((m) => m.id === messageId)) return;
      const token = viewTokenRef.current;
      const query = messageId > 1 ? `after=${messageId - 1}&limit=1` : 'before=2&limit=1';
      try {
        const data = await api(`/api/chat/channels/${channelId}/messages?${query}`);
        if (data.code !== 200 || !Array.isArray(data.messages)) return;
        if (token !== viewTokenRef.current) return;
        if (activeRef.current !== channelId) return;
        if (historyViewRef.current) return;
        const target = (data.messages as ChatMessageDTO[]).find((m) => m.id === messageId);
        if (!target) return;
        // 交给唯一合并入口：按 id 去重、推进游标、贴底滚 + 已读 / 离底计未读。
        onStreamMessage(target);
      } catch {
        // 网络失败不打扰用户：回前台 / 定时补齐会再来。
      }
    },
    [onStreamMessage]
  );

  /**
   * 生成中的临时预览（机器人在流式输出时经 SSE 推送）。
   *
   * 临时行与正式 `messages` 是两份状态：临时行不推进游标、不建未读、不参与保存/
   * 回复/菜单。正式消息到达（带 generation_id）或 terminal 到达时移除预览。
   * `onCompleted` 只处理「终态先到、正式消息还没进列表」的顺序：按事件携带的
   * message_id 精确补拉这一条（不走游标，空频道与游标已被推高的场景都成立），
   * 按消息 id 去重；历史视图里不打断当前窗口。回调经 hook 的 ref 保存，引用变化
   * 不会丢事件。
   */
  const generations = useChatGenerations({
    onCompleted: useCallback(
      (channelId: string, messageId: number) => {
        void fetchMessageById(channelId, messageId);
      },
      [fetchMessageById]
    ),
  });
  // SSE effect 的依赖必须保持稳定（变一次就重连一次），所以事件处理走 ref。
  const generationsRef = useRef(generations);
  generationsRef.current = generations;
  const activeGenerations = useMemo(
    () =>
      activeId
        ? generations.generations.filter((g) => g.channelId === activeId)
        : [],
    [generations.generations, activeId]
  );

  /**
   * 临时快照更新后的「贴底跟随」待办。
   *
   * 快照事件到达时 DOM 还是旧的，不能立刻 scrollToBottom（量到的是旧高度，
   * 等于没滚）；而 scrollAfterCommit 只认 messages 变化，临时行不会让它执行。
   * 所以在事件里登记，等 generations 状态提交后的 layout effect 再滚。
   */
  const scrollGenerationsAfterCommitRef = useRef(false);
  useLayoutEffect(() => {
    if (!scrollGenerationsAfterCommitRef.current) return;
    // 标志置位到本 effect 执行之间，浮层可能已打开 / 用户已开始滚动 / 进入历史视图
    // 或跳转：此时滚动会触发列表 scroll，菜单与详情按「滚动即收起」关闭。与正文
    // 跟随（handleMessageContentChange）同一套否决条件，任一命中就丢弃这次跟随。
    scrollGenerationsAfterCommitRef.current = false;
    if (overlayOpenRef.current) return;
    if (Date.now() < userScrollUntilRef.current) return;
    if (historyViewRef.current) return;
    if (pendingJumpRef.current !== null || jumpSettleTimerRef.current !== null) return;
    scrollToBottom('smooth');
  }, [generations.generations, scrollToBottom]);

  const onTypingEvent = useCallback(
    (ev: { channel_id: string; user_id: string; username: string }) => {
      if (ev.channel_id !== activeRef.current || ev.user_id === currentUserId) return;
      const key = `${ev.channel_id}:${ev.user_id}`;
      const timers = typingTimersRef.current;
      const prev = timers.get(key);
      if (prev) clearTimeout(prev);
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          setTypingNames((names) => names.filter((n) => n !== ev.username));
        }, 3500)
      );
      setTypingNames((names) => (names.includes(ev.username) ? names : [...names, ev.username]));
    },
    [currentUserId]
  );

  // ── SSE 连接生命周期 ────────────────────────────────────────────────────
  // 标签页隐藏时主动断开：浏览器对同一源的并发连接数有硬上限（HTTP/1.1 为 6），
  // 一条 SSE 就占一条，而且这个池子是**跨标签页共享**的 —— 隐藏的标签页不该占坑。
  // 回到前台重连，隐藏期间那段由 catchUpActive 补（**不是** Last-Event-ID —— 自己 close
  // 再 new 出来的连接没有游标，服务端不会 backfill，见那边的文件头）。
  //
  // ⚠️ 本 effect 的依赖必须全是稳定引用：变一次就 teardown + 重连，而每次重连都是一次
  // 「新对象没游标」的缺口 —— 依赖不稳等于每渲染一次就复现一次那个漏消息的 bug。
  // catchUpActive 只读 ref、只依赖 onStreamMessage / reloadActive 两个稳定引用。
  useEffect(() => {
    let es: EventSource | null = null;

    const openStream = () => {
      if (es || document.hidden) return;
      const src = new EventSource('/api/chat/stream');
      es = src;
      src.onopen = () => {
        // 首连时若还没有任何消息游标（初始加载尚未回来），补拉一次当前频道 ——
        // 关掉「消息查询快照 → 订阅建立」之间的空窗。
        // ⚠️ 只有**同一个 EventSource 对象**的浏览器自动重连才带 Last-Event-ID；这个
        // effect 自己 close 再 new 出来的连接是没游标的（见 catchUpActive），所以缺口
        // 一律由 catchUpActive 补，别在这里指望补齐。这里也不补：会把正在翻历史的用户
        // 拽回底部（那些游标本就不该更新）。
        if (lastIdRef.current === 0 && !historyViewRef.current) reloadActive();
      };
      src.onmessage = (e) => {
        let ev: ChatStreamEvent;
        try {
          ev = JSON.parse(e.data as string) as ChatStreamEvent;
        } catch {
          return;
        }
        // 生成事件不写 SSE id、不推进正式游标：交给临时状态机；只有快照可能改变
        // 列表高度，按「更新前贴底才跟随」的规则滚一次。浮层打开时不置位 ——
        // 滚动会把菜单 / 详情收起，交给 layout effect 里的同一套复查。
        if (ev.type === 'generation_snapshot' || ev.type === 'generation_terminal') {
          const accepted = generationsRef.current.applyEvent(ev);
          if (
            accepted &&
            ev.type === 'generation_snapshot' &&
            ev.channel_id === activeRef.current &&
            !overlayOpenRef.current &&
            !historyViewRef.current &&
            Date.now() >= userScrollUntilRef.current &&
            isNearBottom()
          ) {
            scrollGenerationsAfterCommitRef.current = true;
          }
          return;
        }
        if (ev.type === 'message') {
          // 正式消息已落库：同一帧里移除对应临时预览（顺序不限，二者都按 id/墓碑去重）。
          if (ev.generation_id) generationsRef.current.removeGeneration(ev.generation_id);
          onStreamMessage(ev.message);
        } else if (ev.type === 'typing') onTypingEvent(ev);
        else if (ev.type === 'read') {
          // 私聊已读回执：更新对方的读游标（只对本频道有意义）
          setChannels((prev) =>
            prev.map((c) =>
              c.id === ev.channel_id ? { ...c, peer_last_read_message_id: ev.message_id } : c
            )
          );
        } else if (ev.type === 'appearance') {
          void refreshAppearance();
        } else if (ev.type === 'resync') {
          // 断线太久：临时预览无法从正式补齐中恢复，清掉后依赖下一次活动快照。
          generationsRef.current.clearAll();
          reloadActive();
          void reconcile();
        }
      };
      // 断线（onerror）只清临时预览，**不 close**：浏览器仍按服务端下发的 retry
      // 自动重连。原因：自动重连补发的正式 message 帧不带 generation_id，若生成
      // 在断线期间完成，旧预览没有「正式消息到达」这条移除路径，会与正式消息并存
      // 到超时清扫（约两分半）。正式消息本身靠重连后的 catchUpActive / 对账补齐，
      // 不需要在这里补；重连后仍在活动的任务会收到新快照、重新显示。
      // 被封禁/降权时服务端返回 403，EventSource 按规范直接关闭且不再重试。
      src.onerror = () => {
        generationsRef.current.clearAll();
      };
    };

    const closeStream = () => {
      es?.close();
      es = null;
      // 隐藏 / 卸载时临时预览一并清掉：它不是历史消息，重连后靠活动任务的新快照恢复；
      // 私聊正文不留在后台状态里。
      generationsRef.current.clearAll();
    };

    const onVisible = () => {
      if (document.hidden) {
        closeStream();
        return;
      }
      openStream();
      // 重连只恢复「往后」的推送，隐藏期间那段得自己补 —— 新连接没有 Last-Event-ID，
      // 服务端不会 backfill（见 catchUpActive）。整页换列表的那种（resync）不在这里管。
      void catchUpActive();
      void reconcile();
    };

    openStream();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    // 定时器除了对账还要补消息：SSE 有「连着但收不到」的半死状态（见 CLAUDE.md 红线），
    // 且一帧带 id: 的都没收到过时断线重连也不带 Last-Event-ID —— 这两条只有这里能自愈。
    const iv = setInterval(() => {
      void reconcile();
      void catchUpActive();
    }, RECONCILE_MS);

    return () => {
      closeStream();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      clearInterval(iv);
    };
  }, [catchUpActive, onStreamMessage, onTypingEvent, reconcile, reloadActive, refreshAppearance]);

  // ── 首次加载：频道列表 + 选定初始频道 ─────────────────────────────────
  // 只在挂载时跑一次：initialChannel 从 ref 读（URL 是应用自己写的镜像，变了也不该
  // 重跑首次加载 —— 见 initialChannelRef 的说明）。
  useEffect(() => {
    let alive = true;
    const initialChannel = initialChannelRef.current;
    const initialMessage = initialMessageRef.current;
    setLoadError(null);
    (async () => {
      try {
        // 深链进入（来自「保存的消息」）：先解除「删除会话」的隐藏。
        // 隐藏的会话不在 poll 列表里，不先恢复就会静默落到第一个会话 —— 用户点了一条
        // 保存的消息，打开的却是别的对话，且不报错。显式进入 = 我要看这个会话。
        // 失败（不是成员 / 频道没了）不阻断：poll 自然回退，只是到不了目标消息。
        if (initialMessage != null && initialChannel) {
          await api(`/api/chat/channels/${encodeURIComponent(initialChannel)}/reveal`, {
            method: 'POST',
          });
          if (!alive) return;
        }
        const data = await api('/api/chat/poll');
        if (!alive) return;
        if (data.code !== 200) {
          // 首屏 poll 失败不能静静地停在「加载中…」：403（禁言/档位）、网络、5xx 都
          // 要给出可区分的原因与重试入口，否则页面看起来像永远没加载完。
          setLoadError(data.message || '加载失败，请稍后重试');
          return;
        }
        const list = (data.channels ?? []) as ChatChannelDTO[];
        setChannels(list);
        setChannelsLoaded(true);
        // 选中策略：请求的频道可用（存在且未禁用）优先；否则退回第一个可用行；
        // 专注模式下大区行带 disabled（服务端仍发这一行，侧栏只是不渲染它）—— 想进 lobby /
        // 没有私聊时落到 null（空态，主区展示专注提示；顺带清掉 URL 里残留的 ?channel=lobby
        // 防止刷新死循环）。
        const want = initialChannel ?? CHAT_LOBBY_ID;
        const usable = list.filter((c) => !c.disabled);
        let target: string | null = null;
        if (usable.some((c) => c.id === want)) target = want;
        else if (usable.length) target = usable[0].id;
        setActiveId(target);
        activeRef.current = target;
        if (target === null) {
          if (initialChannel !== null) {
            router.replace('/chat', { scroll: false });
          }
          return;
        }
        // 深链目标只在**确实进到了目标频道**时才排期（被回退到别的频道时跳过去毫无意义）。
        // 消息可能不在首页（很久以前保存的）—— 交给 jumpToMessage 补拉上下文窗口。
        if (initialMessage != null && target === initialChannel) {
          pendingDeepLinkRef.current = { channelId: target, messageId: initialMessage };
        }
        const token = ++viewTokenRef.current;
        await loadMessages(target, token);
        if (target !== CHAT_LOBBY_ID) {
          router.replace(`/chat?channel=${encodeURIComponent(target)}`, { scroll: false });
        }
      } catch {
        if (alive) setLoadError('网络错误，请稍后重试');
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMessages, router, retryTick]);

  // ── 草稿暂存 / 恢复（按频道） ────────────────────────────────────────────
  const stashDraft = useCallback((channelId: string | null) => {
    if (!channelId) return;
    const v = textRef.current;
    if (v.trim()) draftsRef.current.set(channelId, v);
    else draftsRef.current.delete(channelId);
    setDraftPreviews(Object.fromEntries(draftsRef.current));
  }, []);
  const restoreDraft = useCallback((channelId: string) => {
    const next = draftsRef.current.get(channelId) ?? '';
    setText(next);
    if (draftsRef.current.has(channelId)) {
      draftsRef.current.delete(channelId);
      setDraftPreviews(Object.fromEntries(draftsRef.current));
    }
  }, []);

  // ── 切频道 ─────────────────────────────────────────────────────────────
  // 0ms 响应侧栏高亮与顶栏标题柔切，列表清空等待新消息落地后从下往上波浪式错峰涌现；
  // 若网络偏慢（>180ms）自动显现居中 RaricyLoader 兜底。
  const selectChannel = useCallback(
    (id: string) => {
      if (id === activeRef.current) return;
      stashDraft(activeRef.current);
      // 临时预览是逐频道的：离开旧频道时清掉它的行与墓碑，避免切回来时
      // 复活一个早已结束的任务（新的生成仍会从下一帧快照重新出现）。
      if (activeRef.current) generationsRef.current.clearChannel(activeRef.current);
      closeMessageOverlays();
      if (waveTimerRef.current) {
        clearTimeout(waveTimerRef.current);
        waveTimerRef.current = null;
      }
      setWaveActive(false);
      setLoadingChannel(true);
      setFreshAfterId(Number.POSITIVE_INFINITY);
      setActiveId(id);
      activeRef.current = id;
      setMessages([]);
      // 保存态是逐频道的：先清空，等 loadMessages 拉到新频道的那一份；
      // 不清的话切过去的一瞬间旧频道的「已保存」会挂到新消息上。
      setSavedIds(new Set());
      savedIdsRef.current = new Set();
      setReplyTarget(null);
      clearImage();
      setBlogQuote(null);
      setNewCount(0);
      setDrawerOpen(false);
      setTypingNames([]);
      lastIdRef.current = 0;
      restoreDraft(id);
      router.replace(`/chat?channel=${encodeURIComponent(id)}`, { scroll: false });
      const token = ++viewTokenRef.current;
      void loadMessages(id, token);
    },
    [loadMessages, restoreDraft, router, stashDraft, closeMessageOverlays, clearImage]
  );

  // ── 防御：poll 拉回的频道行若带 disabled（例如另一标签页把专注模式打开了，
  // 而当前正停在大区）→ 自动切到第一个可用行，无可用则落空态。────────────
  // ⚠️ 这一条正是「服务端必须继续把带 disabled 的大区行发给客户端」的原因：行若不被
  // 返回，`cur` 会变成 undefined，这里就静默早退 —— 人卡在大区、每条消息回 403。
  // 侧栏只是**不渲染**它（见 ChatSidebar.tsx 文件头）。
  useEffect(() => {
    const cur = channels.find((c) => c.id === activeId);
    if (!cur?.disabled) return;
    const next = channels.find((c) => !c.disabled);
    if (next) {
      selectChannel(next.id);
      return;
    }
    setMessages([]);
    lastIdRef.current = 0;
    setNewCount(0);
    setSavedIds(new Set());
    savedIdsRef.current = new Set();
    setReplyTarget(null);
    setBlogQuote(null);
    generationsRef.current.clearAll();
    closeMessageOverlays();
    setActiveId(null);
    activeRef.current = null;
    viewTokenRef.current++;
    router.replace('/chat', { scroll: false });
  }, [channels, activeId, router, selectChannel, closeMessageOverlays]);

  // ── 发送 ───────────────────────────────────────────────────────────────
  const sendWith = useCallback(async (raw: string, opts?: { keepDraft?: boolean }) => {
    const aid = activeRef.current;
    if (!aid || sending) return;
    // keepDraft：表情包那种「点一下就走」的轻量消息。它只发 token，**不带走**待发的
    // 图片 / 引用 / 回复目标，也不清草稿 —— 用户写了一半的正文原样留着。
    //
    // 【为什么正文必须从参数来，而不是读 text state】React 的 setState 是批处理的：
    // 表情面板若先 onTextChange(token) 再调发送，父组件在**同一批次里**读到的 text
    // 还是旧值 —— 轻则弹「消息内容不能为空」，重则把上一次的草稿当表情消息发出去。
    const keepDraft = opts?.keepDraft === true;
    const content = raw.trim();
    // 待发的图片 / 博客引用 / 回复目标是否随这条消息一起发出去。keepDraft 那条轻量
    // 路径不带 —— 点个表情不该顺手把草稿、图片、回复目标一起发掉。
    const carryDraft = !keepDraft;
    // 博客引用视同附件（对齐带图消息）：允许空正文、文字上限降到图注档。
    //
    // ⚠️ 回复**不在**此列 —— 它既不破例允许空正文，也不该把上限压到图注档。
    // 【踩过的坑】这里曾把「要不要带 reply_to」也写成 `hasAttach &&`，于是挂着回复
    // 目标的**纯文字**消息发出去时 reply_to 被静默丢掉：用户点了回复、写完发出去，
    // 消息照常出现，只是引用块没了 —— 表现就是「讨论区没法引用别人的消息」。
    // 带图/带博客引用时反而是好的，所以只在纯文字回复上复现。
    // 站外机器人不受影响（直接往接口打 reply_to），于是症状看着像「机器人可以、
    // 普通用户不行」—— 其实是客户端这一行的锅，与服务端鉴权无关。
    const hasAttach = carryDraft && (!!pendingImage || !!blogQuote);
    if (!content && !hasAttach) {
      toast('消息内容不能为空', 'info');
      return;
    }
    // 上限来自 chat-shared（与服务端同源）。此前这里写的是硬编码的 500 / 1000，
    // 改服务端常量不会跟着变 —— 现已改成 import。
    const limit = hasAttach ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX;
    if (content.length > limit) {
      toast(hasAttach ? `图片或引用消息不能超过${limit}字` : `消息不能超过${limit}字`, 'info');
      return;
    }
    setSending(true);
    try {
      const data = await api(`/api/chat/channels/${aid}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content,
          ...(carryDraft && pendingImage ? { image_id: pendingImage.id } : {}),
          ...(carryDraft && blogQuote ? { blog_id: blogQuote.id } : {}),
          ...(carryDraft && replyTarget ? { reply_to: replyTarget.id } : {}),
        }),
      });
      if (data.code === 200) {
        const m = data.message as unknown as ChatMessageDTO;
        if (typeof m.id === 'number') {
          // SSE 回声可能已经先把这条推回来了 → 按 id 去重（见 appendMessage）。
          // 历史视图下回声会被 onStreamMessage 丢掉（窗口边缘不接新消息），这里也就不必管。
          const appended = historyViewRef.current ? true : appendMessage(m);
          lastIdRef.current = Math.max(lastIdRef.current, m.id);
          if (!keepDraft) {
            setText('');
            draftsRef.current.delete(aid); // 已发出 → 该频道草稿作废
            clearImage();
            setBlogQuote(null);
            setReplyTarget(null);
            // 文本框高度随内容自动加高过 → 发送后复位
            if (textareaRef.current) textareaRef.current.style.height = '';
          }
          setNewCount(0);
          if (historyViewRef.current) {
            // 历史视图：列表里没有「现在」那一段，append 上去等于在窗口边缘接一条不连续
            // 的消息（还看不见）→ 直接换回最新一页，刚发的这条就在里面且会滚到底。
            reloadActive();
          } else if (appended) {
            // 自己发的消息丝滑滚到底，让旧消息顺滑向上让位、新气泡从底沿轻柔托出。
            scrollAfterCommit('smooth');
          } else {
            scrollToBottom('smooth');
          }
          if (document.hasFocus()) void markRead(aid, m.id);
        }
      } else {
        toast(data.message || '发送失败', 'error');
      }
    } catch {
      toast('发送失败，请重试', 'error');
    } finally {
      setSending(false);
    }
  }, [
    appendMessage,
    sending,
    pendingImage,
    blogQuote,
    replyTarget,
    markRead,
    reloadActive,
    scrollAfterCommit,
    scrollToBottom,
  ]);

  /** 发送输入框里的正文（原入口，行为一字不变）。 */
  const send = useCallback(() => void sendWith(text), [sendWith, text]);

  // ── 拍一拍（头像选项框） ───────────────────────────────────────────────
  // 走发消息同一条接口（pat_target_id 非空即拍一拍）：复用频道访问校验与限频。
  const sendPat = useCallback(
    async (target: { id: string; username: string }) => {
      const aid = activeRef.current;
      if (!aid) return;
      try {
        const data = await api(`/api/chat/channels/${aid}/messages`, {
          method: 'POST',
          body: JSON.stringify({ pat_target_id: target.id }),
        });
        if (data.code === 200) {
          const m = data.message as unknown as ChatMessageDTO;
          if (typeof m.id === 'number') {
            // 同 send：SSE 回声可能先到 → 按 id 去重（见 appendMessage）
            const appended = historyViewRef.current ? true : appendMessage(m);
            lastIdRef.current = Math.max(lastIdRef.current, m.id);
            setNewCount(0);
            // 历史视图：同 send —— 换回最新一页（拍一拍这条在里面），别在窗口边缘接一条
            if (historyViewRef.current) reloadActive();
            else if (appended) scrollAfterCommit('smooth');
            else scrollToBottom('smooth');
            if (document.hasFocus()) void markRead(aid, m.id);
          }
        } else {
          toast(data.message || '拍一拍失败', 'error');
        }
      } catch {
        toast('拍一拍失败，请重试', 'error');
      }
    },
    [appendMessage, markRead, reloadActive, scrollAfterCommit, scrollToBottom]
  );

  // ── @ta：把「@用户名 」插到光标处（无光标则追加到末尾）────────────────────
  // 末尾那个空格是格式约定：消息渲染时也靠它做边界（见 isMentioned）。
  // 插入本身抽到 textarea-insert.ts —— 评论区插表情要走同一段（同样的三个坑）
  const insertMention = useCallback(
    (username: string) => setText(insertAtCaret(textareaRef.current, text, `@${username} `)),
    [text]
  );

  /**
   * 点头像打开选项框；**再点同一个头像 = 收起**（toggle）。
   *
   * 这里必须用函数式更新比对「当前开着的那个」：菜单的外部点击收起在 pointerdown
   * 阶段，而 toggle 发生在随后的 click —— 两者之间 React 会重渲染一次，用渲染期
   * 闭包里的状态判 toggle 会拿到已清空的值。AvatarMenu 那侧对「点同一个 trigger」
   * 也不再抢先 onClose（见 useChatMenu 的 onPointerDown），于是这里看到的 prev 仍是
   * 打开的那个，toggle 才成立。
   */
  const openAvatarMenu = useCallback(
    (m: ChatMessageDTO, el: HTMLButtonElement) => {
      markOverlayOpen();
      setAvatarMenu((prev) => {
        if (prev && prev.author.id === m.author.id) return null;
        return {
          author: m.author,
          anchor: {
            rect: el.getBoundingClientRect(),
            alignRight: m.author.id === currentUserId,
            trigger: el,
            // 键盘激活（Enter/Space）时按钮处于 :focus-visible → 焦点进菜单；
            // 鼠标点击不抢焦点（否则菜单第一项顶着蓝色 outline）。
            fromKeyboard: el.matches(':focus-visible'),
          },
        };
      });
    },
    [currentUserId, markOverlayOpen]
  );

  /**
   * 桌面右键 / 触屏长按 → 打开操作菜单（回复 / 复制 / 保存 / 删除）。
   * 回调必须是稳定引用：ChatMessageItem 包了 memo，换引用等于整列表白 memo。
   */
  const openMessageMenu = useCallback((m: ChatMessageDTO, anchor: MessageMenuAnchor) => {
    markOverlayOpen();
    setMessageMenu({ msg: m, anchor });
  }, [markOverlayOpen]);

  /** 单击正文 → 消息详情浮层（移动端与桌面共用；详情里可原生选字 / 复制）。 */
  const openMessageDetail = useCallback((m: ChatMessageDTO) => {
    markOverlayOpen();
    setMessageMenu(null);
    setMessageDetail(m);
  }, [markOverlayOpen]);

  const closeMessageDetail = useCallback(() => setMessageDetail(null), []);

  /** 操作菜单「复制」：复制正文原文，不复制渲染后的富文本。 */
  const handleCopyMessage = useCallback((m: ChatMessageDTO) => {
    if (!m.content) return;
    void copyPlainText(m.content).then((ok) => {
      toast(ok ? '已复制' : '复制失败，请手动复制', ok ? 'success' : 'error');
    });
  }, []);

  /** 点消息里的图片 → 原位放大（覆盖层），不再新开窗口 */
  const openLightbox = useCallback((url: string) => setLightbox({ url }), []);
  const closeLightbox = useCallback(() => setLightbox(null), []);

  // ── 加载更早 ───────────────────────────────────────────────────────────
  /**
   * 向上翻当前频道的历史。
   *
   * 【为什么要有作废语义】响应只判 `code` 就前插的话，请求在飞时切了频道（或走了
   * resync / 跳转导致列表整段换过），旧频道的这页历史会拼进新频道的列表，`hasMore`
   * 也会被旧频道的结论覆盖 —— 表现是「私聊里冒出一段大区消息」，点它的「回复」还会被
   * 服务端以 replyInvalid 拒绝（引用的消息不属于本频道）。
   * 与 catchUpActive / jumpToMessage 同一套：发请求时记下频道与 viewToken，落地前复核；
   * **不预先 ++viewToken** —— 空手而归的请求不该作废别人在飞的加载。
   */
  const loadOlder = useCallback(async () => {
    const aid = activeRef.current;
    if (!aid || loadingOlder) return;
    const oldest = messagesRef.current[0]?.id;
    if (oldest == null) return;
    const token = viewTokenRef.current;
    setLoadingOlder(true);
    try {
      const data = await api(`/api/chat/channels/${aid}/messages?before=${oldest}`);
      if (data.code !== 200 || !Array.isArray(data.messages)) return;
      // 在飞期间切了频道 / 列表被整段换过（resync、跳转、重载）→ 这份响应已无意义
      if (aid !== activeRef.current || token !== viewTokenRef.current) return;
      const older = data.messages as ChatMessageDTO[];
      if (!older.length) {
        setHasMore(false);
        return;
      }
      setMessages((prev) => [...older, ...prev]);
      setHasMore(older.length >= 50);
    } catch {
      /* 忽略 */
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder]);

  // ── 正在输入 ────────────────────────────────────────────────────────────
  /** 输入时上报（2 秒节流；服务端还有 3 秒兜底节流）。 */
  const notifyTyping = useCallback(() => {
    const aid = activeRef.current;
    if (!aid) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2000) return;
    lastTypingSentRef.current = now;
    void api(`/api/chat/channels/${aid}/typing`, { method: 'POST' });
  }, []);

  // ── 报到「我正在看这个会话」─────────────────────────────────────────────
  /**
   * 服务端据此在你被 @ 时**不发通知** —— 人在这个会话里看着，铃铛再闪一下纯属白打扰
   * （见 src/lib/chat-presence.ts）。判不出来只是退回照常发通知，不会静默丢。
   *
   * 【门槛为什么与 markRead 不同】markRead 要求 document.hasFocus()（没看就不能算读过，
   * 那改的是**状态**）；这里只要求页面可见 —— 失焦但窗口还在眼前时「在看」依然成立，
   * 而这时那条 @ 不发通知也不算丢：红点 / 侧栏徽标照常亮（调 /viewing 与 /read 是两回事，
   * 别顺手把它们合成一个请求）。
   */
  const reportViewing = useCallback(() => {
    const aid = activeRef.current;
    if (!aid || document.hidden) return;
    // 报不上就算了（网络抖动 / 服务端重启）：没有报到 = 照常发通知，失败方向是安全的
    void api(`/api/chat/channels/${aid}/viewing`, { method: 'POST' }).catch(() => {});
  }, []);

  /**
   * 报到时机：切频道（activeId 变）、回前台（可见性变回来 / 窗口重新获得焦点）、
   * 以及每 60s 续一次 —— 服务端 TTL 是它的 2.5 倍，漏一次也还判得出「在看」。
   * **离开不用报**：页面一藏起来聊天流就断了，服务端那边立刻不认（见 chat-presence.ts）。
   */
  useEffect(() => {
    reportViewing();
    const onVisible = () => reportViewing();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    const iv = setInterval(reportViewing, VIEWING_PING_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      clearInterval(iv);
    };
  }, [reportViewing, activeId]);

  // ── 回复 / 跳转原消息 ──────────────────────────────────────────────────
  // handleReply 必须是稳定引用：MessageItem 包了 memo，props 一变就白 memo 了。
  const handleReply = useCallback((m: ChatMessageDTO) => {
    setReplyTarget(m);
    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  }, []);

  /**
   * 跳到某条消息（点回复摘要 / 搜索结果）。
   *
   *   • 已经在渲染出来的窗口里 → 直接滚过去 + 高亮，不动列表；
   *   • 否则把列表**整段换成「以该消息为中心的一小段」**（上下各 JUMP_CONTEXT 条），
   *     滚到目标并高亮 —— 目标必然在窗口内（见下方注解），并由 historyView 挂出
   *     「回到最新」浮标。
   *
   * 【为什么整段换，而不是把历史一页拼到现有列表的头上（旧实现）】列表的渲染窗口是
   * 「尾部 DOM_CAP 条」，拼接来的历史页在数组**头部**、又与原列表**不连续**（中间隔着
   * 没加载的一段），于是：① 一旦列表超过 DOM_CAP，自动折叠会把刚拼进来的目标连同
   * 上下文一起折叠掉 —— 节点根本不在 DOM 里，querySelector 找不到，表现就是「点了搜索
   * 结果什么也没发生」（用户报的就是这个）；② 列表中间会凭空出现一段假的时间连续性
   * （目标后面直接接上最近的消息）。换成独立窗口后两条都没了：目标居中，下方那
   * JUMP_CONTEXT 条正是紧挨着它的消息。
   */
  const jumpToMessage = useCallback(
    (messageId: number) => {
      const hit = listRef.current?.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
      if (hit) {
        hit.scrollIntoView({ block: 'center', behavior: 'smooth' });
        flashHighlight(messageId);
        return;
      }
      const aid = activeRef.current;
      if (!aid) return;
      // 跳转整段换列表，跟切频道同级，要走同一套 token：拉取期间有别的加载落进列表
      // 就放弃（免得把人家刚拉回来的列表盖掉）。不预先 ++ —— 拉取失败时不该作废别人。
      const token = viewTokenRef.current;
      void (async () => {
        const [beforeRes, afterRes] = await Promise.all([
          api(`/api/chat/channels/${aid}/messages?before=${messageId + 1}`),
          // 多要一条：能拿到 JUMP_CONTEXT + 1 条 ⇒ 窗口之后还有更新的消息 ⇒ 历史视图
          api(`/api/chat/channels/${aid}/messages?after=${messageId}&limit=${JUMP_CONTEXT + 1}`),
        ]);
        if (beforeRes.code !== 200 || !Array.isArray(beforeRes.messages)) return;
        if (aid !== activeRef.current) return; // 拉取期间切了频道 → 放弃
        if (token !== viewTokenRef.current) return; // 拉取期间列表已被（重）加载换掉 → 放弃
        const older = beforeRes.messages as ChatMessageDTO[];
        if (!older.length) return; // 空手而归就什么都别动（别人在飞的加载也不作废）
        viewTokenRef.current++; // 由这份历史窗口接管，作废还在飞的加载
        const newerAll =
          afterRes.code === 200 && Array.isArray(afterRes.messages)
            ? (afterRes.messages as ChatMessageDTO[])
            : [];
        const newer = newerAll.slice(0, JUMP_CONTEXT);
        const win = [...older, ...newer];
        const tail = win[win.length - 1];
        setFreshAfterId(tail ? tail.id : Number.POSITIVE_INFINITY);
        setMessages(win);
        setHasMore(older.length >= 50); // 与 loadOlder 同口径：这一页满了才还有更早的
        setFoldedCount(0);
        setNewCount(0);
        setHistoryView(newerAll.length > JUMP_CONTEXT); // 窗口没顶到最新 → 历史视图
        // 窗口顶到最新时它就是「当前」：游标跟着走，免得 SSE 首连再补拉一次把跳转冲掉
        if (newerAll.length <= JUMP_CONTEXT && tail) lastIdRef.current = tail.id;
        // 定位交给 layout effect（这次提交后节点才存在；rAF 可能早于提交）
        pendingJumpRef.current = { channelId: aid, messageId };
      })();
    },
    [flashHighlight]
  );

  /**
   * 深链待办：首屏消息落地后跳到目标消息。
   *
   * 为什么不在首次加载 effect 里直接调：`jumpToMessage` 定义在那之后，且它依赖
   * messages 已经提交到 DOM（目标可能在窗口里，也可能要补拉上下文）。所以把
   * 「待办」挂成 ref，由这条 effect 在消息落地的那一帧消费。
   *
   * 目标消息可能不在首页（很久以前保存的）—— jumpToMessage 会按 id 拉前后窗口，
   * 这正是搜索跳转复用同一条路径的原因。
   */
  useEffect(() => {
    const pending = pendingDeepLinkRef.current;
    if (!pending) return;
    if (activeId !== pending.channelId || messages.length === 0) return;
    pendingDeepLinkRef.current = null;
    jumpToMessage(pending.messageId);
  }, [activeId, messages, jumpToMessage]);

  // 跳转相关的两个定时器（高亮、落位兜底）、波浪入场定时器与阻尼滚底 rAF 在卸载时清掉
  useEffect(
    () => () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (jumpSettleTimerRef.current) clearTimeout(jumpSettleTimerRef.current);
      if (waveTimerRef.current) clearTimeout(waveTimerRef.current);
      stopBottomScroll();
    },
    [stopBottomScroll]
  );

  // ── 保存 / 取消保存（私聊消息）──────────────────────────────────────────
  /**
   * 保存箱与收藏夹是**两个功能**：这里没有「选择收藏夹」那一步，只有保存 / 已保存。
   * 服务端会再判一次「存在 + 未删 + 私聊 + 仍是成员」，所以前端不传频道等上下文；
   * 失败文案统一由接口给（不确认消息存在性）。
   */
  const handleToggleSave = useCallback(async (m: ChatMessageDTO) => {
    const saved = savedIdsRef.current.has(m.id);
    try {
      const data = saved
        ? await api(`/api/chat/saved/${m.id}`, { method: 'DELETE' })
        : await api('/api/chat/saved', {
            method: 'POST',
            body: JSON.stringify({ messageId: m.id }),
          });
      if (data.code !== 200) {
        toast(data.message || '操作失败', 'error');
        return;
      }
      // 同步更新 ref + state：快速连点时第二次要读到第一次的结果（否则会重复 POST，
      // 虽然服务端幂等，但菜单项会在「已保存 / 保存」之间闪）。
      const next = new Set(savedIdsRef.current);
      if (saved) next.delete(m.id);
      else next.add(m.id);
      savedIdsRef.current = next;
      setSavedIds(next);
      toast(saved ? '已取消保存' : '已保存', 'success');
    } catch {
      toast('网络错误，请稍后重试', 'error');
    }
  }, []);

  // ── 删除 ───────────────────────────────────────────────────────────────
  const handleDelete = useCallback(
    async (m: ChatMessageDTO) => {
      const mine = m.author.id === currentUserId;
      let reason: string | undefined;
      if (mine) {
        if (!(await confirmDialog({ title: '删除消息', message: '确定删除这条消息吗？', confirmText: '删除', tone: 'danger' }))) return;
      } else if (isAdmin) {
        const r = prompt('删除他人消息需要填写原因（1-500字）：');
        if (r === null) return;
        if (!r.trim()) {
          toast('请填写删除原因', 'error');
          return;
        }
        reason = r.trim();
      } else {
        toast('无权删除该消息', 'error');
        return;
      }
      try {
        const data = await api(`/api/chat/messages/${m.id}`, {
          method: 'DELETE',
          body: JSON.stringify(reason !== undefined ? { reason } : {}),
        });
        if (data.code === 200) {
          setMessages((prev) =>
            prev.map((x) =>
              x.id === m.id
                ? {
                    ...x,
                    is_deleted: true,
                    content: CHAT_DELETED_TEXT,
                    image: null,
                    image_missing: false,
                    blog: null,
                    blog_missing: false,
                  }
                : x
            )
          );
          toast('已删除', 'success');
        } else {
          toast(data.message || '删除失败', 'error');
        }
      } catch {
        toast('删除失败，请重试', 'error');
      }
    },
    [currentUserId, isAdmin]
  );

  // ── 会话偏好：置顶 / 标为已读 / 静音 / 删除会话 ────────────────────────
  const handlePin = useCallback(async (ch: ChatChannelDTO, pinned: boolean) => {
    try {
      const data = await api(`/api/chat/channels/${ch.id}/pin`, {
        method: 'POST',
        body: JSON.stringify({ pinned }),
      });
      if (data.code === 200) {
        setChannels((prev) => {
          const updated = prev.map((c) => (c.id === ch.id ? { ...c, pinned } : c));
          // 立刻按「大区 → 置顶私聊 → 有未读私聊 → 普通私聊」重排，无需等 60s 对账
          const rank = (c: ChatChannelDTO) =>
            c.kind === 'lobby' ? -1 : c.pinned ? 0 : c.unread_count > 0 ? 1 : 2;
          return [...updated].sort((a, b) => {
            const diff = rank(a) - rank(b);
            if (diff !== 0) return diff;
            if (a.id === ch.id && pinned) return -1;
            if (b.id === ch.id && pinned) return 1;
            return (b.last_message?.id ?? 0) - (a.last_message?.id ?? 0);
          });
        });
        toast(pinned ? '已置顶会话' : '已取消置顶', 'success');
      } else {
        toast(data.message || '操作失败', 'error');
      }
    } catch {
      toast('网络错误，请重试', 'error');
    }
  }, []);

  const handleMarkChannelRead = useCallback(async (ch: ChatChannelDTO) => {
    const upTo = ch.last_message?.id ?? 0;
    if (!upTo) return;
    readFloorRef.current.set(ch.id, upTo);
    setChannels((prev) => prev.map((c) => (c.id === ch.id ? clearUnreadMark(c) : c)));
    try {
      await api(`/api/chat/channels/${ch.id}/read`, {
        method: 'POST',
        body: JSON.stringify({ message_id: upTo }),
      });
      refreshTopbarBadge();
      toast('已标为已读', 'success');
    } catch {
      toast('操作失败，请重试', 'error');
    }
  }, []);

  const handleMarkAllRead = useCallback(async () => {
    const targets = channelsRef.current.filter((c) => !c.disabled && hasUnreadMark(c) && c.last_message?.id);
    if (!targets.length) return;
    for (const c of targets) {
      readFloorRef.current.set(c.id, c.last_message!.id!);
    }
    setChannels((prev) => prev.map((c) => (c.disabled ? c : clearUnreadMark(c))));
    try {
      await Promise.all(
        targets.map((c) =>
          api(`/api/chat/channels/${c.id}/read`, {
            method: 'POST',
            body: JSON.stringify({ message_id: c.last_message!.id }),
          })
        )
      );
      refreshTopbarBadge();
      toast('已将全部会话标为已读', 'success');
    } catch {
      toast('部分会话标记失败，请稍后重试', 'error');
    }
  }, []);

  const handleMute = useCallback(async (ch: ChatChannelDTO, muted: boolean) => {
    try {
      const data = await api(`/api/chat/channels/${ch.id}/mute`, {
        method: 'POST',
        body: JSON.stringify({ muted }),
      });
      if (data.code === 200) {
        setChannels((prev) => prev.map((c) => (c.id === ch.id ? { ...c, muted } : c)));
        toast(muted ? '已静音该会话' : '已取消静音', 'success');
      } else {
        toast(data.message || '操作失败', 'error');
      }
    } catch {
      toast('网络错误，请重试', 'error');
    }
  }, []);

  const handleHide = useCallback(
    async (ch: ChatChannelDTO) => {
      if (
        !(await confirmDialog({
          title: '删除会话',
          message: `删除与「${ch.title}」的会话？对方之后再发消息时它会重新出现。`,
          confirmText: '删除会话',
          tone: 'danger',
        }))
      ) {
        return;
      }
      try {
        const data = await api(`/api/chat/channels/${ch.id}/hide`, { method: 'POST' });
        if (data.code !== 200) {
          toast(data.message || '删除失败', 'error');
          return;
        }
        pendingDirectRef.current.delete(ch.id); // 删了就别再被 pending 补回侧栏
        setChannels((prev) => prev.filter((c) => c.id !== ch.id));
        toast('会话已删除', 'success');
        // 删掉的正是当前打开的会话 → 切到第一个可用会话，没有就落空态
        if (activeRef.current === ch.id) {
          const next = channelsRef.current.find((c) => c.id !== ch.id && !c.disabled);
          if (next) {
            selectChannel(next.id);
          } else {
            setMessages([]);
            lastIdRef.current = 0;
            setActiveId(null);
            activeRef.current = null;
            viewTokenRef.current++;
            router.replace('/chat', { scroll: false });
          }
        }
      } catch {
        toast('网络错误，请重试', 'error');
      }
    },
    [router, selectChannel]
  );

  // ── 发起私聊（弹窗回调） ──────────────────────────────────────────────
  const onDirectCreated = useCallback(
    (ch: ChatChannelDTO) => {
      // 空会话（双方都还没发过消息）不在服务端列表里 → 记进 pending 表，对账整表
      // 替换时补回来；否则这一行会在下一次对账（≤60 秒，或窗口一失焦再聚焦）消失。
      if (!ch.last_message) pendingDirectRef.current.set(ch.id, ch);
      setChannels((prev) => {
        const idx = prev.findIndex((c) => c.id === ch.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = ch;
          return next;
        }
        // 大区恒置顶（与服务端排序一致）→ 新会话插在它之后
        const at = prev.findIndex((c) => c.kind === 'lobby');
        const insertAt = at >= 0 ? at + 1 : 0;
        return [...prev.slice(0, insertAt), ch, ...prev.slice(insertAt)];
      });
      setModalOpen(false);
      stashDraft(activeRef.current);
      if (activeRef.current) generationsRef.current.clearChannel(activeRef.current);
      closeMessageOverlays();
      if (waveTimerRef.current) {
        clearTimeout(waveTimerRef.current);
        waveTimerRef.current = null;
      }
      setWaveActive(false);
      setLoadingChannel(true);
      setFreshAfterId(Number.POSITIVE_INFINITY);
      setActiveId(ch.id);
      activeRef.current = ch.id;
      setMessages([]);
      setReplyTarget(null);
      clearImage();
      setBlogQuote(null);
      setNewCount(0);
      setDrawerOpen(false);
      lastIdRef.current = 0;
      restoreDraft(ch.id);
      router.replace(`/chat?channel=${encodeURIComponent(ch.id)}`, { scroll: false });
      const token = ++viewTokenRef.current;
      void loadMessages(ch.id, token);
    },
    [loadMessages, restoreDraft, router, stashDraft, closeMessageOverlays, clearImage]
  );

  // ── 桌面快捷键：Ctrl/Cmd+K 聚焦侧栏搜索；Alt+↑/↓ 快速切换会话 ──────────
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth <= DRAWER_MAX_WIDTH) {
          setDrawerOpen(true);
        } else if (sidebarCollapsed) {
          setSidebarCollapsed(false);
          persistCollapsed(false);
        }
        setTimeout(() => {
          sidebarSearchRef.current?.focus();
          sidebarSearchRef.current?.select();
        }, 80);
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const usable = channelsRef.current.filter((c) => !c.disabled);
        if (usable.length < 2) return;
        const idx = usable.findIndex((c) => c.id === activeRef.current);
        if (idx < 0) return;
        e.preventDefault();
        const next = usable[(idx + (e.key === 'ArrowDown' ? 1 : -1) + usable.length) % usable.length];
        selectChannel(next.id);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarCollapsed, selectChannel]);

  const handleExpandAndFocusSearch = useCallback(() => {
    setSidebarCollapsed(false);
    persistCollapsed(false);
    setTimeout(() => sidebarSearchRef.current?.focus(), 140);
  }, []);

  const openNewChat = useCallback((initialQuery?: string) => {
    setNewChatInitialQuery(initialQuery ?? '');
    setModalOpen(true);
  }, []);

  // 「正在输入」与「N 条新消息 / 回到最新」浮标对称退场保活（播完退场再卸载 DOM）
  const typingPresent = typingNames.length > 0;
  const typingPres = usePresence(typingPresent, FEEDBACK_MS);
  const lastTypingLabelRef = useRef<React.ReactNode>(null);
  if (typingPresent && activeChannel) {
    lastTypingLabelRef.current =
      activeChannel.kind === 'direct'
        ? '对方正在输入…'
        : typingNames.length === 1
          ? `${typingNames[0]} 正在输入…`
          : (
            <>
              <span className="numeric">{typingNames.length}</span> 人正在输入…
            </>
          );
  }

  const jumpPresent = newCount > 0 || historyView;
  const jumpPres = usePresence(jumpPresent, FEEDBACK_MS);
  const lastJumpLabelRef = useRef('回到最新');
  if (jumpPresent) {
    lastJumpLabelRef.current = newCount > 0 ? `${newCount} 条新消息` : '回到最新';
  }

  return (
    // 页面级 RMD 编译上下文：Manager/Worker 按 viewerScope 跨页面复用，列表、详情与临时行
    // 共用（详情虽是 portal，React context 仍会穿过）。Worker 由 provider 在挂载后
    // 立即预热；Manager 在客户端路由间按查看者复用，离页 10 分钟后才回收。
    <ChatRmdProvider viewerScope={currentUserId}>
      <div
        ref={pageRef}
        className={`chat-page${sidebarCollapsed ? ' chat-page--collapsed' : ''}${drawerOpen ? ' chat-page--drawer-open' : ''}`}
      >
      <div className="chat-shell">
      <div
        className="chat-drawer-scrim"
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <ChatSidebar
        channels={channels}
        activeId={activeId}
        collapsed={sidebarCollapsed}
        drawerOpen={drawerOpen}
        loaded={channelsLoaded}
        drafts={draftPreviews}
        searchInputRef={sidebarSearchRef}
        onToggleCollapse={() => {
          // 移动端侧栏是抽屉：折叠态在那里被 CSS 还原，
          // 点按钮改为关闭抽屉，且**不写偏好**。
          if (window.innerWidth <= DRAWER_MAX_WIDTH) {
            setDrawerOpen(false);
            return;
          }
          const next = !sidebarCollapsed;
          setSidebarCollapsed(next);
          persistCollapsed(next);
        }}
        onExpandAndFocusSearch={handleExpandAndFocusSearch}
        onSelect={selectChannel}
        onNewChat={openNewChat}
        onPin={handlePin}
        onMarkRead={handleMarkChannelRead}
        onMarkAllRead={handleMarkAllRead}
        onMute={handleMute}
        onHide={handleHide}
      />

      {/* 消息主区 */}
      <main className="chat-main">
        {activeChannel ? (
          <>
            <div className="chat-main__head-wrap">
              <header
                className={`chat-main__head${activeChannel.kind === 'direct' ? ' chat-main__head--direct' : ''}`}
              >
                <button
                  type="button"
                  className="chat-main__menu"
                  onClick={() => {
                    textareaRef.current?.blur();
                    setDrawerOpen((v) => !v);
                  }}
                  aria-label={`切换会话列表${anyUnreadMark ? '（有新消息）' : ''}`}
                >
                  <ChevronLeft strokeWidth={2.1} aria-hidden="true" />
                  {anyUnreadMark && !drawerOpen && (
                    <span className="chat-main__menu-dot" aria-hidden="true" />
                  )}
                </button>
                <div key={activeChannel.id} className="chat-main__identity">
                  {activeChannel.kind === 'direct' && activeChannel.peer ? (
                    <Avatar
                      userId={activeChannel.peer.id}
                      frameUrl={activeChannel.peer.frame_url}
                      alt=""
                      className="chat-main__peer-avatar"
                    />
                  ) : (
                    <span className="chat-main__lobby-icon" aria-hidden="true">
                      <MessageCircle strokeWidth={1.8} />
                    </span>
                  )}
                  <h1 className="chat-main__title">
                    {activeChannel.kind === 'direct'
                      ? activeChannel.peer?.username ?? '私聊'
                      : CHAT_LOBBY_TITLE}
                  </h1>
                </div>
                <span className="chat-main__spacer" />
                {activeChannel.kind === 'direct' && activeChannel.peer && (
                  <Link
                    className="chat-main__profile-link"
                    href={`/u/${activeChannel.peer.id}`}
                    aria-label="查看个人资料"
                    title="个人资料"
                  >
                    <User className="chat-main__profile-icon" strokeWidth={1.85} aria-hidden="true" />
                    <span className="chat-main__profile-label">个人资料</span>
                    <ArrowRight className="chat-main__profile-arrow" aria-hidden="true" />
                  </Link>
                )}
                <SearchButton onClick={() => setSearchOpen(true)} />
              </header>
            </div>

            <div
              className="chat-list"
              ref={listRef}
              data-smooth-scroll
              onScroll={handleListScroll}
              onClick={(e) => {
                // 轻点聊天列表空白处顺手收起软键盘与表情 / 「+」浮层
                const target = e.target as HTMLElement | null;
                if (target?.closest('a, button, img, input, textarea, .chat-msg__content')) return;
                dismissComposerOverlays();
              }}
              onWheel={(event) => {
                if (event.ctrlKey) return; // Ctrl + wheel 是浏览器缩放，不滚列表
                stopBottomScroll();
                // 只登记用户主动滚动；程序化 scrollTo 不触发 wheel / touchmove。
                userScrollUntilRef.current = Date.now() + 300;
                nearBottomSyncUntilRef.current = Date.now() + 700;
              }}
              onTouchMove={() => {
                stopBottomScroll();
                userScrollUntilRef.current = Date.now() + 300;
                nearBottomSyncUntilRef.current = Date.now() + 700;
              }}
            >
              {/* 列表内容是 memo 的独立组件 —— 让输入框的状态变化（每敲一个字、
                  每插一个表情）不再重建整棵列表。纪律见 ChatMessageList 文件头。 */}
              <ChatMessageList
                messages={visibleMessages}
                timeSepFlags={timeSepFlags}
                groupedFlags={groupedFlags}
                folded={folded}
                hasMore={hasMore}
                loadingOlder={loadingOlder}
                unreadAnchor={unreadAnchorRef.current}
                newCount={newCount}
                highlightId={highlightId}
                freshAfterId={freshAfterId}
                loadingChannel={loadingChannel}
                waveActive={waveActive}
                lastMineId={lastMineId}
                peerLastRead={peerLastRead}
                currentUserId={currentUserId}
                currentUsername={currentUsername}
                isAdmin={isAdmin}
                isDirect={activeChannel.kind === 'direct'}
                emptyText={
                  activeChannel.kind === 'lobby' ? '讨论大区空荡荡，说点什么吧' : '还没有消息，打个招呼吧'
                }
                hasGenerations={!historyView && activeGenerations.length > 0}
                onRevealOlder={revealOlder}
                onLoadOlder={loadOlder}
                onOpenMenu={openMessageMenu}
                onOpenDetail={openMessageDetail}
                onSwipeReply={handleReply}
                onSurfaceTap={dismissComposerOverlays}
                onAvatarClick={openAvatarMenu}
                onJumpToReply={jumpToMessage}
                onImageClick={openLightbox}
                onBeforeContentChange={handleContentBeforeChange}
                onContentChange={handleMessageContentChange}
              />
              {/* 生成中的临时行渲染在 memo 列表之外：快照 5 帧/秒，前端每帧分两步
                  显示（约 10 帧/秒），不能让它穿透 ChatMessageList 去重建最多
                  300 条正式消息的元素树。历史视图只看过去那一段，不插入临时行
                  （与 SSE 同一条规则）。 */}
              {!historyView &&
                activeGenerations.map((generation) => (
                  <ChatGenerationItem
                    key={generation.generationId}
                    generation={generation}
                    isMine={generation.author.id === currentUserId}
                    onImageClick={openLightbox}
                    onBeforeContentChange={handleContentBeforeChange}
                    onContentChange={handleMessageContentChange}
                  />
                ))}
            </div>

            <div className="chat-dock">
              {typingPres.mounted && (
                <div
                  className={`chat-typing${typingPres.leaving ? ' is-leaving' : ''}`}
                  aria-live="polite"
                >
                  <span className="chat-typing__dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>{lastTypingLabelRef.current}</span>
                </div>
              )}

              {/* 浮标相对 .chat-dock 顶部定位：多行/附件自动上浮，播完退场再卸载 */}
              {jumpPres.mounted && (
                <button
                  type="button"
                  className={`chat-jump-new${jumpPres.leaving ? ' is-leaving' : ''}`}
                  onClick={returnToPresent}
                >
                  <span className="numeric">{lastJumpLabelRef.current}</span>{' '}
                  <ArrowDown aria-hidden="true" />
                </button>
              )}

              <RichComposer
                className="chat-composer"
                variant="chat"
                dismissSignal={composerDismissTick}
                mentionScope={activeChannel ? { kind: 'chat', id: activeChannel.id } : null}
                text={text}
                sending={sending}
                sendDisabled={!activeId || (!text.trim() && !pendingImage && !blogQuote)}
                sendLabel="发送"
                sendingLabel="发送中…"
                placeholderLead="输入消息"
                submitVerb="发送"
                pendingImage={pendingImage}
                uploadingImage={uploadingImage}
                replyChip={
                  replyTarget
                    ? (() => {
                        const clean = stripPreviewTokens(replyTarget.content).trim();
                        const mediaTag = !clean
                          ? replyTarget.image
                            ? '图片'
                            : replyTarget.image_missing
                              ? '图片已删除'
                              : replyTarget.blog
                                ? '博客'
                                : replyTarget.blog_missing
                                  ? '博客已删除'
                                  : null
                          : null;
                        return {
                          label: `回复 ${replyTarget.author.username}`,
                          isSelf: replyTarget.author.id === currentUserId,
                          text: clean || (replyTarget.blog ? replyTarget.blog.title : ''),
                          imageUrl: replyTarget.image?.url ?? null,
                          mediaTag,
                        };
                      })()
                    : null
                }
                blogQuote={blogQuote}
                textareaRef={textareaRef}
                onTextChange={(v) => {
                  setText(v);
                  if (v) notifyTyping();
                }}
                onSend={() => void send()}
                onStickerPick={(token, kind) => {
                  if (kind === 'emoji') {
                    setText(insertAtCaret(textareaRef.current, text, token));
                  } else {
                    void sendWith(token, { keepDraft: true });
                  }
                }}
                onPickImage={(f) => void pickImage(f)}
                onPickFromLibrary={pickFromLibrary}
                onOpenQuote={() => setQuoteOpen(true)}
                onClearReply={() => setReplyTarget(null)}
                onClearBlogQuote={() => setBlogQuote(null)}
                onClearImage={clearImage}
                hintTone={
                  text.length > (pendingImage || blogQuote ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX)
                    ? 'over'
                    : text.length >= (pendingImage || blogQuote ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX) * 0.9
                      ? 'warn'
                      : 'normal'
                }
                hintExtra={
                  text.length > (pendingImage || blogQuote ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX)
                    ? `已超出${pendingImage || blogQuote ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX}字上限`
                    : text.length >= (pendingImage || blogQuote ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX) * 0.9
                      ? `${text.length} / ${pendingImage || blogQuote ? CHAT_CAPTION_MAX : CHAT_TEXT_MAX} 字`
                      : undefined
                }
              />
            </div>
          </>
        ) : (
          <div className="chat-main__empty">
            {channelsLoaded && lobbyBlocked ? (
              <>
                已开启专注模式，讨论大区已被屏蔽。可发起私聊，或{' '}
                <Link className="chat-main__focus-link" href={FOCUS_MODE_SETTINGS_HREF}>
                  前往设置
                </Link>{' '}
                调整屏蔽范围。
              </>
            ) : loadError ? (
              // 失败要有可区分提示 + 重试入口；不能一直显示「加载中…」
              <>
                {loadError}{' '}
                <button
                  type="button"
                  className="read-btn"
                  onClick={() => setRetryTick((t) => t + 1)}
                >
                  重试
                </button>
              </>
            ) : (
              <RaricyLoader size={48} variant="compact" delayMs={0} label="加载讨论区…" />
            )}
          </div>
        )}
      </main>
      </div>

      {modalOpen && (
        <NewChatModal
          initialQuery={newChatInitialQuery}
          onClose={() => setModalOpen(false)}
          onCreated={onDirectCreated}
          currentUserId={currentUserId}
        />
      )}

      {searchOpen && activeChannel && (
        <ChatSearchModal
          channelId={activeChannel.id}
          channelTitle={activeChannel.kind === 'lobby' ? CHAT_LOBBY_TITLE : activeChannel.title}
          onClose={() => setSearchOpen(false)}
          onJump={jumpToMessage}
        />
      )}

      {quoteOpen && (
        <QuoteBlogModal
          onClose={() => setQuoteOpen(false)}
          onPick={(b) => {
            // 单附件：再选即替换；弹窗退场由 QuoteBlogModal 自身的 requestClose 柔和收起
            setBlogQuote(b);
          }}
        />
      )}

      {lightbox && <ImageLightbox src={lightbox.url} alt="讨论图片" onClose={closeLightbox} />}

      {avatarMenu && (
        <AvatarMenu
          target={avatarMenu.author}
          anchor={avatarMenu.anchor}
          onClose={() => setAvatarMenu(null)}
          onPat={() => {
            const target = avatarMenu.author;
            void sendPat(target);
          }}
          onMention={() => {
            const target = avatarMenu.author;
            insertMention(target.username);
          }}
        />
      )}

      {/* 消息操作菜单：桌面右键 / 触屏长按唤出。「保存」只有私聊（且未删、
          非拍一拍）才有 —— 大区消息不进保存箱，服务端也会拒。 */}
      {messageMenu && (
        <ChatMessageMenu
          msg={messageMenu.msg}
          anchor={messageMenu.anchor}
          saved={savedIds.has(messageMenu.msg.id)}
          canSave={
            activeChannel?.kind === 'direct' && !messageMenu.msg.is_deleted && !messageMenu.msg.pat
          }
          canReply={!messageMenu.msg.is_deleted && !messageMenu.msg.pat}
          canCopy={!messageMenu.msg.is_deleted && !messageMenu.msg.pat && !!messageMenu.msg.content}
          canDetail={
            !messageMenu.msg.is_deleted &&
            !messageMenu.msg.pat &&
            messageMenu.msg.content.trim() !== ''
          }
          canDelete={messageMenu.msg.author.id === currentUserId || isAdmin}
          onToggleSave={(m) => void handleToggleSave(m)}
          onReply={(m) => handleReply(m)}
          onCopy={handleCopyMessage}
          onOpenDetail={openMessageDetail}
          onDelete={(m) => void handleDelete(m)}
          onClose={() => setMessageMenu(null)}
        />
      )}

      {/* 消息详情：单击正文打开。动作与右键 / 长按菜单共用同一套权限判定；
          「保存 / 复制」留在面板里继续用，「回复 / 删除」先关面板再执行。 */}
      {messageDetail && (
        <ChatMessageDetail
          msg={messageDetail}
          saved={savedIds.has(messageDetail.id)}
          currentUsername={currentUsername}
          canSave={
            activeChannel?.kind === 'direct' && !messageDetail.is_deleted && !messageDetail.pat
          }
          canReply={!messageDetail.is_deleted && !messageDetail.pat}
          canCopy={!messageDetail.is_deleted && !messageDetail.pat && !!messageDetail.content}
          canDelete={messageDetail.author.id === currentUserId || isAdmin}
          onToggleSave={(m) => void handleToggleSave(m)}
          onReply={handleReply}
          onCopy={handleCopyMessage}
          onDelete={(m) => void handleDelete(m)}
          onImageClick={openLightbox}
          onClose={closeMessageDetail}
        />
      )}
      </div>
    </ChatRmdProvider>
  );
}
