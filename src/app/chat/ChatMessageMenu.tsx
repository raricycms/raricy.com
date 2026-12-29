'use client';

// ─────────────────────────────────────────────────────────────────────────────
// ChatMessageMenu.tsx — 单条消息的操作菜单（回复 / 复制 / 保存 / 删除）。
//
// 两个入口打开同一份菜单：桌面右键、触屏长按（消息上没有常驻按钮）。
// 菜单项按权限出现：回复（未删除、非拍一拍）/ 复制（有正文）/
// 保存（私聊、未删除、非拍一拍）/ 删除（本人或管理员）。
//
// 打开菜单不给消息本身加任何持久外观（不铺底色、不改气泡）：菜单浮层自己就是
// 「正在操作哪条」的指示，关掉后消息应恢复原样。
//
// 【定位】portal + position: fixed + useLayoutEffect 量尺寸摆位 —— 与 AvatarMenu /
// ChatChannelMenu 同一套（消息列表 .chat-list 是 overflow:auto，就地 absolute 会被
// 裁掉）。右键 / 长按落点都转换成视口坐标，两个方向夹入视口，放不下就翻到另一侧。
//
// 【皮肤】三个讨论菜单共用 `.chat-menu` 这一套（原来叫 .chat-avatar-menu，加第三个
// 使用者时改了名 —— 它本来就不是头像专属的）。
// ─────────────────────────────────────────────────────────────────────────────

import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookmarkCheck, Copy, CornerUpLeft, FileText, Trash2 } from 'lucide-react';
import { useExitTransition } from '@/app/components/useExitTransition';
import { FEEDBACK_MS, MOTION_MS } from '@/lib/motion';
import { stripPreviewTokens, type ChatMessageDTO } from '@/lib/chat-shared';
import {
  isChatSheetViewport,
  useChatMenuBehavior,
  useMenuCornerLayout,
  useSheetDragDismiss,
} from './useChatMenu';

/** 右键 / 长按落点的视口坐标。 */
export interface MessageMenuAnchor {
  x: number;
  y: number;
  fromKeyboard?: boolean;
  /** 由触屏长按触发：自动以底部动作表（Bottom Sheet）呈现，避免手指遮挡。 */
  fromTouch?: boolean;
  /** 可选的触发控件：关闭后把焦点还给它。消息上没有常驻入口，通常不传。 */
  trigger?: HTMLButtonElement;
}

/** 菜单与指针落点的间距（避免菜单正好压住点击处的文字）。 */
const MENU_GAP = 2;
/** 与视口边缘的最小留白。 */
const VIEWPORT_PAD = 10;

export default function ChatMessageMenu({
  msg,
  anchor,
  saved,
  canSave,
  canReply,
  canCopy,
  canDetail = false,
  canDelete,
  onToggleSave,
  onReply,
  onCopy,
  onOpenDetail,
  onDelete,
  onClose,
}: {
  /** 当前操作的这条消息（菜单项按它决定哪些动作可用） */
  msg: ChatMessageDTO;
  anchor: MessageMenuAnchor;
  /** 我在保存箱里存过这条（菜单项显示「已保存」，点一下是取消） */
  saved: boolean;
  /** 只有私聊、未删除、非拍一拍的消息能进保存箱（大区消息不进） */
  canSave: boolean;
  canReply: boolean;
  /** 有正文且未删除 / 非拍一拍：复制走正文原文（不是渲染后的富文本）。 */
  canCopy: boolean;
  /** 是否允许在菜单中打开「详情与选字」（触屏动作表作为消息详情与选字的唯一入口）。 */
  canDetail?: boolean;
  canDelete: boolean;
  onToggleSave: (m: ChatMessageDTO) => void;
  onReply: (m: ChatMessageDTO) => void;
  onCopy: (m: ChatMessageDTO) => void;
  onOpenDetail?: (m: ChatMessageDTO) => void;
  onDelete: (m: ChatMessageDTO) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const sheetMode = isChatSheetViewport(anchor.fromTouch);
  const { leaving, requestClose } = useExitTransition(onClose, sheetMode ? MOTION_MS : FEEDBACK_MS);
  const { layout, open, isSheet, classNameSuffix, shellStyle } = useMenuCornerLayout(
    ref,
    innerRef,
    { x: anchor.x, y: anchor.y, gap: MENU_GAP, pad: VIEWPORT_PAD, sheet: sheetMode },
    anchor
  );

  useSheetDragDismiss(ref, isSheet && !leaving, requestClose);

  useChatMenuBehavior({
    menuRef: ref,
    trigger: anchor.trigger ?? null,
    fromKeyboard: anchor.fromKeyboard !== false,
    isSheet,
    ready: !!layout && !leaving,
    onClose: requestClose,
  });

  // 菜单项一律「先启动对称退场（立即 pointer-events: none）、再执行」：不挡 confirm / 输入聚焦。
  const run = (fn: (m: ChatMessageDTO) => void) => () => {
    if (leaving) return;
    requestClose();
    fn(msg);
  };

  // 「详情与选字」仅在底部动作表（触屏/窄屏）里提供：桌面端左键单击气泡直接进详情，右键保持精简。
  const showDetailItem = isSheet && canDetail && !!onOpenDetail;
  const hasSafeAction = canReply || canCopy || canSave || showDetailItem;

  const previewText = msg.pat
    ? `拍了拍 ${msg.pat.target_name}`
    : msg.is_deleted
      ? '该消息已删除'
      : stripPreviewTokens(msg.content).replace(/\s+/g, ' ').trim() ||
        (msg.image ? '图片' : msg.blog ? `博客 · ${msg.blog.title}` : '');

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
        aria-label="消息操作"
        style={shellStyle}
      >
        <div ref={innerRef} className="chat-menu__inner">
          {isSheet && (
            <>
              <div className="chat-sheet__handle" aria-hidden="true" />
              <div className="chat-sheet__preview">
                <span className="chat-sheet__preview-author">{msg.author.username}</span>
                {previewText && <span className="chat-sheet__preview-text">{previewText}</span>}
              </div>
            </>
          )}
          {canReply && (
            <button type="button" role="menuitem" className="chat-menu__item" onClick={run(onReply)}>
              <CornerUpLeft strokeWidth={1.8} aria-hidden="true" />
              <span>回复</span>
            </button>
          )}
          {canCopy && (
            <button type="button" role="menuitem" className="chat-menu__item" onClick={run(onCopy)}>
              <Copy strokeWidth={1.8} aria-hidden="true" />
              <span>复制</span>
            </button>
          )}
          {canSave && (
            <button
              type="button"
              role="menuitem"
              className="chat-menu__item"
              onClick={run(onToggleSave)}
              title={saved ? '从保存箱里移除（消息本身不会被删除）' : '保存到保存箱（只有自己看得到）'}
            >
              {saved ? (
                <BookmarkCheck strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <Bookmark strokeWidth={1.8} aria-hidden="true" />
              )}
              <span>{saved ? '已保存' : '保存'}</span>
            </button>
          )}
          {showDetailItem && onOpenDetail && (
            <button
              type="button"
              role="menuitem"
              className="chat-menu__item"
              onClick={run(onOpenDetail)}
            >
              <FileText strokeWidth={1.8} aria-hidden="true" />
              <span>详情与选字</span>
            </button>
          )}
          {canDelete && (
            <>
              {hasSafeAction && <div className="chat-menu__sep" role="separator" />}
              <button
                type="button"
                role="menuitem"
                className="chat-menu__item chat-menu__item--danger"
                onClick={run(onDelete)}
              >
                <Trash2 strokeWidth={1.8} aria-hidden="true" />
                <span>删除</span>
              </button>
            </>
          )}
        </div>
      </div>
    </>,
    document.body
  );
}
