'use client';

// ─────────────────────────────────────────────────────────────────────────────
// AvatarMenu.tsx — 消息头像的选项框（拍一拍 / 访问个人主页 / @ta / 取消）。
//
// 用 portal + position: fixed 而不是就地 absolute：消息列表 .chat-list 是
// overflow:auto（一个方向设了 auto，另一个方向也会被算成 auto），就地定位会被
// 列表边缘裁掉，靠顶部/底部的消息尤其明显。portal 到 body 后只需按视口夹取。
//
// 定位在 useLayoutEffect 里做（渲染后、paint 前），先量自身尺寸再摆位，
// 因此不会出现「先闪在错误位置再跳过去」。
// ─────────────────────────────────────────────────────────────────────────────

import { useRef } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { AtSign, Hand, User } from 'lucide-react';
import { useExitTransition } from '@/app/components/useExitTransition';
import { FEEDBACK_MS, MOTION_MS } from '@/lib/motion';
import {
  isChatSheetViewport,
  useChatMenuBehavior,
  useMenuCornerLayout,
  useSheetDragDismiss,
} from './useChatMenu';

/** 锚点：头像按钮的视口矩形 + 对齐方向。 */
export interface AvatarMenuAnchor {
  rect: DOMRect;
  /** 我方消息头像在右侧 → 菜单右对齐，避免溢出屏幕 */
  alignRight: boolean;
  /** 触发按钮：关闭后焦点归还，也用于「再点同一个头像 = 收起」的 toggle 判定。 */
  trigger?: HTMLButtonElement;
  /** 这次是键盘打开的吗（Enter/Space 激活按钮时按钮处于 :focus-visible）。 */
  fromKeyboard?: boolean;
}

const MENU_GAP = 8; // 菜单与头像的间距
const VIEWPORT_PAD = 10; // 与视口边缘的最小留白

export default function AvatarMenu({
  target,
  anchor,
  onPat,
  onMention,
  onClose,
}: {
  /** 被点击头像的用户 */
  target: { id: string; username: string };
  anchor: AvatarMenuAnchor;
  onPat: () => void;
  onMention: () => void;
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
      alignRight: anchor.alignRight,
      gap: MENU_GAP,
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
        aria-label={`${target.username} 的操作`}
        style={shellStyle}
      >
        <div ref={innerRef} className="chat-menu__inner">
          {isSheet && (
            <>
              <div className="chat-sheet__handle" aria-hidden="true" />
              <div className="chat-sheet__preview">
                <span className="chat-sheet__preview-author">{target.username}</span>
              </div>
            </>
          )}
          <button type="button" role="menuitem" className="chat-menu__item" onClick={run(onPat)}>
            <Hand strokeWidth={1.8} aria-hidden="true" />
            <span>拍一拍</span>
          </button>
          <Link
            className="chat-menu__item"
            role="menuitem"
            href={`/u/${target.id}`}
            onClick={requestClose}
          >
            <User strokeWidth={1.8} aria-hidden="true" />
            <span>访问个人主页</span>
          </Link>
          <button type="button" role="menuitem" className="chat-menu__item" onClick={run(onMention)}>
            <AtSign strokeWidth={1.8} aria-hidden="true" />
            <span>@ta</span>
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
