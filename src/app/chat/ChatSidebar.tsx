'use client';

// ─────────────────────────────────────────────────────────────────────────────
// ChatSidebar.tsx — 新版会话列表侧栏（顶找建 · 中管理 · 底归档）
//
// 结构与动线：
//   · 顶部 52px（与右侧 2A 大胶囊 0px 齐平）：L2 搜索胶囊（Ctrl/Cmd+K）+ 品牌淡蓝 + 发起私聊圆钮；
//     折叠态收为 44×44 + 圆钮与搜索圆钮（点击自动展开并聚焦搜索）。
//   · 第二行微筛选条：「全部 / 未读」切页 + 有未读时显现「全部标为已读」双勾圆钮。
//   · 会话列表：20px 同心圆角条目、.notification-badge 同源轻毛玻璃红字数字角标、
//     无中括号微胶囊状态（草稿 / 有人@你 / 博客 / 图片 / 表情 / 音频）、智能短时间、
//     置顶琥珀图钉，支持桌面右键与悬停「⋯」双入口菜单。
//   · 底部单行收口：左「保存的消息」轻胶囊 + 右「折叠侧栏 / 关闭抽屉」圆钮（保持
//     .chat-sidebar__collapse 选择器契约以兼容既有 e2e 断言）。
// ─────────────────────────────────────────────────────────────────────────────

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import Link from 'next/link';
import {
  Bookmark,
  CheckCheck,
  ChevronsLeft,
  MessageCircle,
  MoreHorizontal,
  Pin,
  Plus,
  Search,
  VolumeX,
  X,
} from 'lucide-react';
import { type ChatChannelDTO } from '@/lib/chat-shared';
import { nowForDb } from '@/lib/db-time';
import { FEEDBACK_MS, MOTION_MS } from '@/lib/motion';
import RaricyLoader from '@/app/components/RaricyLoader';
import Avatar from '@/app/components/Avatar';
import { usePresence } from '@/app/components/useExitTransition';
import ChatChannelMenu, { type ChannelMenuAnchor } from './ChatChannelMenu';

function hasUnreadMark(c: ChatChannelDTO): boolean {
  return c.kind === 'lobby' ? (c.mention_count ?? 0) > 0 : c.unread_count > 0;
}

/** 侧栏智能短时间（UTC+8 钟面，与右侧中轴胶囊语系一致）：刚刚 / HH:mm / 昨天 / M月D日 / YYYY/M/D */
function fmtShortTime(ts: string | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const now = nowForDb();
  const diffMs = now.getTime() - d.getTime();
  if (diffMs >= 0 && diffMs < 60_000) return '刚刚';

  const dayOf = (x: Date) => `${x.getUTCFullYear()}-${x.getUTCMonth() + 1}-${x.getUTCDate()}`;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (dayOf(d) === dayOf(now)) return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (dayOf(d) === dayOf(yesterday)) return '昨天';
  if (d.getUTCFullYear() === now.getUTCFullYear()) {
    return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
  }
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/** 把预览文本前缀中的 [博客]/[图片]/[表情]/[音频] 拆成结构化微胶囊（清零老式中括号）。 */
function parseMediaPreview(text: string): { tag: string | null; rest: string } {
  const m = /^\[(博客|图片|表情|音频)\]\s*(.*)$/.exec(text);
  if (m) return { tag: m[1], rest: m[2] };
  return { tag: null, rest: text };
}

const SidebarRow = memo(function SidebarRow({
  ch,
  active,
  hidden = false,
  draftText,
  onClick,
  onOpenMenu,
}: {
  ch: ChatChannelDTO;
  active: boolean;
  hidden?: boolean;
  draftText: string;
  onClick: () => void;
  onOpenMenu: (ch: ChatChannelDTO, anchor: ChannelMenuAnchor) => void;
}) {
  const isLobby = ch.kind === 'lobby';
  const showMark = hasUnreadMark(ch);
  const markCount = isLobby ? 0 : ch.unread_count;
  const markPresence = usePresence(showMark, FEEDBACK_MS);
  const [shownMarkCount, setShownMarkCount] = useState(markCount);
  useEffect(() => {
    if (showMark) setShownMarkCount(markCount);
  }, [showMark, markCount]);
  const displayMarkCount = showMark ? markCount : shownMarkCount;
  const shortTime = fmtShortTime(ch.last_message?.created_at);

  const trimmedDraft = !active ? draftText.trim() : '';
  let leadFlag: { kind: 'draft' | 'mention'; label: string } | null = null;
  let mediaTag: string | null = null;
  let authorTag: string | null = null;
  let bodyText = '';

  if (trimmedDraft) {
    leadFlag = { kind: 'draft', label: '草稿' };
    bodyText = trimmedDraft;
  } else if (ch.last_message) {
    const rawContent = ch.last_message.content || '';
    const parsed = parseMediaPreview(rawContent);
    const cleanText = parsed.rest.replace(/^\[(.+)\]$/, '$1');
    if (isLobby && ch.last_message.author_name) {
      authorTag = ch.last_message.author_name;
    }
    if (isLobby && showMark) {
      leadFlag = { kind: 'mention', label: '有人@你' };
    }
    mediaTag = parsed.tag;
    bodyText = cleanText;
  } else {
    bodyText = isLobby ? '来聊聊吧' : '开始对话';
  }

  return (
    <div
      className={`chat-chan-slot${hidden ? ' is-filtered-out' : ''}`}
      data-channel-id={ch.id}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
    >
      <div className="chat-chan-slot__inner">
        <div
          className="chat-chan-wrap"
          onContextMenu={(e) => {
            e.preventDefault();
            onOpenMenu(ch, { x: e.clientX, y: e.clientY });
          }}
        >
          <button
            type="button"
            className={`chat-chan${active ? ' is-active' : ''}${showMark ? ' has-unread' : ''}`}
            onClick={onClick}
            title={ch.title}
          >
            <span className="chat-chan__iconwrap">
              {isLobby ? (
                <span className="chat-chan__icon" aria-hidden="true">
                  <MessageCircle strokeWidth={1.75} />
                </span>
              ) : ch.peer ? (
                <Avatar
                  userId={ch.peer.id}
                  frameUrl={ch.peer.frame_url}
                  alt=""
                  loading="lazy"
                  className="chat-chan__avatar"
                />
              ) : null}
              {markPresence.mounted && (
                <span
                  className={`chat-chan__mark${displayMarkCount > 0 ? ' chat-chan__mark--num' : ''}${markPresence.leaving ? ' is-leaving' : ''}`}
                  role="img"
                  aria-label={displayMarkCount > 0 ? `${displayMarkCount} 条未读` : '有新的提及'}
                >
                  {displayMarkCount > 0 && (
                    <span className="chat-chan__mark-num numeric">
                      {displayMarkCount > 99 ? '99+' : displayMarkCount}
                    </span>
                  )}
                </span>
              )}
            </span>
            <span className="chat-chan__main">
              <span className="chat-chan__top">
                <span className="chat-chan__title">
                  <span className="chat-chan__title-text">{ch.title}</span>
                  {ch.pinned && !isLobby && (
                    <span className="chat-chan__pin" aria-label="已置顶" title="已置顶">
                      <Pin strokeWidth={2.1} aria-hidden="true" />
                    </span>
                  )}
                  {ch.muted && (
                    <span className="chat-chan__muted" aria-label="已静音" title="已静音">
                      <VolumeX strokeWidth={2.1} aria-hidden="true" />
                    </span>
                  )}
                </span>
                {shortTime && <span className="chat-chan__time numeric">{shortTime}</span>}
              </span>
              <span className="chat-chan__preview-line">
                {(() => {
                  const soloMedia = !!mediaTag && !leadFlag && !authorTag && !bodyText;
                  const hasLeadingPill = !!leadFlag || (!!mediaTag && !soloMedia && !authorTag);
                  const hasTrailingPill = !!mediaTag && !soloMedia && !bodyText;
                  return (
                    <span
                      className={`chat-chan__preview${hasLeadingPill ? ' chat-chan__preview--nested' : ''}${hasTrailingPill ? ' chat-chan__preview--tail' : ''}${soloMedia ? ' chat-chan__preview--solo' : ''}`}
                    >
                      {leadFlag && (
                        <span className={`chat-chan__flag chat-chan__flag--${leadFlag.kind}`}>
                          {leadFlag.label}
                        </span>
                      )}
                      {mediaTag ? (
                        soloMedia ? (
                          <span className="chat-chan__preview-text chat-chan__preview-text--media">
                            {mediaTag}
                          </span>
                        ) : (
                          <>
                            {authorTag && (
                              <span className="chat-chan__author chat-chan__author--before-flag">
                                <span className="chat-chan__author-name">{authorTag}</span>：
                              </span>
                            )}
                            <span className="chat-chan__flag chat-chan__flag--media">{mediaTag}</span>
                            {bodyText && <span className="chat-chan__preview-text">{bodyText}</span>}
                          </>
                        )
                      ) : authorTag ? (
                        <span className="chat-chan__preview-text">
                          <span className="chat-chan__author">{authorTag}：</span>
                          {bodyText}
                        </span>
                      ) : (
                        bodyText && <span className="chat-chan__preview-text">{bodyText}</span>
                      )}
                    </span>
                  );
                })()}
              </span>
            </span>
          </button>
          <button
            type="button"
            className="chat-chan__more"
            onClick={(e) =>
              onOpenMenu(ch, {
                rect: e.currentTarget.getBoundingClientRect(),
                trigger: e.currentTarget,
                fromKeyboard: e.currentTarget.matches(':focus-visible'),
              })
            }
            aria-label={`${ch.title} 的更多操作`}
            title="更多操作"
          >
            <MoreHorizontal strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
});

export default function ChatSidebar({
  channels,
  activeId,
  collapsed,
  drawerOpen = false,
  loaded,
  drafts,
  searchInputRef,
  onToggleCollapse,
  onExpandAndFocusSearch,
  onSelect,
  onNewChat,
  onPin,
  onMarkRead,
  onMarkAllRead,
  onMute,
  onHide,
}: {
  channels: ChatChannelDTO[];
  activeId: string | null;
  collapsed: boolean;
  /** 移动端抽屉开合态：关闭抽屉或切换频道时自动清掉残余会话菜单，杜绝幽灵菜单。 */
  drawerOpen?: boolean;
  loaded: boolean;
  drafts: Record<string, string>;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onToggleCollapse: () => void;
  onExpandAndFocusSearch: () => void;
  onSelect: (id: string) => void;
  onNewChat: (initialQuery?: string) => void;
  onPin: (ch: ChatChannelDTO, pinned: boolean) => void;
  onMarkRead: (ch: ChatChannelDTO) => void;
  onMarkAllRead: () => void;
  onMute: (ch: ChatChannelDTO, muted: boolean) => void;
  onHide: (ch: ChatChannelDTO) => void;
}) {
  const [menu, setMenu] = useState<{ ch: ChatChannelDTO; anchor: ChannelMenuAnchor } | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  // 切频道或移动端关抽屉时立即清掉会话菜单，防止菜单悬空滞留在消息主区上
  useEffect(() => {
    setMenu(null);
  }, [activeId, drawerOpen]);
  // 首屏频道落地只播一次轻柔错峰入场，避免后续筛选/重排重复闪播
  const enteredOnceRef = useRef(false);
  const [listEntering, setListEntering] = useState(false);
  // FLIP 滑移重排记录：同一筛选条件下置顶/取消置顶/新消息上浮丝滑让位
  const rowTopsRef = useRef<Map<string, number>>(new Map());
  const prevFilterKeyRef = useRef('');

  // 不可用的行（专注模式屏蔽了大区时的那个大区行）不渲染，列表与空态共用。
  const visible = useMemo(() => channels.filter((c) => !c.disabled), [channels]);

  useEffect(() => {
    if (enteredOnceRef.current || visible.length === 0) return;
    enteredOnceRef.current = true;
    setListEntering(true);
    const timer = window.setTimeout(() => setListEntering(false), 1060);
    return () => window.clearTimeout(timer);
  }, [visible.length]);

  const unreadTotal = useMemo(
    () =>
      visible.reduce(
        (acc, c) => acc + (c.kind === 'lobby' ? ((c.mention_count ?? 0) > 0 ? 1 : 0) : c.unread_count),
        0
      ),
    [visible]
  );
  const [shownUnreadTotal, setShownUnreadTotal] = useState(unreadTotal);
  useEffect(() => {
    if (unreadTotal > 0) setShownUnreadTotal(unreadTotal);
  }, [unreadTotal]);
  const displayUnreadTotal = unreadTotal > 0 ? unreadTotal : shownUnreadTotal;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visible.filter((c) => {
      if (filterMode === 'unread' && !hasUnreadMark(c)) return false;
      if (!q) return true;
      const draft = drafts[c.id] ?? '';
      return (
        c.title.toLowerCase().includes(q) ||
        (c.last_message?.content ?? '').toLowerCase().includes(q) ||
        (c.last_message?.author_name ?? '').toLowerCase().includes(q) ||
        draft.toLowerCase().includes(q)
      );
    });
  }, [visible, filterMode, searchQuery, drafts]);

  const filteredIds = useMemo(() => new Set(filtered.map((c) => c.id)), [filtered]);
  const filterKey = `${filterMode}:${searchQuery.trim()}`;
  const orderKey = visible.map((c) => c.id).join(',');

  // 持久 DOM 搭配 0fr↔1fr 承载「全部 / 未读」及搜索筛选的可打断展开收拢；
  // 同一筛选下发生置顶/取消置顶/新消息上浮时，仍由 WAAPI FLIP 承担 720ms 滑移重排。
  useLayoutEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-channel-id]'));
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const sameFilter = prevFilterKeyRef.current === filterKey;
    const prevTops = rowTopsRef.current;
    const nextTops = new Map<string, number>();

    for (const row of rows) {
      const id = row.dataset.channelId;
      if (!id || row.classList.contains('is-filtered-out')) continue;
      // 仅管理本 hook 创建的 FLIP WAAPI 动画，绝不误杀 CSS 0fr↔1fr / opacity 过渡
      const flipAnims =
        typeof row.getAnimations === 'function'
          ? row.getAnimations().filter((a) => a.id === 'chat-chan-flip')
          : [];
      const visualBefore = row.getBoundingClientRect().top;
      if (flipAnims.length > 0) {
        flipAnims.forEach((a) => a.cancel());
      }
      const nextTop = row.getBoundingClientRect().top;
      nextTops.set(id, nextTop);

      if (sameFilter && !reduced && prevTops.has(id)) {
        const originTop = flipAnims.length > 0 ? visualBefore : prevTops.get(id)!;
        const dy = originTop - nextTop;
        if (Math.abs(dy) >= 2 && typeof row.animate === 'function') {
          row.animate(
            [
              { transform: `translate3d(0, ${dy}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ],
            {
              id: 'chat-chan-flip',
              duration: MOTION_MS,
              easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            }
          );
        }
      }
    }

    rowTopsRef.current = nextTops;
    prevFilterKeyRef.current = filterKey;
  }, [orderKey, filterKey]);

  const lobbyRows = useMemo(() => visible.filter((c) => c.kind === 'lobby'), [visible]);
  const directRows = useMemo(() => visible.filter((c) => c.kind !== 'lobby'), [visible]);
  const hasVisibleLobby = lobbyRows.some((c) => filteredIds.has(c.id));
  const hasVisibleDirect = directRows.some((c) => filteredIds.has(c.id));

  const showFilteredEmpty = visible.length > 0 && filtered.length === 0;
  const trimmedSearch = searchQuery.trim();
  const [emptyQuerySnapshot, setEmptyQuerySnapshot] = useState(trimmedSearch);
  useEffect(() => {
    if (showFilteredEmpty) setEmptyQuerySnapshot(trimmedSearch);
  }, [showFilteredEmpty, trimmedSearch]);
  const displayEmptyQuery = showFilteredEmpty ? trimmedSearch : emptyQuerySnapshot;

  return (
    <aside className="chat-sidebar" aria-label="会话列表">
      {/* 第一行（56px，与右侧 2A 大胶囊 0px 水平齐平）：搜会话 + 发起私聊 */}
      <div className="chat-sidebar__top">
        <div className="chat-sidebar__search">
          <Search className="chat-sidebar__search-icon" strokeWidth={1.85} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            className="chat-sidebar__search-input"
            placeholder="搜索会话"
            aria-label="搜索会话"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="chat-sidebar__search-clear"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="清空搜索"
            >
              <X strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="button"
          className="chat-new-btn"
          onClick={() => onNewChat()}
          title="发起私聊"
          aria-label="发起私聊"
        >
          <Plus strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      {/* 第二行（48px 恒定高度）：展开态为「全部 / 未读」+ 全部标为已读，折叠态原位交叉淡显为搜索圆钮，保证会话列表 0px 竖向零跳动 */}
      <div className="chat-sidebar__filter-shell">
        <div className="chat-sidebar__filter">
          <div
            className="segmented chat-sidebar__tabs"
            role="tablist"
            aria-label="会话筛选"
            style={
              {
                '--seg-n': 2,
                '--seg-i': filterMode === 'unread' ? 1 : 0,
              } as CSSProperties
            }
          >
            <span className="segmented__thumb" aria-hidden="true" />
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              className={`segmented__btn chat-sidebar__tab${filterMode === 'all' ? ' is-active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              全部
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'unread'}
              className={`segmented__btn chat-sidebar__tab${filterMode === 'unread' ? ' is-active' : ''}`}
              onClick={() => setFilterMode('unread')}
            >
              <span>未读</span>
              <span
                className={`chat-sidebar__tab-count-slot${unreadTotal === 0 ? ' is-empty' : ''}`}
                aria-hidden={unreadTotal === 0 || undefined}
              >
                <span className="chat-sidebar__tab-count-inner">
                  <span className="chat-sidebar__tab-count numeric">
                    {displayUnreadTotal > 99 ? '99+' : displayUnreadTotal}
                  </span>
                </span>
              </span>
            </button>
          </div>
          <button
            type="button"
            className={`chat-sidebar__mark-all${unreadTotal === 0 ? ' is-hidden' : ''}`}
            onClick={onMarkAllRead}
            disabled={unreadTotal === 0}
            title="全部标为已读"
            aria-label="全部标为已读"
          >
            <CheckCheck strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>
        {/* 折叠态专用搜索触发圆钮：点击自动展开并聚焦搜索框 */}
        <button
          type="button"
          className="chat-sidebar__search-trigger"
          onClick={onExpandAndFocusSearch}
          title="搜索会话 (Ctrl+K)"
          aria-label="搜索会话"
        >
          <Search strokeWidth={1.85} aria-hidden="true" />
        </button>
      </div>

      <div
        ref={listRef}
        className={`chat-sidebar__list${listEntering ? ' chat-sidebar__list--entering' : ''}`}
        data-smooth-scroll
      >
        {lobbyRows.map((c) => (
          <SidebarRow
            key={c.id}
            ch={c}
            active={c.id === activeId}
            hidden={!filteredIds.has(c.id)}
            draftText={drafts[c.id] ?? ''}
            onClick={() => onSelect(c.id)}
            onOpenMenu={(ch, anchor) => setMenu({ ch, anchor })}
          />
        ))}
        {lobbyRows.length > 0 && directRows.length > 0 && (
          <div
            className={`chat-chan-gap${!(hasVisibleLobby && hasVisibleDirect) ? ' is-hidden' : ''}`}
            aria-hidden="true"
          />
        )}
        {directRows.map((c) => (
          <SidebarRow
            key={c.id}
            ch={c}
            active={c.id === activeId}
            hidden={!filteredIds.has(c.id)}
            draftText={drafts[c.id] ?? ''}
            onClick={() => onSelect(c.id)}
            onOpenMenu={(ch, anchor) => setMenu({ ch, anchor })}
          />
        ))}

        {visible.length === 0 ? (
          loaded ? (
            <div className="chat-sidebar__empty">暂无会话</div>
          ) : (
            <RaricyLoader size={28} variant="compact" delayMs={0} label="加载会话…" />
          )
        ) : (
          <div
            className={`chat-sidebar__empty-slot${showFilteredEmpty ? '' : ' is-hidden'}`}
            aria-hidden={!showFilteredEmpty || undefined}
            inert={!showFilteredEmpty || undefined}
          >
            <div className="chat-sidebar__empty-inner">
              <div className="chat-sidebar__empty">
                <span>
                  {displayEmptyQuery
                    ? `未找到「${displayEmptyQuery}」相关会话`
                    : '暂无未读会话'}
                </span>
                {displayEmptyQuery && (
                  <button
                    type="button"
                    className="chat-sidebar__empty-cta"
                    onClick={() => onNewChat(displayEmptyQuery)}
                  >
                    搜索用户并发起私聊
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 底部单行收口：左「保存的消息」+ 右「折叠侧栏 / 关闭抽屉」 */}
      <div className="chat-sidebar__foot">
        <Link className="chat-saved-link" href="/chat/saved" title="保存的消息">
          <Bookmark strokeWidth={1.75} aria-hidden="true" />
          <span className="chat-saved-link__label" aria-hidden={collapsed || undefined}>
            <span>保存的消息</span>
          </span>
        </Link>
        <button
          type="button"
          className="chat-sidebar__collapse"
          onClick={onToggleCollapse}
          aria-label={collapsed ? '展开侧栏' : '折叠侧栏'}
          title={collapsed ? '展开侧栏' : '折叠侧栏'}
        >
          <ChevronsLeft strokeWidth={1.85} aria-hidden="true" />
        </button>
      </div>

      {menu && (
        <ChatChannelMenu
          channel={menu.ch}
          hasUnread={hasUnreadMark(menu.ch)}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          onPin={(pinned) => onPin(menu.ch, pinned)}
          onMarkRead={() => onMarkRead(menu.ch)}
          onMute={(muted) => onMute(menu.ch, muted)}
          onHide={() => onHide(menu.ch)}
        />
      )}
    </aside>
  );
}
