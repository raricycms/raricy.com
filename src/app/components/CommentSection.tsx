'use client';

// ─────────────────────────────────────────────────────────────────────────────
// CommentSection.tsx — 博客评论区（楼中楼 + 软删除 + 附件）
//
// 【输入区与讨论同源】正文支持 Markdown、可传图床图片、可引用博客 —— 全部复用
// src/app/components/RichComposer（与讨论同一份组件，样式前缀换成 comment-composer），
// 上传走同一套 usePendingImage / image-client。
//
// 【正文的渲染】服务端下发 content（Markdown 原文），这里经 renderCommentMarkdown
// 净化后注入。★ 绝不能拿 content 直接 innerHTML ★ —— 它是用户输入，净化管线
// （marked → DOMPurify → 后处理）在 src/lib/rich-text.ts，白名单在
// src/lib/comment-markdown.ts。content_html 是服务端转义的纯文本，站内不再用它渲染
// （保留给 spider API 与无 JS 降级）。
//
// 【回复是「就地」的】点某条评论的「回复」，表单整块移动到那条评论下方（不是弹窗）。
// 这是评论与讨论的语义差异：讨论回复是引用一条消息，评论回复是挂到某个父级下面
// （parent_id 决定楼中楼的位置）。两边的输入区长得一样，语义不混。
// 就地表单只保留输入框本体 —— 不放「回复 某某：…」预览条（目标由占位符交代），
// 右上角一颗叉可以把它收掉，收掉后表单回到顶部。
//
// 【每层一张卡 + 可折叠】每条评论（每一层）都是一张独立卡片，底色按层深交替
// 一级 / 二级卡片色（根 = 一级）。正文与操作行都从头像左边缘起排。带子楼的评论在
// 操作行右端有一颗箭头，点击把子回复整棵折叠 —— 折叠状态在 CommentSection 的
// Set<string> 里，见 collapsedIds。
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpenText, ChevronDown, CornerUpLeft, Heart, MessageCircle, Trash2 } from 'lucide-react';
import RichComposer, { type ComposerBlogQuote } from './RichComposer';
import ButtonSpinner from './ButtonSpinner';
import RaricyLoader from './RaricyLoader';
import QuoteBlogModal from './QuoteBlogModal';
import ImageLightbox from './ImageLightbox';
import CommentMarkdown from './CommentMarkdown';
import { usePendingImage } from './usePendingImage';
import { insertAtCaret } from './textarea-insert';
import Avatar from '@/app/components/Avatar';
import { COMMENT_TEXT_MAX, COMMENT_CAPTION_MAX } from '@/lib/comment-shared';
import { isoWithOffset } from '@/lib/db-time';
import { ymdhms } from '@/lib/format';

declare global {
  interface Window {
    showToast?: (m: string, t?: string) => void;
  }
}

function toast(msg: string, type: string) {
  if (typeof window !== 'undefined' && window.showToast) window.showToast(msg, type);
}

// 与 comment-service 序列化 JSON 形状一致（snake_case）
interface CommentAttachmentImage {
  id: string;
  url: string;
  mime_type: string;
}

interface CommentAttachmentBlog {
  id: string;
  title: string;
  description: string;
  author: string | null;
  updated_at: string | null;
}

interface CommentNode {
  id: string;
  blog_id: string;
  // 手抄服务端 CommentBaseDTO.author 的形状（见 FeedButton 里那段说明）
  author: {
    id: string | null;
    username: string | null;
    is_admin: boolean;
    avatar_url: string | null;
    frame_url?: string | null;
  };
  parent_id: string | null;
  root_id: string | null;
  /** Markdown 原文 —— 必须经 renderCommentMarkdown 净化后才能注入 DOM */
  content: string;
  content_html: string;
  image: CommentAttachmentImage | null;
  image_missing: boolean;
  blog: CommentAttachmentBlog | null;
  blog_missing: boolean;
  status: string | null;
  is_deleted: boolean;
  likes_count: number;
  /** 当前查看者赞没赞过（未登录恒 false）。服务端按 viewer 批量算，见 comment-service。 */
  liked: boolean;
  /**
   * 这条是不是当前查看者自己发的。同样随人而变、由服务端算 ——
   * **不能再拿 `currentUserId === node.author.id` 去比**：匿名评论的 author.id 是 null。
   */
  is_mine: boolean;
  /** 是否匿名评论（author.username 是化名）。 */
  anonymous: boolean;
  created_at: string | null;
  updated_at: string | null;
  children: CommentNode[];
}

/**
 * 在评论树里就地替换某一条（点赞要改的往往是深层节点）。
 * 返回新树、不改原对象 —— React 靠引用变化触发重渲染。
 */
function mapNode(
  nodes: CommentNode[],
  id: string,
  fn: (n: CommentNode) => CommentNode
): CommentNode[] {
  return nodes.map((n) => {
    if (n.id === id) return fn(n);
    if (!n.children.length) return n;
    return { ...n, children: mapNode(n.children, id, fn) };
  });
}

/**
 * 评论总数（含楼中楼）。标题旁那个计数徽标用它 —— 只数根节点会让「评论 3」在
 * 一条根评论带五条回复时显示成 1，读者会以为回复丢了。
 */
function countComments(nodes: CommentNode[]): number {
  return nodes.reduce((total, n) => total + 1 + countComments(n.children), 0);
}

/**
 * 每一条评论都是一张卡，按层深交替一级 / 二级卡片色（根 = 一级，子 = 二级，
 * 孙 = 一级 …）。颜色写成 CSS 变量由 SCSS 消费 —— 层深是运行期才知道的，
 * 为每个深度写一条选择器既不封顶也不好维护（深层楼中楼 e2e 会造 20 层）。
 * 变量名与消费点在 pages/blog/_comments.scss 的 .comment-item。
 */
const COMMENT_CARD_BG = [
  'var(--color-background-card)',
  'var(--color-background-content)',
] as const;

interface Props {
  blogId: string;
  /** 当前登录用户 id；未登录传 null。用于显示删除入口。 */
  currentUserId?: string | null;
  /** 当前用户是否有管理员权限（可删他人评论）。 */
  isAdmin?: boolean;
  /** 是否可发表评论（已登录 且 核心用户）。未传则回退到「已登录」。 */
  canComment?: boolean;
  /**
   * 这篇文章允不允许匿名评论（作者可关，默认允许）。
   * 不传 = 允许。关掉时**整段不渲染那个勾选项** —— 它是作者设的规则，读者改不了，
   * 留一个点了会 403 的灰控件只是噪音（同专注模式那条判据，见 CLAUDE.md）。
   */
  allowAnonymousComments?: boolean;
}

/** 正在回复的目标（就地表单挂到它下面，并作为 parent_id 提交）。 */
interface ReplyTarget {
  id: string;
  username: string;
}

async function api(url: string, init?: RequestInit): Promise<{ code: number; message: string; [k: string]: unknown }> {
  try {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...init,
    });
    return (await res.json().catch(() => ({ code: res.status, message: '请求失败' }))) as {
      code: number;
      message: string;
      [k: string]: unknown;
    };
  } catch {
    // 网络层失败（断网 / 请求被拦）：折成 code 0 而不是抛给调用方 —— 调用方是
    // 以 `await api()` 写直线代码的，「抛」会让 setLoading/setSubmitting 永远复位不了，
    // 界面停在「加载中…」「发表中…」「确认删除」不可用的死状态。
    return { code: 0, message: '网络错误，请稍后重试' };
  }
}

export default function CommentSection({
  blogId,
  currentUserId = null,
  isAdmin = false,
  canComment: canCommentProp,
  allowAnonymousComments = true,
}: Props) {
  const [comments, setComments] = useState<CommentNode[]>([]);
  const [loading, setLoading] = useState(true);
  /** 加载失败的原因；null = 没失败。失败不能落进「还没有评论」的空态。 */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState('');
  /**
   * 「匿名」勾选项。**提交后保持勾着**（不重置）—— 两种忘法的代价不对称：
   * 忘了取消 → 下一条也匿名（只是署名换了，回头还能再发）；忘了重新勾 → 下一条
   * **带着真名发出去**，那是收不回来的（评论删了，别人也看见了）。所以默认偏向匿名。
   */
  const [anonymous, setAnonymous] = useState(false);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [blogQuote, setBlogQuote] = useState<ComposerBlogQuote | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { pendingImage, uploadingImage, pickImage, pickFromLibrary, clearImage } =
    usePendingImage(toast);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  /** 正在请求中的评论 id —— 防连点（乐观更新已经把界面改过了，再点一次会来回翻）。 */
  const likeBusyRef = useRef<Set<string>>(new Set());
  /**
   * 已折叠子回复的评论 id。状态放在这里而不是每条 CommentItem 自己身上：
   * 递归组件各自持有时，父级重渲染（点赞 / 删除 / 发新评论触发 load）会把
   * 子级折叠状态重置成展开 —— 看起来像是「点了没反应」。Set 里只放 id，
   * 新拉回来的评论天然是展开的。
   */
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const toggleCollapsed = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // 删除确认模态框状态（两步删除：确认之后可能还要填原因）
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteRequiresReason, setDeleteRequiresReason] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api(`/api/blogs/${blogId}/comments`);
      if (data.code === 200 && Array.isArray(data.comments)) {
        setComments(data.comments as CommentNode[]);
      } else {
        setLoadError(data.message || '加载评论失败');
      }
    } finally {
      setLoading(false);
    }
  }, [blogId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 就地回复：表单移动到被回复评论下方后聚焦
  useEffect(() => {
    if (replyTo) textareaRef.current?.focus();
  }, [replyTo]);

  const submit = useCallback(async () => {
    const content = text.trim();
    if (submitting) return;
    // 图片还在上传：此时提交会发出「没有附件」的评论，图成了幽灵附件（上传完成后才进
    // pendingImage，但那一条评论已经以无图正文发出去了）。
    if (uploadingImage) {
      toast('图片上传中，请稍候再发表', 'info');
      return;
    }
    const hasAttach = !!pendingImage || !!blogQuote;
    if (!content && !hasAttach) {
      toast('评论内容不能为空', 'info');
      return;
    }
    // 带附件时按图注档限长（与服务端 COMMENT_CAPTION_MAX 同口径；服务端才是权威）
    const limit = hasAttach ? COMMENT_CAPTION_MAX : COMMENT_TEXT_MAX;
    if (content.length > limit) {
      toast(hasAttach ? `图片或引用评论不能超过${limit}字` : `评论内容不能超过${limit}字`, 'info');
      return;
    }
    setSubmitting(true);
    const data = await api(`/api/blogs/${blogId}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        parent_id: replyTo?.id ?? null,
        ...(pendingImage ? { image_id: pendingImage.id } : {}),
        ...(blogQuote ? { quote_blog_id: blogQuote.id } : {}),
        // 作者关掉开关时连这个键都不发（省得服务端为一件读者本来就做不到的事回 403）
        ...(allowAnonymousComments ? { anonymous } : {}),
      }),
    });
    if (data.code === 200) {
      toast('评论发表成功', 'success');
      setText('');
      setReplyTo(null); // 表单移回顶部
      setBlogQuote(null);
      clearImage();
      if (textareaRef.current) textareaRef.current.style.height = '';
      await load();
    } else {
      toast(data.message || '发表失败', 'error');
    }
    setSubmitting(false);
  }, [
    text,
    replyTo,
    submitting,
    blogId,
    load,
    pendingImage,
    blogQuote,
    clearImage,
    anonymous,
    allowAnonymousComments,
    uploadingImage,
  ]);

  /**
   * 点赞 / 取消点赞。
   *
   * 【乐观更新】点赞是高频轻互动，等一个来回再变心形会有明显的迟滞感。所以先改本地、
   * 再发请求，失败回滚到点击前的值。
   *
   * 【成功时以服务端返回为准】并发下计数可能已被别人改过，本地 +1 只是估算。
   * 【防连点】请求在途时忽略同一条的再次点击 —— 否则乐观更新会来回翻，最终值取决于
   * 响应到达顺序。
   */
  const toggleLike = useCallback(async (node: CommentNode) => {
    if (likeBusyRef.current.has(node.id)) return;
    const wasLiked = node.liked;
    const wasCount = node.likes_count;

    setComments((prev) =>
      mapNode(prev, node.id, (n) => ({
        ...n,
        liked: !wasLiked,
        likes_count: Math.max(0, wasCount + (wasLiked ? -1 : 1)),
      }))
    );

    const rollback = () =>
      setComments((prev) =>
        mapNode(prev, node.id, (n) => ({ ...n, liked: wasLiked, likes_count: wasCount }))
      );

    likeBusyRef.current.add(node.id);
    try {
      const data = await api(`/api/comments/${node.id}/like`, { method: 'POST' });
      if (data.code === 200) {
        // 以服务端为准：并发下计数可能已被别人改过
        setComments((prev) =>
          mapNode(prev, node.id, (n) => ({
            ...n,
            liked: !!data.liked,
            likes_count: typeof data.likes_count === 'number' ? data.likes_count : n.likes_count,
          }))
        );
      } else {
        rollback();
        toast(data.message || '操作失败', 'error');
      }
    } catch {
      // 网络层失败（fetch 直接 reject）—— 不回滚的话界面会停在一个「看起来赞了」
      // 但服务端并不知道的状态。
      rollback();
      toast('网络错误，请重试', 'error');
    } finally {
      likeBusyRef.current.delete(node.id);
    }
  }, []);

  // 打开删除确认模态框（管理员删他人评论时要求填写原因）
  const openDeleteModal = useCallback((id: string, requiresReason: boolean) => {
    setDeleteTarget(id);
    setDeleteRequiresReason(requiresReason);
    setDeleteReason('');
  }, []);

  const performDelete = useCallback(async () => {
    if (!deleteTarget || deleteBusy) return;
    let body: string | undefined;
    if (deleteRequiresReason) {
      const reason = deleteReason.trim();
      if (!reason) {
        toast('请填写删除原因', 'warning');
        return;
      }
      body = JSON.stringify({ reason });
    }
    setDeleteBusy(true);
    const data = await api(`/api/comments/${deleteTarget}`, { method: 'DELETE', body });
    if (data.code === 200) {
      toast('评论已删除', 'success');
      setDeleteTarget(null);
      await load();
    } else {
      toast(data.message || '删除失败', 'error');
    }
    setDeleteBusy(false);
  }, [deleteTarget, deleteRequiresReason, deleteReason, deleteBusy, load]);

  const canComment = canCommentProp ?? !!currentUserId;
  const totalComments = countComments(comments);

  const form = canComment ? (
    /* 顶层是「发表评论」卡；就地回复时同一份表单挂到那条评论下面（.is-inline 换一层
       更紧凑的表面）—— 组件是同一个，状态也还是同一份，只是落点不同。 */
    <div className={`comment-form${replyTo ? ' is-inline' : ''}`} id="comment-form">
      <RichComposer
        className="comment-composer"
        mentionScope={{ kind: 'comment', id: blogId }}
        text={text}
        sending={submitting}
        sendLabel="发表评论"
        sendingLabel="发表中…"
        // 就地回复时占位符报出目标：回复条已随「只保留输入框」一起去掉，这里是唯一的
        // 上下文提示（表单本来就挂在那条评论下方，不必再重复一遍正文预览）。
        // 顶部新写评论时没有目标，退回中性提示。
        placeholderLead={replyTo ? `回复 ${replyTo.username}` : '说点什么…'}
        // 按键提示用「发送」（「Enter 发送」是固定说法）；按钮仍叫「发表评论」。
        // submitVerb 只进占位符与提示文案，不影响按钮 —— 见 RichComposer 的 props。
        submitVerb="发送"
        pendingImage={pendingImage}
        uploadingImage={uploadingImage}
        /* 评论区**不用**「回复条」：就地回复的表单是浮出来的，只留输入框本身 ——
           目标已经由占位符交代，整条预览会凭空多出一行高度。 */
        replyChip={null}
        blogQuote={blogQuote}
        textareaRef={textareaRef}
        onTextChange={setText}
        onSend={() => void submit()}
        // 评论：插到光标处，**不直接发** —— 这是一篇正在写的评论，不能被一个表情吞掉。
        // 面板也不关：挑表情通常是连着挑好几个。
        // 图片表情与黄脸在这里走**同一条**路（都进正文），与讨论区的分流不同 ——
        // 所以这个回调不需要第二个参数。
        onStickerPick={(token) => setText(insertAtCaret(textareaRef.current, text, token))}
        stickerPickClosesPanel={false}
        onPickImage={(f) => void pickImage(f)}
        onPickFromLibrary={pickFromLibrary}
        onOpenQuote={() => setQuoteOpen(true)}
        // 顶部主输入区常驻、不可关（不传 dismiss）；就地回复那块是浮出来的，右上角一颗叉
        // 把它收掉。这里也不传 onClearReply —— 讨论区的回复条才需要它。
        dismiss={replyTo ? { label: '取消回复', onClick: () => setReplyTo(null) } : null}
        onClearBlogQuote={() => setBlogQuote(null)}
        onClearImage={clearImage}
        anonToggle={
          allowAnonymousComments
            ? { checked: anonymous, onChange: setAnonymous }
            : null
        }
        hintExtra={
          text.length > (pendingImage || blogQuote ? COMMENT_CAPTION_MAX : COMMENT_TEXT_MAX)
            ? `已超出${pendingImage || blogQuote ? COMMENT_CAPTION_MAX : COMMENT_TEXT_MAX}字上限`
            : text.length >= (pendingImage || blogQuote ? COMMENT_CAPTION_MAX : COMMENT_TEXT_MAX) * 0.9
              ? `${text.length} / ${pendingImage || blogQuote ? COMMENT_CAPTION_MAX : COMMENT_TEXT_MAX} 字` : undefined
        }
      />
    </div>
  ) : null;

  return (
    /* ⚠️ 这里**曾经**写的是 `className="blog-detail"` —— 与 `src/app/blog/[id]/page.tsx`
       正文外层那个 `<article>` 同名。同名即同规则：评论区于是白拿了一份页面级容器样式
       （max-width 940 / margin 50px auto / padding 0 16px / overflow-x auto），后果是
       左右比正文卡各宽 4px（手机端窄 16px），并自带一个滚动容器 —— 楼中楼缩进一旦溢出，
       横条就画在它身上（见 `tests/e2e/comment-layout.spec.ts`）。
       现在改用**与正文同一层壳**：`.blog-content-container-container` 就是「文章正文列」，
       阅读页的 reactive 正文用的也是它。两处同宽
       同边距，且檐沟只有一份定义（桌面 20px / 窄屏 0，见 `_blog.scss` 的 768px 档），
       不会 drift —— 别再在这里写死一个 padding。 */
    <div className="blog-content-container-container">
      <section className="comment-section" id="comment-section" aria-labelledby="comment-section-title">
        {/* 标题行：图标 + 「评论」 + 总数。计数含楼中楼 —— 只数根节点会让
            「评论 3」在一条根评论带五条回复时显示成 1。 */}
        <header className="comment-section__head">
          <h2 className="comment-section__title" id="comment-section-title">
            <span className="comment-section__icon" aria-hidden="true">
              <MessageCircle />
            </span>
            评论
            <span className="comment-section__count numeric">
              {loading || loadError ? '—' : totalComments}
            </span>
          </h2>
        </header>

        {canComment ? (
          // 顶部只在未回复任何评论时渲染表单；回复时表单移动到评论下方
          !replyTo && form
        ) : (
          <div className="alert alert-info">只有"核心用户"可以发表评论。</div>
        )}

        {loading ? (
          <ul className="comment-list" id="comment-list">
            <li className="comment-status comment-status--loading">
              <RaricyLoader size={36} variant="compact" delayMs={0} label="加载评论中…" />
            </li>
          </ul>
        ) : loadError ? (
          // 失败与「还没有评论」必须可区分：把断网/权限/500 说成空态，读者会以为
          // 评论区真的没人说话，也就不会重试。
          <ul className="comment-list" id="comment-list">
            <li className="comment-status">
              <p>
                评论加载失败：{loadError}{' '}
                <button type="button" className="read-btn" onClick={() => void load()}>
                  重试
                </button>
              </p>
            </li>
          </ul>
        ) : comments.length === 0 ? (
          <ul className="comment-list" id="comment-list">
            <li className="comment-status comment-status--empty">
              <span className="comment-status__icon" aria-hidden="true">
                <MessageCircle />
              </span>
              <p>{canComment ? '还没有评论，来写第一条吧。' : '还没有评论。'}</p>
            </li>
          </ul>
        ) : (
          <ul className="comment-list stagger-enter" id="comment-list">
            {comments.map((c) => (
              <CommentItem
                key={c.id}
                node={c}
                depth={0}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                onReply={(n) =>
                  setReplyTo({ id: n.id, username: n.author.username ?? '匿名用户' })
                }
                onDelete={openDeleteModal}
                onToggleLike={toggleLike}
                onImageClick={setLightbox}
                canComment={canComment}
                replyTo={replyTo}
                replyForm={form}
                collapsedIds={collapsedIds}
                onToggleCollapse={toggleCollapsed}
              />
            ))}
          </ul>
        )}
      </section>

      {quoteOpen && (
        <QuoteBlogModal
          onClose={() => setQuoteOpen(false)}
          onPick={(b) => {
            // 单附件：再选即替换
            setBlogQuote(b);
            setQuoteOpen(false);
          }}
        />
      )}

      {lightbox && <ImageLightbox src={lightbox} alt="评论图片" onClose={() => setLightbox(null)} />}

      {/* 删除确认模态框
          ⚠️ 展开类是 `is-open` 而**不是** Bootstrap 的 `show`：站内 modal 是
          src/styles-scss/components/_modal.scss 那套（.modal 常驻、靠 visibility 收放，
          `.is-open` 才把卡片与遮罩带到终态），`.fade`/`.show` 只控透明度、不控显隐。
          写成 `show` 的话弹窗一直是隐藏态，删除按钮点了没反应 —— 评论删不掉。
          同页 BlogManageDialogs 的删除框即此写法，保持同构。关闭入口只有标题栏那颗 ×。 */}
      <div
        className={`modal${deleteTarget ? ' is-open' : ''}`}
        id="commentDeleteModal"
        role="dialog"
        aria-hidden={!deleteTarget}
        onClick={(e) => e.target === e.currentTarget && setDeleteTarget(null)}
      >
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title">确认删除评论</h5>
              <button type="button" className="btn-close" aria-label="关闭" onClick={() => setDeleteTarget(null)} />
            </div>
            <div className="modal-body">
              <div className="text-muted">确定要删除该评论吗？</div>
              {deleteRequiresReason && (
                <div className="mt-3">
                  <label htmlFor="comment-delete-reason" className="form-label">
                    删除原因（管理员必填，将通知用户）：
                  </label>
                  <textarea
                    id="comment-delete-reason"
                    className="form-control"
                    rows={3}
                    maxLength={500}
                    placeholder="请填写删除原因…"
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                id="comment-confirm-delete-btn"
                className="button button-warning"
                onClick={performDelete}
                disabled={deleteBusy}
                aria-busy={deleteBusy || undefined}
              >
                {deleteBusy ? <ButtonSpinner /> : null}
                <span>{deleteBusy ? '删除中…' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function CommentItem({
  node,
  depth,
  currentUserId,
  isAdmin,
  onReply,
  onDelete,
  onToggleLike,
  onImageClick,
  canComment,
  replyTo,
  replyForm,
  collapsedIds,
  onToggleCollapse,
}: {
  node: CommentNode;
  /** 层深：根评论 0，回复 1，孙回复 2 …（卡片底色按 depth % 2 交替）。 */
  depth: number;
  currentUserId: string | null;
  isAdmin: boolean;
  onReply: (node: CommentNode) => void;
  onDelete: (id: string, requiresReason: boolean) => void;
  onToggleLike: (node: CommentNode) => void;
  onImageClick: (url: string) => void;
  canComment: boolean;
  replyTo: ReplyTarget | null;
  replyForm: React.ReactNode;
  collapsedIds: Set<string>;
  onToggleCollapse: (id: string) => void;
}) {
  const authorName = node.author.username ?? '匿名用户';
  const hasChildren = node.children.length > 0;
  const childrenId = `comment-children-${node.id}`;
  const collapsed = collapsedIds.has(node.id);
  // 接口时间仍是库内的 UTC+8 墙上时间，展示时不再按浏览器时区平移。
  const createdAt = node.created_at ? new Date(node.created_at) : null;
  const published = createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt : null;
  // ⚠️ 归属一律用服务端算好的 `is_mine`，**不要**再拿 currentUserId 去比 author.id ——
  // 匿名评论的 author.id 恒为 null（真 id 不下发），那样比会让作者删不掉自己的评论，
  // 而且是静默的：按钮不出现，没有报错。
  const canDelete = isAdmin || node.is_mine;
  // 管理员删他人评论需填写原因
  const requiresReason = isAdmin && !node.is_mine;
  // 匿名评论者（作者已注销）→ 没有 id 也没有 avatar_url，<Avatar> 自己返回 null，
  // 保持「不渲染头像」的现状（这里不再各判一次）
  const authorAvatar = (
    <Avatar
      src={node.author.avatar_url}
      userId={node.author.id}
      frameUrl={node.author.frame_url}
      alt={authorName}
      imgClassName="comment-author-avatar"
    />
  );

  return (
    <li
      className="comment-item"
      /* 每层一张卡：底色按层深交替（根 = 一级卡，子 = 二级卡，孙 = 一级卡…）。
         SCSS 只读这个变量，不为任意深度写 N 条选择器。 */
      style={{ '--comment-card-bg': COMMENT_CARD_BG[depth % 2] } as React.CSSProperties}
    >
      <div className="comment-meta">
        {node.author.id ? (
          // 有账号的评论者：点击头像/名称跳转个人主页
          <Link href={`/u/${node.author.id}`} className="comment-author-link" title={authorName}>
            {authorAvatar}
            <span className="comment-author-name">{authorName}</span>
          </Link>
        ) : (
          // 匿名评论（有化名、无 id）与作者已注销（两者都空）都落这条支路 ——
          // 匿名那条会带出 avatar_url，所以头像照常显示，只是不可点。
          <>
            {authorAvatar}
            <span className="comment-author-name">{authorName}</span>
          </>
        )}
        {node.anonymous && (
          <span className="comment-author-anon" title="以化名发表的匿名评论">
            匿名
          </span>
        )}
        {published && (
          <time
            className="comment-time"
            dateTime={isoWithOffset(published) ?? undefined}
            title="发表时间（北京时间）"
          >
            {ymdhms(published)}
          </time>
        )}
      </div>

      {/* 正文与操作行都**不再让出头像列**：从头像左边缘（= 卡片内容区左边缘）起排，
          读者一眼能看到正文与头像同一条竖线。窄屏同样如此，不用另设断点。 */}
      <div className="comment-item__body">
        {/* 正文：CommentMarkdown 内部走 renderCommentMarkdown 净化（见文件头） */}
        {node.content ? (
          <div className="comment-content">
            <CommentMarkdown content={node.content} />
          </div>
        ) : null}

        {/* 附件：图片可点开放大；引用博客整卡可点。均为读时解析，软删的评论服务端不下发 */}
        {node.image && (
          <img
            className="comment-image"
            src={node.image.url}
            alt="评论图片"
            loading="lazy"
            onClick={() => onImageClick(node.image!.url)}
          />
        )}
        {node.image_missing && <div className="comment-image-missing">[图片已删除]</div>}
        {node.blog && (
          <a className="comment-blog" href={`/blog/${node.blog.id}`}>
            <span className="comment-blog__icon" aria-hidden="true">
              <BookOpenText />
            </span>
            <span className="comment-blog__main">
              <span className="comment-blog__title">{node.blog.title}</span>
              {node.blog.author ? <span className="comment-blog__author">@{node.blog.author}</span> : null}
            </span>
          </a>
        )}
        {node.blog_missing && <div className="comment-blog-missing">[博客已删除]</div>}

        {/* 操作行：左边是点赞 / 回复 / 删除，**右端**是折叠箭头。箭头属于「这一条的
            操作」，所以放在这里而不是身份行 —— 身份行只放「谁、什么时候」。 */}
        <div className="comment-actions">
          <div className="comment-actions__main">
            {/* 点赞：已删除的占位节点不给按钮（服务端对它一律 notFound）。
                未登录只读展示计数 —— 点不了的东西不该长成能点的样子。 */}
            {!node.is_deleted && currentUserId ? (
              <button
                type="button"
                className={`comment-like${node.liked ? ' is-liked' : ''}`}
                onClick={() => onToggleLike(node)}
                aria-pressed={node.liked}
                aria-label={node.liked ? '取消点赞' : '点赞'}
              >
                <Heart aria-hidden="true" />
                {node.likes_count > 0 && <span className="numeric">{node.likes_count}</span>}
              </button>
            ) : !node.is_deleted && node.likes_count > 0 ? (
              <span className="comment-like comment-like--static">
                <Heart aria-hidden="true" />
                <span className="numeric">{node.likes_count}</span>
              </span>
            ) : null}
            {canComment && (
              <button type="button" className="comment-action" onClick={() => onReply(node)}>
                <CornerUpLeft aria-hidden="true" />
                回复
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className="comment-action comment-action--danger"
                onClick={() => onDelete(node.id, requiresReason)}
              >
                <Trash2 aria-hidden="true" />
                删除
              </button>
            )}
          </div>
          {/* 折叠子回复：只有带子楼的评论才有这颗箭头。只折 `ul.children`（整棵子树一起
              隐藏），不动本条正文 / 操作行 / 就地回复表单。aria-expanded 跟着状态走，
              aria-controls 指向子列表 —— 读屏能知道「这里还能展开」。 */}
          {hasChildren && (
            <button
              type="button"
              className="comment-collapse"
              aria-expanded={!collapsed}
              aria-controls={childrenId}
              aria-label={collapsed ? '展开回复' : '收起回复'}
              title={collapsed ? '展开回复' : '收起回复'}
              onClick={() => onToggleCollapse(node.id)}
            >
              <ChevronDown aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 就地回复：表单移动到本条评论下方 */}
      {replyTo?.id === node.id && replyForm}

      {hasChildren && (
        /* hidden 是折叠态的唯一开关：它让整棵子树退出排版（读屏与 Tab 也一起跳过），
           不需要另加一行「display:none」的样式；展开时属性消失，列表照旧。 */
        <ul className="children comment-list" id={childrenId} hidden={collapsed}>
          {node.children.map((child) => (
            <CommentItem
              key={child.id}
              node={child}
              depth={depth + 1}
              currentUserId={currentUserId}
              isAdmin={isAdmin}
              onReply={onReply}
              onDelete={onDelete}
              onToggleLike={onToggleLike}
              onImageClick={onImageClick}
              canComment={canComment}
              replyTo={replyTo}
              replyForm={replyForm}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
