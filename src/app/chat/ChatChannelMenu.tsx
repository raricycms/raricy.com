'use client';

// ─────────────────────────────────────────────────────────────────────────────
// ChatChannelMenu.tsx — 会话行的操作菜单（右键或点「⋯」唤出）
//
// 支持两种锚点：按钮矩形（点「⋯」）与指针坐标（桌面右键）；统一 portal 到 body
// + position: fixed + 外部点击/Esc/滚动收起。
// 动作：置顶/取消置顶（私聊）· 标为已读（有未读时）· 静音/取消静音 · 查看个人资料（私聊）· 删除会话（私聊）。
// ─────────────────────────────────────────────────────────────────────────────

import { useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { CheckCheck, Pin, PinOff, Trash2, User, Volume2, VolumeX } from 'lucide-react';
import { useExitTransition } from '@/app/components/useExitTransition';
import { FEEDBACK_MS, MOTION_MS } from '@/lib/motion';
import type { ChatChannelDTO } from '@/lib/chat-shared';
import {
  isChatSheetViewport,
  useChatMenuBehavior,
  useMenuCornerLayout,
  useSheetDragDismiss,
} from './useChatMenu';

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
  const innerRef = useRef<HTMLDivElement>(null);
  const sheetMode = isChatSheetViewport();
  const { leaving, requestClose } = useExitTransition(onClose, sheetMode ? MOTION_MS : FEEDBACK_MS);
  const { layout, open, isSheet, classNameSuffix, shellStyle } = useMenuCornerLayout(
    ref,
    innerRef,
    {
      rect: anchor.rect,
      x: anchor.x,
      y: anchor.y,
      gap: anchor.rect ? MENU_GAP : 2,
      pad: VIEWPORT_PAD,
      sheet: sheetMode,
    },
    anchor
  );

  useSheetDragDismiss(ref, isSheet && !leaving, requestClose);

  useChatMenuBehavior({
    menuRef: ref,
    trigger: anchor.trigger ?? null,
    fromKeyboard: anchor.fromKeyboard === true,
    isSheet,
    ready: !!layout && !leaving,
    onClose: requestClose,
  });

  const run = (fn: () => void) => () => {
    if (leaving) return;
    requestClose();
    fn();
  };

  const isDirect = channel.kind === 'direct';

  return createPortal(
    <>
      {isSheet && (
        <div
          className={`chat-sheet-scrim${open && !leaving ? ' is-open' : ''}${leaving ? ' is-leaving' : ''}`}
          onClick={requestClose}
          aria-hidden="true"
        />
      )}
      <div
        ref={ref}
        className={`chat-menu${classNameSuffix}${leaving ? ' is-leaving' : ''}`}
        role="menu"
        aria-label={`${channel.title} 的操作`}
        style={shellStyle}
      >
        <div ref={innerRef} className="chat-menu__inner">
          {isSheet && (
            <>
              <div className="chat-sheet__handle" aria-hidden="true" />
              <div className="chat-sheet__preview">
                <span className="chat-sheet__preview-author">{channel.title}</span>
              </div>
            </>
          )}
          {isDirect && onPin && (
            <button
              type="button"
              role="menuitem"
              className="chat-menu__item"
              onClick={run(() => onPin(!channel.pinned))}
            >
              {channel.pinned ? (
                <PinOff strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Pin strokeWidth={1.8} aria-hidden="true" />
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
              <CheckCheck strokeWidth={1.8} aria-hidden="true" />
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
              <Volume2 strokeWidth={1.8} aria-hidden="true" />
            ) : (
              <VolumeX strokeWidth={1.8} aria-hidden="true" />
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
              <User strokeWidth={1.8} aria-hidden="true" />
              <span>查看个人资料</span>
            </Link>
          )}
          {isDirect && (
            <>
              <div className="chat-menu__sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="chat-menu__item chat-menu__item--danger"
                onClick={run(onHide)}
              >
                <Trash2 strokeWidth={1.8} aria-hidden="true" />
                <span>删除会话</span>
              </button>
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  );
}
