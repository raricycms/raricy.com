'use client';

// ─────────────────────────────────────────────────────────────────────────────
// ChatChannelMenu.tsx — 会话行的操作菜单（右键或点「⋯」唤出）
//
// 支持两种锚点：按钮矩形（点「⋯」）与指针坐标（桌面右键）；统一 portal 到 body
// + position: fixed + 外部点击/Esc/滚动收起。
// 动作：置顶/取消置顶（私聊）· 标为已读（有未读时）· 静音/取消静音 · 查看个人资料（私聊）· 删除会话（私聊）。
// ─────────────────────────────────────────────────────────────────────────────

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { CheckCheck, Pin, PinOff, Trash2, User, Volume2, VolumeX } from 'lucide-react';
import { useExitTransition } from '@/app/components/useExitTransition';
import { FEEDBACK_MS } from '@/lib/motion';
import type { ChatChannelDTO } from '@/lib/chat-shared';
import { useChatMenuBehavior } from './useChatMenu';

export interface ChannelMenuAnchor {
  /** 点「⋯」按钮时传入按钮矩形；桌面右键时传 x / y。 */
  rect?: DOMRect;
  x?: number;
  y?: number;
  /** 触发按钮：关闭后焦点归还。 */
  trigger?: HTMLElement;
  /** 这次是键盘打开的吗（Enter/Space 激活按钮时按钮处于 :focus-visible）。 */
  fromKeyboard?: boolean;
}

const MENU_GAP = 6;
const VIEWPORT_PAD = 10;

export default function ChatChannelMenu({
  channel,
  hasUnread = false,
  anchor,
  onPin,
  onMarkRead,
  onMute,
  onHide,
  onClose,
}: {
  channel: ChatChannelDTO;
  hasUnread?: boolean;
  anchor: ChannelMenuAnchor;
  onPin?: (pinned: boolean) => void;
  onMarkRead?: () => void;
  onMute: (muted: boolean) => void;
  onHide: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ox: number; oy: number } | null>(null);
  const { leaving, requestClose } = useExitTransition(onClose, FEEDBACK_MS);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top: number;
    let left: number;
    let anchorX: number;
    let anchorY: number;
    if (anchor.rect) {
      top = anchor.rect.bottom + MENU_GAP;
      let up = false;
      if (top + h > vh - VIEWPORT_PAD) {
        top = Math.max(VIEWPORT_PAD, anchor.rect.top - MENU_GAP - h);
        up = true;
      }
      left = anchor.rect.left;
      anchorX = anchor.rect.left + anchor.rect.width / 2;
      anchorY = up ? anchor.rect.top : anchor.rect.bottom;
    } else {
      top = anchor.y ?? VIEWPORT_PAD;
      if (top + h > vh - VIEWPORT_PAD) {
        top = Math.max(VIEWPORT_PAD, top - h);
      }
      left = anchor.x ?? VIEWPORT_PAD;
      anchorX = anchor.x ?? left;
      anchorY = anchor.y ?? top;
    }
    left = Math.min(Math.max(VIEWPORT_PAD, left), Math.max(VIEWPORT_PAD, vw - w - VIEWPORT_PAD));
    const ox = Math.min(Math.max(0, anchorX - left), w);
    const oy = Math.min(Math.max(0, anchorY - top), h);
    setPos({ top, left, ox, oy });
  }, [anchor]);

  useChatMenuBehavior({
    menuRef: ref,
    trigger: anchor.trigger ?? null,
    fromKeyboard: anchor.fromKeyboard === true,
    ready: !!pos && !leaving,
    onClose: requestClose,
  });

  const run = (fn: () => void) => () => {
    if (leaving) return;
    requestClose();
    fn();
  };

  const isDirect = channel.kind === 'direct';

  return createPortal(
    <div
      ref={ref}
      className={`chat-menu${pos ? ' is-ready' : ''}${leaving ? ' is-leaving' : ''}`}
      role="menu"
      aria-label={`${channel.title} 的操作`}
      style={
        {
          top: pos?.top,
          left: pos?.left,
          visibility: pos ? 'visible' : 'hidden',
          '--menu-ox': pos ? `${pos.ox}px` : '0px',
          '--menu-oy': pos ? `${pos.oy}px` : '0px',
        } as CSSProperties
      }
    >
      {isDirect && onPin && (
        <button
          type="button"
          role="menuitem"
          className="chat-menu__item"
          onClick={run(() => onPin(!channel.pinned))}
        >
          {channel.pinned ? (
            <PinOff strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Pin strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{channel.pinned ? '取消置顶' : '置顶会话'}</span>
        </button>
      )}
      {hasUnread && onMarkRead && (
        <button
          type="button"
          role="menuitem"
          className="chat-menu__item"
          onClick={run(onMarkRead)}
        >
          <CheckCheck strokeWidth={1.75} aria-hidden="true" />
          <span>标为已读</span>
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        className="chat-menu__item"
        onClick={run(() => onMute(!channel.muted))}
      >
        {channel.muted ? (
          <Volume2 strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <VolumeX strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{channel.muted ? '取消静音' : '静音通知'}</span>
      </button>
      {isDirect && channel.peer && (
        <Link
          role="menuitem"
          className="chat-menu__item"
          href={`/u/${channel.peer.id}`}
          onClick={requestClose}
        >
          <User strokeWidth={1.75} aria-hidden="true" />
          <span>查看个人资料</span>
        </Link>
      )}
      {isDirect && (
        <button
          type="button"
          role="menuitem"
          className="chat-menu__item chat-menu__item--danger"
          onClick={run(onHide)}
        >
          <Trash2 strokeWidth={1.75} aria-hidden="true" />
          <span>删除会话</span>
        </button>
      )}
    </div>,
    document.body
  );
}
