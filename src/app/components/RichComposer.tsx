'use client';

// ─────────────────────────────────────────────────────────────────────────────
// RichComposer.tsx — 富文本输入区（讨论与评论共用）
//
// 结构：附件条（回复 / 引用博客 / 待发图片）在上，下面一整块圆角面板
//       （幽灵工具条 → 自动加高文本框 → 底条：左侧提示 + 右下角提交）。
//
// 【为什么共用】评论区要跟讨论区一样的输入体验（Markdown / 图床附件 / 引用博客），
// 而这些东西的行为细节都是踩出来的 —— 触屏设备没有 Shift 键所以 Enter 只能换行、
// 粘贴与拖拽要走同一条上传校验链路、文本框要清高重算才能正确长高。复制一份必然 drift。
//
// 【状态仍在调用方】本组件是纯展示 + 回调：草稿、待发图片、回复目标都由调用方持有
// （讨论还要按频道存草稿、要在点 @ 时操作 textarea，状态上提更省事）。
//
// 【类名由调用方注入】`className` 是整棵子树的 BEM 前缀：
//   · 讨论传 'chat-composer'    → chat-composer__input / __send …
//   · 评论传 'comment-composer' → comment-composer__input / __send …
// 这样两类场景各有一套样式，而组件本身只有一份（讨论既有的 CSS 与 e2e 选择器
// 一个字节都不用改）。
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useId, useRef, useState } from 'react';
import { BookOpenText, Check, IdCard, Image as ImageIcon, Images, Plus, Smile, X } from 'lucide-react';
import ButtonSpinner from './ButtonSpinner';
import { usePresence } from './useExitTransition';
import { MOTION_MS } from '@/lib/motion';
import { useSheetDragDismiss } from '@/app/chat/useChatMenu';
import { IMAGE_ACCEPT } from '@/lib/image-client';
import type { MentionScope } from '@/lib/mention-shared';
import MentionInput from './MentionInput';
import { isImeKeydown } from './ime-keydown';
import type { PendingImage } from './usePendingImage';
import ImagePickerModal from './ImagePickerModal';
import StickerPicker, { type StickerPickKind } from './StickerPicker';
import UserPicker from './UserPicker';
import { captureCaret, insertAtRange, type CaretRange } from './textarea-insert';

// 触屏设备（手机/平板）的虚拟键盘没有 Shift 键，Enter 只能承担换行，
// 发送交给右下角按钮。按指针/悬停能力判断，比 UA 嗅探稳，混合设备
// （触屏笔记本外接键盘）也不会误判。SSR 先按桌面渲染，挂载后校正。
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(hover: none) and (pointer: coarse)');
    if (!mq) return;
    setCoarse(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setCoarse(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return coarse;
}

export interface ComposerBlogQuote {
  id: string;
  title: string;
  description: string | null;
  author: string | null;
}

/** 回复条预览：label 是「回复 某某」，text 是被回复内容的摘要。 */
export interface ComposerReplyChip {
  label: string;
  text: string;
  /** 被回复者是否为当前用户本人：true 亮品牌淡蓝，false 走中性柔灰（对齐消息列表引文） */
  isSelf?: boolean;
  /** 被回复消息带图时附轻缩略图（与 .chat-msg__reply-thumb 同源） */
  imageUrl?: string | null;
  /** 无正文时的媒体轻标签（替代 [图片]/[博客] 括号） */
  mediaTag?: string | null;
}

export default function RichComposer({
  className,
  variant = 'default',
  text,
  sending,
  sendDisabled = false,
  sendLabel,
  sendingLabel,
  placeholderLead,
  submitVerb,
  pendingImage,
  uploadingImage,
  replyChip,
  replyBadge = null,
  blogQuote,
  textareaRef,
  onTextChange,
  onSend,
  onPickImage,
  onPickFromLibrary,
  onOpenQuote,
  onClearReply,
  onClearBlogQuote,
  onClearImage,
  onStickerPick,
  stickerPickClosesPanel = true,
  hintExtra,
  hintTone = 'normal',
  anonToggle = null,
  dismiss = null,
  dismissSignal = 0,
  mentionScope,
}: {
  /** BEM 前缀，见文件头「类名由调用方注入」。 */
  className: string;
  /** 视觉布局档位：'default' 保持旧式；'comment' 为博客评论区双胶囊；'chat' 为讨论区单行 56px 大胶囊（4C）。 */
  variant?: 'default' | 'comment' | 'chat';
  /** 外部递增信号（如触屏轻点聊天列表空白）：一键收起表情与「+」面板。 */
  dismissSignal?: number;
  /** 当前文章或会话；选人提示由服务端按这个范围过滤。 */
  mentionScope: MentionScope | null;
  text: string;
  sending: boolean;
  /** 除「正在发送」之外的禁用原因（讨论：没有选中频道）。 */
  sendDisabled?: boolean;
  sendLabel: string;
  sendingLabel: string;
  /** 占位符主句，例：'输入消息' / '说点什么…'（触屏/桌面后缀由本组件补）。 */
  placeholderLead: string;
  /** 提交动作的动词，例：'发送' / '发表评论'（用于占位符与提示文案）。 */
  submitVerb: string;
  pendingImage: PendingImage | null;
  uploadingImage: boolean;
  replyChip: ComposerReplyChip | null;
  /** 评论区就地回复顶沿轻胶囊文案（如「回复 @某某」），配合 dismiss 显示在输入面板顶部。 */
  replyBadge?: string | null;
  blogQuote: ComposerBlogQuote | null;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onTextChange: (value: string) => void;
  onSend: () => void;
  onPickImage: (file: File) => void;
  /** 「从图床选择」选中一张已有的图（与上传落在同一条待发附件状态上）。 */
  onPickFromLibrary: (image: PendingImage) => void;
  onOpenQuote: () => void;
  /** 点回复条上的叉。**只有传了 replyChip 才需要**（评论区不再用回复条，所以不传）。 */
  onClearReply?: () => void;
  onClearBlogQuote: () => void;
  onClearImage: () => void;
  onStickerPick: (token: string, kind: StickerPickKind) => void;
  stickerPickClosesPanel?: boolean;
  /** 接近上限或异常时的就地提示；正常输入不占位。 */
  hintExtra?: React.ReactNode;
  /** 计数预警色阶（仅 comment 布局用于琥珀预警与超限警示红）。 */
  hintTone?: 'normal' | 'warn' | 'over';
  anonToggle?: { checked: boolean; onChange: (checked: boolean) => void } | null;
  dismiss?: { label: string; onClick: () => void } | null;
}) {
  const isTouch = useCoarsePointer();
  const limitHintId = useId();
  // 文件 input 归自己持有：选完立即清 value，否则连续选同一个文件不会再触发 change。
  const fileRef = useRef<HTMLInputElement | null>(null);
  // 图床选择弹窗也归自己持有（同 fileRef 的道理：开合是个纯 UI 状态，调用方不关心）。
  const [pickerOpen, setPickerOpen] = useState(false);
  // 表情面板同理 —— 开合是纯 UI 状态，调用方只关心「选中了哪个」。
  const [stickerOpen, setStickerOpen] = useState(false);
  // 名片选择弹窗与**插入位置**：位置必须在点按钮那一刻先捕获（弹窗要抢焦点），
  // 见 textarea-insert.ts 的 captureCaret。
  const [cardOpen, setCardOpen] = useState(false);
  const cardCaretRef = useRef<CaretRange | null>(null);
  // 触屏点开表情面板时会主动 blur 收起软键盘；这里记住失焦前光标，连选多个黄脸表情仍能精准插入且不反复顶起键盘
  const stickerCaretRef = useRef<CaretRange | null>(null);
  // 讨论区 4C 单行大胶囊模式：「+」展开工具浮层、附件区柔顺展开/收起与多行圆角状态
  const [plusOpen, setPlusOpen] = useState(false);
  const [textMultiline, setTextMultiline] = useState(false);
  const plusWrapRef = useRef<HTMLDivElement | null>(null);

  // 外部要求收起输入浮层（例如轻点消息空白区）
  useEffect(() => {
    if (!dismissSignal) return;
    setStickerOpen(false);
    setPlusOpen(false);
  }, [dismissSignal]);

  const isCommentVariant = variant === 'comment';
  const isChatVariant = variant === 'chat';
  const stickerPres = usePresence(stickerOpen, MOTION_MS);
  const stickerWrapRef = useRef<HTMLDivElement | null>(null);
  const replyPres = usePresence(isChatVariant && !!replyChip, MOTION_MS);

  // 移动端底部 Sheet 形态的表情面板支持下拉手势关闭（仅监听 touch 事件，桌面零开销）
  useSheetDragDismiss(
    stickerWrapRef,
    isChatVariant && stickerPres.mounted && !stickerPres.leaving,
    () => setStickerOpen(false)
  );
  const blogPres = usePresence(isChatVariant && !!blogQuote, MOTION_MS);
  const imagePres = usePresence(isChatVariant && !!pendingImage, MOTION_MS);
  const lastReplyRef = useRef(replyChip);
  if (replyChip) lastReplyRef.current = replyChip;
  const lastBlogRef = useRef(blogQuote);
  if (blogQuote) lastBlogRef.current = blogQuote;
  const lastImageRef = useRef(pendingImage);
  if (pendingImage) lastImageRef.current = pendingImage;
  const visibleReply = replyChip ?? lastReplyRef.current;
  const visibleBlog = blogQuote ?? lastBlogRef.current;
  const visibleImage = pendingImage ?? lastImageRef.current;

  const hasAttachments = !!(replyChip || blogQuote || pendingImage);
  const isChatMultiline = isChatVariant && (textMultiline || hasAttachments || text.includes('\n'));

  // 文本被父组件清空（发送完毕或切换频道）时自动收回高度并恢复 56px 单行大胶囊形态
  useEffect(() => {
    if (!isChatVariant) return;
    const el = textareaRef.current;
    if (!text) {
      if (el) el.style.height = '';
      setTextMultiline(false);
      return;
    }
    if (el) {
      el.style.height = 'auto';
      const sh = el.scrollHeight;
      el.style.height = `${Math.min(160, sh)}px`;
      setTextMultiline(text.includes('\n') || sh > 46);
    }
  }, [text, isChatVariant, textareaRef]);

  // 「+」工具浮层：点外部或 Esc 自动收起（pointerdown 兼容触屏单点即关）
  useEffect(() => {
    if (!plusOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!plusWrapRef.current?.contains(e.target as Node)) setPlusOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPlusOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [plusOpen]);

  const toolbarButtons = (
    <>
      <button
        type="button"
        className={`${className}__icon-btn`}
        onClick={onOpenQuote}
        title="引用博客"
        aria-label="引用博客"
      >
        <BookOpenText strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`${className}__icon-btn`}
        onClick={() => fileRef.current?.click()}
        disabled={uploadingImage}
        title="上传图片（图床）"
        aria-label="上传图片"
      >
        {uploadingImage ? '…' : <ImageIcon strokeWidth={1.75} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={`${className}__icon-btn`}
        onClick={() => setPickerOpen(true)}
        disabled={uploadingImage}
        title="从图床选择"
        aria-label="从图床选择"
      >
        <Images strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`${className}__icon-btn`}
        onMouseDown={() => {
          cardCaretRef.current = captureCaret(textareaRef.current);
        }}
        onClick={() => {
          if (!cardCaretRef.current) cardCaretRef.current = captureCaret(textareaRef.current);
          setCardOpen(true);
        }}
        title="插入用户名片"
        aria-label="插入用户名片"
      >
        <IdCard strokeWidth={1.75} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`${className}__icon-btn`}
        onClick={() => setStickerOpen((v) => !v)}
        title="表情"
        aria-label="表情"
        aria-expanded={stickerOpen}
        data-sticker-toggle
      >
        <Smile strokeWidth={1.75} aria-hidden="true" />
      </button>
      <input
        ref={fileRef}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onPickImage(f);
        }}
      />
    </>
  );

  const mentionTextarea = (
    <MentionInput
      aria-describedby={hintExtra ? limitHintId : undefined}
      scope={mentionScope}
      textareaRef={textareaRef}
      onTextChange={onTextChange}
      className={`${className}__input`}
      rows={isCommentVariant ? 2 : 1}
      placeholder={
        isTouch
          ? `${placeholderLead}…`
          : isChatVariant
            ? `${placeholderLead}，Enter ${submitVerb}`
            : `${placeholderLead}，Enter ${submitVerb}，Shift+Enter 换行`
      }
      value={text}
      onFocus={() => {
        // 触屏回到输入框打字时自动收起表情与「+」浮层，杜绝软键盘与面板双叠挤屏
        if (isTouch && isChatVariant) {
          setStickerOpen(false);
          setPlusOpen(false);
        }
      }}
      onChange={(e) => {
        const nextVal = e.target.value;
        onTextChange(nextVal);
        // 自动加高：清高重算，封顶后走 CSS max-height 内滚
        const el = e.currentTarget;
        el.style.height = 'auto';
        const sh = el.scrollHeight;
        const maxH = isCommentVariant ? 240 : isChatVariant ? 160 : 176;
        el.style.height = `${Math.min(maxH, sh)}px`;
        if (isChatVariant) {
          setTextMultiline(nextVal.includes('\n') || sh > 46);
        }
      }}
      onKeyDown={(e) => {
        if (isTouch) return;
        if (isImeKeydown(e.nativeEvent)) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onSend();
        }
      }}
      onPaste={(e) => {
        const f = e.clipboardData.files?.[0];
        if (f) {
          e.preventDefault();
          onPickImage(f);
        }
      }}
    />
  );

  const sendButton = (
    <button
      type="button"
      className={`${className}__send${sending ? ' is-btn-loading' : ''}`}
      onClick={onSend}
      disabled={sending || sendDisabled}
      aria-busy={sending || undefined}
      aria-label={sending ? sendingLabel : undefined}
    >
      <span className={sending ? 'btn-label--hidden' : undefined}>{sendLabel}</span>
      {sending && (
        <span className="btn-spinner-overlay">
          <ButtonSpinner />
        </span>
      )}
    </button>
  );

  return (
    <div
      className={className}
      // 拖拽图片到输入区即上传（与点按钮、粘贴共用同一条 pickImage 校验链路）
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files?.[0];
        if (f) onPickImage(f);
      }}
    >
      {!isCommentVariant && !isChatVariant && replyChip && (
        <div className={`${className}__reply`}>
          <span className={`${className}__reply-text`}>
            {replyChip.label}：{replyChip.text}
          </span>
          <button
            type="button"
            className={`${className}__reply-close`}
            onClick={onClearReply}
            aria-label="取消回复"
          >
            ×
          </button>
        </div>
      )}
      {!isCommentVariant && !isChatVariant && blogQuote && (
        <div className={`${className}__blog`}>
          <BookOpenText className={`${className}__blog-icon`} aria-hidden="true" />
          <span className={`${className}__reply-text`}>{blogQuote.title}</span>
          <button
            type="button"
            className={`${className}__reply-close`}
            onClick={onClearBlogQuote}
            aria-label="移除引用"
          >
            ×
          </button>
        </div>
      )}
      {!isCommentVariant && !isChatVariant && pendingImage && (
        <div className={`${className}__image`}>
          <img src={pendingImage.url} alt="待发送图片" />
          <button
            type="button"
            className={`${className}__image-remove`}
            onClick={onClearImage}
            aria-label="移除图片"
          >
            ×
          </button>
        </div>
      )}

      {isChatVariant ? (
        <div className={`${className}__panel${isChatMultiline ? ' is-multiline' : ''}`}>
          {replyPres.mounted && visibleReply && (
            <div className={`${className}__attach-slot${replyPres.leaving ? ' is-leaving' : ''}`}>
              <div className={`${className}__attach-inner`}>
                <div className={`${className}__reply`}>
                  <span
                    className={`${className}__attach-tag${
                      visibleReply.isSelf
                        ? ` ${className}__attach-tag--me`
                        : ` ${className}__attach-tag--neutral`
                    }`}
                  >
                    {visibleReply.label}
                  </span>
                  {visibleReply.mediaTag ? (
                    <span className={`${className}__attach-media`}>{visibleReply.mediaTag}</span>
                  ) : null}
                  {visibleReply.text ? (
                    <span className={`${className}__reply-text`}>{visibleReply.text}</span>
                  ) : null}
                  {visibleReply.imageUrl ? (
                    <img
                      className={`${className}__reply-thumb`}
                      src={visibleReply.imageUrl}
                      alt="引用的图片"
                    />
                  ) : null}
                  <button
                    type="button"
                    className={`${className}__reply-close`}
                    onClick={onClearReply}
                    aria-label="取消回复"
                  >
                    <X strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}
          {blogPres.mounted && visibleBlog && (
            <div className={`${className}__attach-slot${blogPres.leaving ? ' is-leaving' : ''}`}>
              <div className={`${className}__attach-inner`}>
                <div className={`${className}__blog`}>
                  <span className={`${className}__attach-tag`}>引用博客</span>
                  <span className={`${className}__reply-text`}>{visibleBlog.title}</span>
                  <button
                    type="button"
                    className={`${className}__reply-close`}
                    onClick={onClearBlogQuote}
                    aria-label="移除引用"
                  >
                    <X strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}
          {imagePres.mounted && visibleImage && (
            <div className={`${className}__attach-slot${imagePres.leaving ? ' is-leaving' : ''}`}>
              <div className={`${className}__attach-inner`}>
                <div className={`${className}__image`}>
                  <img src={visibleImage.url} alt="待发送图片" />
                  <button
                    type="button"
                    className={`${className}__image-remove`}
                    onClick={onClearImage}
                    aria-label="移除图片"
                  >
                    <X strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}
          <div className={`${className}__row`}>
            <div className={`${className}__plus-wrap`} ref={plusWrapRef}>
              <button
                type="button"
                className={`${className}__plus-btn${plusOpen ? ' is-open' : ''}`}
                onClick={() => {
                  const next = !plusOpen;
                  if (next && isTouch) {
                    setStickerOpen(false);
                    textareaRef.current?.blur();
                  }
                  setPlusOpen(next);
                }}
                title="更多工具（引用博客 / 图片 / 用户名片）"
                aria-label="更多工具"
                aria-expanded={plusOpen}
              >
                <Plus strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`${className}__icon-btn${stickerOpen ? ' is-open' : ''}`}
                onPointerDown={() => {
                  if (isTouch) {
                    stickerCaretRef.current = captureCaret(textareaRef.current);
                  }
                }}
                onClick={() => {
                  setPlusOpen(false);
                  const next = !stickerOpen;
                  if (next && isTouch) {
                    if (!stickerCaretRef.current) {
                      stickerCaretRef.current = captureCaret(textareaRef.current);
                    }
                    // 触屏打开表情面板时主动收起软键盘，彻底避免键盘与表情面板上下叠压
                    textareaRef.current?.blur();
                  }
                  setStickerOpen(next);
                }}
                title="表情"
                aria-label="表情"
                aria-expanded={stickerOpen}
                data-sticker-toggle
              >
                <Smile strokeWidth={1.75} aria-hidden="true" />
              </button>
              <div
                className={`${className}__plus-menu${plusOpen ? ' is-open' : ''}`}
                role="menu"
                aria-label="插入内容"
              >
                <button
                  type="button"
                  role="menuitem"
                  className={`${className}__plus-item`}
                  onClick={() => {
                    setPlusOpen(false);
                    onOpenQuote();
                  }}
                >
                  <BookOpenText strokeWidth={1.75} aria-hidden="true" />
                  <span>引用博客</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`${className}__plus-item`}
                  disabled={uploadingImage}
                  onClick={() => {
                    setPlusOpen(false);
                    fileRef.current?.click();
                  }}
                >
                  <ImageIcon strokeWidth={1.75} aria-hidden="true" />
                  <span>{uploadingImage ? '上传中…' : '上传图片'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`${className}__plus-item`}
                  disabled={uploadingImage}
                  onClick={() => {
                    setPlusOpen(false);
                    setPickerOpen(true);
                  }}
                >
                  <Images strokeWidth={1.75} aria-hidden="true" />
                  <span>从图床选择</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={`${className}__plus-item`}
                  onMouseDown={() => {
                    cardCaretRef.current = captureCaret(textareaRef.current);
                  }}
                  onClick={() => {
                    if (!cardCaretRef.current) cardCaretRef.current = captureCaret(textareaRef.current);
                    setPlusOpen(false);
                    setCardOpen(true);
                  }}
                >
                  <IdCard strokeWidth={1.75} aria-hidden="true" />
                  <span>插入用户名片</span>
                </button>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_ACCEPT}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) onPickImage(f);
                }}
              />
            </div>
            {mentionTextarea}
            <div className={`${className}__right`}>
              {hintExtra && (
                <span
                  className={`${className}__hint numeric${hintTone !== 'normal' ? ` is-${hintTone}` : ''}`}
                  id={limitHintId}
                  role="status"
                >
                  {hintExtra}
                </span>
              )}
              {sendButton}
            </div>
          </div>
        </div>
      ) : isCommentVariant ? (
        <div className={`${className}__panel`}>
          {(replyBadge || dismiss) && (
            <div className={`${className}__top`}>
              {replyBadge ? <span className={`${className}__reply-tag`}>{replyBadge}</span> : <span />}
              {dismiss && (
                <button
                  type="button"
                  className={`${className}__dismiss`}
                  onClick={dismiss.onClick}
                  aria-label={dismiss.label}
                  title={dismiss.label}
                >
                  <X strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {blogQuote && (
            <div className={`${className}__blog`}>
              <span className={`${className}__blog-icon`} aria-hidden="true">
                <BookOpenText strokeWidth={1.75} />
              </span>
              <span className={`${className}__blog-main`}>
                <span className={`${className}__blog-title`}>{blogQuote.title}</span>
                {blogQuote.author ? (
                  <span className={`${className}__blog-author`}>@{blogQuote.author}</span>
                ) : null}
              </span>
              <button
                type="button"
                className={`${className}__blog-remove`}
                onClick={onClearBlogQuote}
                aria-label="移除引用"
                title="移除引用"
              >
                <X strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          )}
          {pendingImage && (
            <div className={`${className}__image`}>
              <img src={pendingImage.url} alt="待发送图片" />
              <button
                type="button"
                className={`${className}__image-remove`}
                onClick={onClearImage}
                aria-label="移除图片"
                title="移除图片"
              >
                <X strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          )}
          {mentionTextarea}
          <div className={`${className}__foot`}>
            <div className={`${className}__toolbar`}>{toolbarButtons}</div>
            <div className={`${className}__right`}>
              {hintExtra && (
                <span
                  className={`${className}__hint numeric${hintTone !== 'normal' ? ` is-${hintTone}` : ''}`}
                  id={limitHintId}
                  role="status"
                >
                  {hintExtra}
                </span>
              )}
              {anonToggle ? (
                <div className={`${className}__submit-pill`}>
                  <label
                    className={`${className}__anon${anonToggle.checked ? ' is-checked' : ''}`}
                    title="勾选后以化名发表；同一篇文章里你的化名固定不变"
                  >
                    <input
                      type="checkbox"
                      checked={anonToggle.checked}
                      onChange={(e) => anonToggle.onChange(e.target.checked)}
                    />
                    <span>匿名</span>
                  </label>
                  {sendButton}
                </div>
              ) : (
                sendButton
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className={`${className}__panel`}>
          <div className={`${className}__toolbar`}>
            {toolbarButtons}
            {dismiss && (
              <button
                type="button"
                className={`${className}__dismiss`}
                onClick={dismiss.onClick}
                aria-label={dismiss.label}
                title={dismiss.label}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </div>
          {mentionTextarea}
          <div className={`${className}__foot`}>
            {hintExtra && <span className={`${className}__hint`} id={limitHintId} role="status">{hintExtra}</span>}
            {anonToggle && (
              <label
                className={`${className}__anon${anonToggle.checked ? ' is-checked' : ''}`}
                title="勾选后以化名发表；同一篇文章里你的化名固定不变"
              >
                <span className={`${className}__anon-box`}>
                  <input
                    type="checkbox"
                    checked={anonToggle.checked}
                    onChange={(e) => anonToggle.onChange(e.target.checked)}
                  />
                  <Check className={`${className}__anon-check`} strokeWidth={3} aria-hidden="true" />
                </span>
                匿名
              </label>
            )}
            {sendButton}
          </div>
        </div>
      )}

      {/* 表情面板：移动端讨论区为贴底 Bottom Sheet（720ms 完整升落 + 下拉关闭），桌面端与评论区走纯 GPU 锚角展开 */}
      {stickerPres.mounted && (
        <>
          {isChatVariant && (
            <div
              className={`sticker-picker-scrim${stickerPres.leaving ? ' is-leaving' : ''}`}
              onClick={() => setStickerOpen(false)}
              aria-hidden="true"
            />
          )}
          <div
            ref={stickerWrapRef}
            className={`sticker-picker-wrap${stickerPres.leaving ? ' is-leaving' : ''}`}
          >
            {isChatVariant && <div className="sticker-picker-sheet-handle" aria-hidden="true" />}
            <StickerPicker
              onClose={() => setStickerOpen(false)}
              onPick={(token, kind) => {
                if (kind === 'emoji' && isTouch && isChatVariant) {
                  // 触屏下连选黄脸表情：按记住的光标位置插入并推进偏移，不强行重新拉起软键盘
                  const base = textareaRef.current?.value ?? text;
                  const range = stickerCaretRef.current;
                  const start = Math.min(Math.max(range ? range.start : base.length, 0), base.length);
                  const end = Math.min(Math.max(range ? range.end : start, start), base.length);
                  const nextText = base.slice(0, start) + token + base.slice(end);
                  const nextCaret = start + token.length;
                  stickerCaretRef.current = { start: nextCaret, end: nextCaret };
                  onTextChange(nextText);
                  return;
                }
                onStickerPick(token, kind);
                // 只有「图片表情 + 调用方说要关」才关。黄脸是**插进输入框**的，
                // 插完通常还要接着挑好几个 —— 关掉面板等于每插一个都要重开一次。
                // （评论端 stickerPickClosesPanel 恒为 false，所以那边永不关。）
                if (kind === 'sticker' && stickerPickClosesPanel) setStickerOpen(false);
              }}
            />
          </div>
        </>
      )}

      {pickerOpen && (
        <ImagePickerModal
          onClose={() => setPickerOpen(false)}
          onPick={(image) => {
            onPickFromLibrary(image);
            setPickerOpen(false);
          }}
        />
      )}

      {cardOpen && (
        <UserPicker
          onClose={() => {
            // 关掉面板就丢掉这次捕获：不丢的话，下一次键盘打开会拿它当「当前选区」，
            // 又把 token 插回上一次的位置（见 onClick 的说明）。
            cardCaretRef.current = null;
            setCardOpen(false);
          }}
          onPick={(user) => {
            // 插入由本组件直接做（讨论与评论对名片的语义完全一样：插进输入框、不发送），
            // 所以不像表情那样把决定权交回调用方。
            // ⚠️ 不追加尾随空格：token 自带 `]` 边界，而多一个空格在气泡里就是多一个空隙。
            onTextChange(
              insertAtRange(textareaRef.current, text, `[@用户/${user.username}]`, cardCaretRef.current)
            );
            cardCaretRef.current = null; // 用完即弃，避免下一次键盘打开复用旧区间
            setCardOpen(false);
          }}
        />
      )}
    </div>
  );
}
