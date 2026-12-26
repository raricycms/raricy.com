'use client';

// ─────────────────────────────────────────────────────────────────────────────
// CommentSection.tsx — 博客评论区（分支成舱 + 全显单行引文溯源 + 作者多条置顶）
//
// 架构要点：
//   · 零竖线、零多层斑马套娃：每条根评论是一张 L1 主楼卡（30px），主楼下的每个
//     一级回复及其后续追问各住进一块独立 L2 分支舱（30px，左缘对齐主楼文本左基线）；
//     舱内追问统一缩进一档封顶（对齐层主文本左基线），并一律展示单行引文胶囊，
//     悬停柔和点亮原评论、点击平滑滚闪定位。
//   · 胶囊操作条：点赞 / 回复 / 置顶（仅文章作者）/ 删除统一收入与文章底栏同源的
//     同心胶囊底座（0px 严守正文左基线）。
//   · 正文 Markdown 经 CommentMarkdown → renderCommentMarkdown 净化后渲染，绝不直写
//     未净化 HTML；输入区复用 RichComposer（variant="comment"），讨论区零改动。
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BookOpenText, ChevronDown, ChevronRight, Heart, MessageCircle, Pin, Trash2 } from 'lucide-react';
import RichComposer, { type ComposerBlogQuote } from './RichComposer';
import ButtonSpinner from './ButtonSpinner';
import EmptyState from './EmptyState';
import Modal from './Modal';
import RaricyLoader from './RaricyLoader';
import QuoteBlogModal from './QuoteBlogModal';
import ImageLightbox from './ImageLightbox';
import CommentMarkdown from './CommentMarkdown';
import { usePendingImage } from './usePendingImage';
import { insertAtCaret } from './textarea-insert';
import { focusInvalidField, showToast } from './toast';
import Avatar from '@/app/components/Avatar';
import { COMMENT_TEXT_MAX, COMMENT_CAPTION_MAX } from '@/lib/comment-shared';
import { isoWithOffset, nowForDb } from '@/lib/db-time';
import { ymdhms } from '@/lib/format';

function toast(msg: string, type: string) {
  if (typeof window !== 'undefined') showToast(msg, type);
}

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
  author: {
    id: string | null;
    username: string | null;
    is_admin: boolean;
    avatar_url: string | null;
    frame_url?: string | null;
  };
  parent_id: string | null;
  root_id: string | null;
  content: string;
  content_html: string;
  image: CommentAttachmentImage | null;
  image_missing: boolean;
  blog: CommentAttachmentBlog | null;
  blog_missing: boolean;
  status: string | null;
  is_deleted: boolean;
  likes_count: number;
  liked: boolean;
  is_mine: boolean;
  anonymous: boolean;
  pinned?: boolean;
  created_at: string | null;
  updated_at: string | null;
  children: CommentNode[];
}

interface ReplyTarget {
  id: string;
  username: string;
}

interface QuoteRef {
  id: string;
  deleted: boolean;
  author: string;
  snippet: string;
}

interface BranchFollowup {
  node: CommentNode;
  quoteRef: QuoteRef;
}

type SortMode = 'time' | 'hot';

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

function countComments(nodes: CommentNode[]): number {
  return nodes.reduce((total, n) => total + 1 + countComments(n.children), 0);
}

/** 提取适合单行引文胶囊的干净摘要（去除常见 Markdown 标记，压缩换行）。 */
function summarizeComment(node: CommentNode): string {
  if (node.is_deleted) return '原评论已删除';
  const raw = (node.content || '')
    .replace(/```[\s\S]*?```/g, '[代码块]')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[@用户\/([^\]]+)\]/g, '@$1')
    .replace(/\[@[^\]]+\]/g, '[表情]')
    .replace(/[*_~>#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (raw) return raw;
  if (node.image) return '[图片]';
  if (node.blog) return `[引用博客] ${node.blog.title}`;
  return '查看原评论';
}

/** 将一级分支下的所有子孙追问按对话顺序展平，保留精确的直接父节点用于引文溯源。 */
function collectBranchFollowups(branch: CommentNode, out: BranchFollowup[] = []): BranchFollowup[] {
  for (const child of branch.children) {
    out.push({
      node: child,
      quoteRef: {
        id: branch.id,
        deleted: branch.is_deleted,
        author: branch.author.username ?? '匿名用户',
        snippet: summarizeComment(branch),
      },
    });
    if (child.children.length) {
      collectBranchFollowups(child, out);
    }
  }
  return out;
}

/**
 * 与全站博客时间戳口径一致的社交化智能相对时间（基于库内 UTC+8 墙上时间与 nowForDb()）。
 * 仅使用 UTC getter 与 ISO 切片，避免触发跨时区偏差。
 */
function formatSmartCommentTime(date: Date, now: Date): string {
  const diffMs = now.getTime() - date.getTime();
  if (diffMs >= -60_000 && diffMs < 60_000) return '刚刚';
  if (diffMs >= 60_000 && diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}分钟前`;

  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dateUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const dayDiff = Math.round((todayUtc - dateUtc) / 86_400_000);

  if (diffMs >= 3_600_000 && dayDiff === 0) return `${Math.floor(diffMs / 3_600_000)}小时前`;
  if (dayDiff === 1) return `昨天 ${date.toISOString().slice(11, 16)}`;
  if (dayDiff >= 2 && dayDiff <= 6) return `${dayDiff}天前`;

  const year = date.getUTCFullYear();
  return `${year === now.getUTCFullYear() ? '' : `${year}年`}${date.getUTCMonth() + 1}月${date.getUTCDate()}日`;
}

function parseWallTime(iso: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function nodeTimestampMs(node: CommentNode): number {
  const d = parseWallTime(node.created_at);
  return d ? d.getTime() : 0;
}

interface Props {
  blogId: string;
  /** 文章作者 ID，用于渲染「作者」微标与作者专属置顶入口。 */
  blogAuthorId?: string | null;
  currentUserId?: string | null;
  isAdmin?: boolean;
  canComment?: boolean;
  allowAnonymousComments?: boolean;
}

async function api(
  url: string,
  init?: RequestInit
): Promise<{ code: number; message: string; [k: string]: unknown }> {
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
    return { code: 0, message: '网络错误，请稍后重试' };
  }
}

export default function CommentSection({
  blogId,
  blogAuthorId = null,
  currentUserId = null,
  isAdmin = false,
  canComment: canCommentProp,
  allowAnonymousComments = true,
}: Props) {
  const [comments, setComments] = useState<CommentNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('time');
  const [text, setText] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [blogQuote, setBlogQuote] = useState<ComposerBlogQuote | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { pendingImage, uploadingImage, pickImage, pickFromLibrary, clearImage } =
    usePendingImage(toast);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const deleteReasonRef = useRef<HTMLTextAreaElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const likeBusyRef = useRef<Set<string>>(new Set());
  const pinBusyRef = useRef<Set<string>>(new Set());
  const flashTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [tracedId, setTracedId] = useState<string | null>(null);
  const [flashedId, setFlashedId] = useState<string | null>(null);
  /** 排序或置顶触发过重排后抑制首屏 stagger-enter，交由 FLIP 滑移平滑交换位置。 */
  const [hasReordered, setHasReordered] = useState(false);
  const rootPositionsRef = useRef<Map<string, number>>(new Map());
  const pendingFlipRef = useRef(false);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteRequiresReason, setDeleteRequiresReason] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const toggleCollapsed = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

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

  useEffect(() => {
    if (replyTo) textareaRef.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    const timers = flashTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const handleLocateComment = useCallback((targetId: string) => {
    const el = sectionRef.current?.querySelector<HTMLElement>(`[data-comment-entry="${targetId}"]`);
    if (el) {
      const reduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    }
    setFlashedId(targetId);
    const prev = flashTimersRef.current.get(targetId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      setFlashedId((cur) => (cur === targetId ? null : cur));
      flashTimersRef.current.delete(targetId);
    }, 900);
    flashTimersRef.current.set(targetId, timer);
  }, []);

  const submit = useCallback(async () => {
    const content = text.trim();
    if (submitting) return;
    if (uploadingImage) {
      toast('图片上传中，请稍候再发表', 'info');
      return;
    }
    // 置顶/排序重排 FLIP：让换位的主楼卡片从旧坐标丝滑滑向新坐标（减动效下自动跳过）
  useLayoutEffect(() => {
    if (!pendingFlipRef.current) return;
    pendingFlipRef.current = false;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      rootPositionsRef.current.clear();
      return;
    }

    const prevMap = rootPositionsRef.current;
    const moved: HTMLElement[] = [];
    const cards = sectionRef.current?.querySelectorAll<HTMLElement>('[data-root-card]');
    cards?.forEach((el) => {
      const id = el.dataset.rootCard;
      if (!id) return;
      const oldTop = prevMap.get(id);
      if (oldTop === undefined) return;
      const dy = oldTop - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) return;
      el.style.transition = 'none';
      el.style.transform = `translate3d(0, ${dy}px, 0)`;
      moved.push(el);
    });
    prevMap.clear();
    if (!moved.length) return;

    // 强制回流锁定起点，再在同一帧开启平滑滑移
    void moved[0].offsetHeight;
    const raf = requestAnimationFrame(() => {
      for (const el of moved) {
        el.style.transition = 'transform 640ms cubic-bezier(0.22, 0.72, 0.28, 1)';
        el.style.transform = '';
      }
    });
    const timer = window.setTimeout(() => {
      for (const el of moved) {
        el.style.transition = '';
      }
    }, 680);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [sortedRoots]);

  const hasAttach = !!pendingImage || !!blogQuote;
    if (!content && !hasAttach) {
      toast('评论内容不能为空', 'info');
      return;
    }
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
        ...(allowAnonymousComments ? { anonymous } : {}),
      }),
    });
    if (data.code === 200) {
      toast('评论发表成功', 'success');
      const targetId = replyTo?.id;
      setText('');
      setReplyTo(null);
      setBlogQuote(null);
      clearImage();
      if (textareaRef.current) textareaRef.current.style.height = '';
      if (targetId) {
        setCollapsedIds((prev) => {
          if (!prev.has(targetId)) return prev;
          const next = new Set(prev);
          next.delete(targetId);
          return next;
        });
      }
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
      rollback();
      toast('网络错误，请重试', 'error');
    } finally {
      likeBusyRef.current.delete(node.id);
    }
  }, []);

  const captureRootPositions = useCallback(() => {
    const map = new Map<string, number>();
    const list = sectionRef.current?.querySelectorAll<HTMLElement>('[data-root-card]');
    list?.forEach((el) => {
      const id = el.dataset.rootCard;
      if (id) map.set(id, el.getBoundingClientRect().top);
    });
    rootPositionsRef.current = map;
    pendingFlipRef.current = map.size > 0;
  }, []);

  const handleSortChange = useCallback(
    (next: SortMode) => {
      if (next === sortMode) return;
      captureRootPositions();
      setHasReordered(true);
      setSortMode(next);
    },
    [sortMode, captureRootPositions]
  );

  const togglePin = useCallback(
    async (node: CommentNode) => {
      if (pinBusyRef.current.has(node.id)) return;
      const wasPinned = !!node.pinned;

      captureRootPositions();
      setHasReordered(true);
      setComments((prev) => mapNode(prev, node.id, (n) => ({ ...n, pinned: !wasPinned })));
      const rollback = () => {
        captureRootPositions();
        setComments((prev) => mapNode(prev, node.id, (n) => ({ ...n, pinned: wasPinned })));
      };

      pinBusyRef.current.add(node.id);
      try {
        const data = await api(`/api/comments/${node.id}/pin`, { method: 'POST' });
        if (data.code === 200) {
          const pinned = !!data.pinned;
          setComments((prev) => mapNode(prev, node.id, (n) => ({ ...n, pinned })));
          toast(pinned ? '已置顶评论' : '已取消置顶', 'success');
        } else {
          rollback();
          toast(data.message || '操作失败', 'error');
        }
      } catch {
        rollback();
        toast('网络错误，请重试', 'error');
      } finally {
        pinBusyRef.current.delete(node.id);
      }
    },
    [captureRootPositions]
  );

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
        focusInvalidField(deleteReasonRef.current, '请填写删除原因', 'warning');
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
  const isBlogAuthor = !!currentUserId && !!blogAuthorId && currentUserId === blogAuthorId;
  const totalComments = countComments(comments);

  // 主楼排序：置顶组在前、普通组在后；每组内部均按当前所选「最新 / 最热」排序。
  const sortedRoots = useMemo(() => {
    const indexed = comments.map((node, index) => ({ node, index }));
    indexed.sort((a, b) => {
      const aPin = !a.node.is_deleted && a.node.pinned ? 1 : 0;
      const bPin = !b.node.is_deleted && b.node.pinned ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      if (sortMode === 'hot') {
        const diff = (b.node.likes_count || 0) - (a.node.likes_count || 0);
        if (diff !== 0) return diff;
      }
      const timeDiff = nodeTimestampMs(b.node) - nodeTimestampMs(a.node);
      if (timeDiff !== 0) return timeDiff;
      return a.index - b.index;
    });
    return indexed.map((item) => item.node);
  }, [comments, sortMode]);

  // 置顶/排序重排 FLIP：让换位的主楼卡片从旧坐标丝滑滑向新坐标（减动效下自动跳过）
  useLayoutEffect(() => {
    if (!pendingFlipRef.current) return;
    pendingFlipRef.current = false;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      rootPositionsRef.current.clear();
      return;
    }

    const prevMap = rootPositionsRef.current;
    const moved: HTMLElement[] = [];
    const cards = sectionRef.current?.querySelectorAll<HTMLElement>('[data-root-card]');
    cards?.forEach((el) => {
      const id = el.dataset.rootCard;
      if (!id) return;
      const oldTop = prevMap.get(id);
      if (oldTop === undefined) return;
      const dy = oldTop - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) return;
      el.style.transition = 'none';
      el.style.transform = `translate3d(0, ${dy}px, 0)`;
      moved.push(el);
    });
    prevMap.clear();
    if (!moved.length) return;

    // 强制回流锁定起点，再在同一帧开启平滑滑移
    void moved[0].offsetHeight;
    const raf = requestAnimationFrame(() => {
      for (const el of moved) {
        el.style.transition = 'transform 640ms cubic-bezier(0.22, 0.72, 0.28, 1)';
        el.style.transform = '';
      }
    });
    const timer = window.setTimeout(() => {
      for (const el of moved) {
        el.style.transition = '';
      }
    }, 680);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [sortedRoots]);

  const hasAttach = !!pendingImage || !!blogQuote;
  const charLimit = hasAttach ? COMMENT_CAPTION_MAX : COMMENT_TEXT_MAX;
  const isOverLimit = text.length > charLimit;
  const isNearLimit = !isOverLimit && text.length >= Math.floor(charLimit * 0.85);
  const hintTone: 'normal' | 'warn' | 'over' = isOverLimit ? 'over' : isNearLimit ? 'warn' : 'normal';
  const hintExtra = isOverLimit
    ? `已超出 ${charLimit} 字上限`
    : isNearLimit
      ? `${text.length} / ${charLimit}`
      : undefined;

  const form = canComment ? (
    <div className={`comment-form${replyTo ? ' is-inline' : ''}`} id="comment-form">
      <RichComposer
        variant="comment"
        className="comment-composer"
        mentionScope={{ kind: 'comment', id: blogId }}
        text={text}
        sending={submitting}
        sendDisabled={isOverLimit}
        sendLabel={replyTo ? '发表回复' : '发表评论'}
        sendingLabel="发表中…"
        placeholderLead={replyTo ? `回复 ${replyTo.username}` : '说点什么…'}
        replyBadge={replyTo ? `回复 @${replyTo.username}` : null}
        submitVerb="发送"
        pendingImage={pendingImage}
        uploadingImage={uploadingImage}
        replyChip={null}
        blogQuote={blogQuote}
        textareaRef={textareaRef}
        onTextChange={setText}
        onSend={() => void submit()}
        onStickerPick={(token) => setText(insertAtCaret(textareaRef.current, text, token))}
        stickerPickClosesPanel={false}
        onPickImage={(f) => void pickImage(f)}
        onPickFromLibrary={pickFromLibrary}
        onOpenQuote={() => setQuoteOpen(true)}
        dismiss={replyTo ? { label: '取消回复', onClick: () => setReplyTo(null) } : null}
        onClearBlogQuote={() => setBlogQuote(null)}
        onClearImage={clearImage}
        anonToggle={allowAnonymousComments ? { checked: anonymous, onChange: setAnonymous } : null}
        hintExtra={hintExtra}
        hintTone={hintTone}
      />
    </div>
  ) : null;

  const now = nowForDb();

  return (
    <div className="blog-content-container-container">
      <section
        ref={sectionRef}
        className="comment-section"
        id="comment-section"
        aria-labelledby="comment-section-title"
      >
        <header className="comment-section__head">
          <div className="comment-section__title-wrap">
            <h2 className="comment-section__title" id="comment-section-title">
              评论
            </h2>
            <span className="comment-section__count numeric">
              {loading || loadError ? '—' : totalComments}
            </span>
          </div>

          {!loading && !loadError && comments.length > 1 && (
            <div
              className="segmented comment-sort"
              role="group"
              aria-label="评论排序"
              style={{ '--seg-n': 2, '--seg-i': sortMode === 'time' ? 0 : 1 } as CSSProperties}
            >
              <span className="segmented__thumb" aria-hidden="true" />
              <button
                type="button"
                className={`segmented__btn${sortMode === 'time' ? ' is-active' : ''}`}
                aria-pressed={sortMode === 'time'}
                onClick={() => handleSortChange('time')}
              >
                最新
              </button>
              <button
                type="button"
                className={`segmented__btn${sortMode === 'hot' ? ' is-active' : ''}`}
                aria-pressed={sortMode === 'hot'}
                onClick={() => handleSortChange('hot')}
              >
                最热
              </button>
            </div>
          )}
        </header>

        {canComment ? (
          !replyTo && form
        ) : (
          <div className="alert alert-info">只有“核心用户”可以发表评论。</div>
        )}

        {loading ? (
          <ul className="comment-list" id="comment-list">
            <li className="comment-status comment-status--loading">
              <RaricyLoader size={36} variant="compact" delayMs={0} label="加载评论中…" />
            </li>
          </ul>
        ) : loadError ? (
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
        ) : sortedRoots.length === 0 ? (
          <ul className="comment-list" id="comment-list">
            <li className="comment-status comment-status--empty">
              <EmptyState
                variant="compact"
                icon={MessageCircle}
                title={canComment ? '还没有评论，来写第一条吧。' : '还没有评论。'}
              />
            </li>
          </ul>
        ) : (
          <ul
            className={`comment-list${hasReordered ? '' : ' stagger-enter'}`}
            id="comment-list"
          >
            {sortedRoots.map((root) => (
              <RootCommentCard
                key={root.id}
                root={root}
                now={now}
                blogAuthorId={blogAuthorId}
                currentUserId={currentUserId}
                isAdmin={isAdmin}
                isBlogAuthor={isBlogAuthor}
                canComment={canComment}
                replyTo={replyTo}
                replyForm={form}
                collapsedIds={collapsedIds}
                tracedId={tracedId}
                flashedId={flashedId}
                onReply={(n) =>
                  setReplyTo((cur) =>
                    cur?.id === n.id
                      ? null
                      : { id: n.id, username: n.author.username ?? '匿名用户' }
                  )
                }
                onDelete={openDeleteModal}
                onToggleLike={toggleLike}
                onTogglePin={togglePin}
                onImageClick={setLightbox}
                onToggleCollapse={toggleCollapsed}
                onTraceStart={setTracedId}
                onTraceEnd={() => setTracedId(null)}
                onLocate={handleLocateComment}
              />
            ))}
          </ul>
        )}
      </section>

      {quoteOpen && (
        <QuoteBlogModal
          onClose={() => setQuoteOpen(false)}
          onPick={(b) => {
            setBlogQuote(b);
            setQuoteOpen(false);
          }}
        />
      )}

      {lightbox && (
        <ImageLightbox src={lightbox} alt="评论图片" onClose={() => setLightbox(null)} />
      )}

      <Modal
        id="commentDeleteModal"
        open={!!deleteTarget}
        onClose={() => !deleteBusy && setDeleteTarget(null)}
        title="确认删除评论"
        size="sm"
        initialFocusRef={deleteRequiresReason ? deleteReasonRef : undefined}
        footer={
          <>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteBusy}
            >
              取消
            </button>
            <button
              type="button"
              id="comment-confirm-delete-btn"
              className="button button-danger-solid"
              onClick={performDelete}
              disabled={deleteBusy}
              aria-busy={deleteBusy || undefined}
            >
              {deleteBusy ? <ButtonSpinner /> : null}
              <span>{deleteBusy ? '删除中…' : '确认删除'}</span>
            </button>
          </>
        }
      >
        <p className="comment-delete-modal__desc">
          确定要删除这条评论吗？删除后不可恢复；若下方已有回复，将保留一行轻量占位以维持上下文。
        </p>
        {deleteRequiresReason && (
          <div className="comment-delete-modal__reason">
            <label htmlFor="comment-delete-reason" className="form-label">
              删除原因（管理员必填，将通知用户）
            </label>
            <textarea
              ref={deleteReasonRef}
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
      </Modal>
    </div>
  );
}

interface EntrySharedProps {
  now: Date;
  blogAuthorId: string | null;
  currentUserId: string | null;
  isAdmin: boolean;
  isBlogAuthor: boolean;
  canComment: boolean;
  replyTo: ReplyTarget | null;
  replyForm: ReactNode;
  collapsedIds: Set<string>;
  tracedId: string | null;
  flashedId: string | null;
  onReply: (node: CommentNode) => void;
  onDelete: (id: string, requiresReason: boolean) => void;
  onToggleLike: (node: CommentNode) => void;
  onTogglePin: (node: CommentNode) => void;
  onImageClick: (url: string) => void;
  onToggleCollapse: (id: string) => void;
  onTraceStart: (id: string) => void;
  onTraceEnd: () => void;
  onLocate: (id: string) => void;
}

/** 渲染单条评论本体（主楼或舱内条目共用，零竖线、胶囊操作条、全显引文溯源）。 */
function CommentEntry({
  node,
  variant,
  quoteRef,
  collapseControl,
  canPin,
  isPinned,
  shared,
}: {
  node: CommentNode;
  variant: 'root' | 'pod';
  quoteRef?: QuoteRef | null;
  collapseControl?: {
    controlsId: string;
    collapsed: boolean;
    openLabel: string;
    closedLabel: string;
  } | null;
  canPin?: boolean;
  isPinned?: boolean;
  shared: EntrySharedProps;
}) {
  const {
    now,
    blogAuthorId,
    currentUserId,
    isAdmin,
    canComment,
    replyTo,
    replyForm,
    tracedId,
    flashedId,
    onReply,
    onDelete,
    onToggleLike,
    onTogglePin,
    onImageClick,
    onToggleCollapse,
    onTraceStart,
    onTraceEnd,
    onLocate,
  } = shared;

  const isTraced = tracedId === node.id;
  const isFlashed = flashedId === node.id;
  const highlightClass = `${isTraced ? ' is-traced' : ''}${isFlashed ? ' is-flashed' : ''}`;

  // 软删除占位条：单行轻胶囊 + 若带可折叠子楼则保留右侧折叠按钮
  if (node.is_deleted) {
    return (
      <div
        className={`comment-item__body comment-entry--deleted${highlightClass}`}
        data-comment-entry={node.id}
      >
        <span className="comment-deleted-pill">
          <Trash2 strokeWidth={1.75} aria-hidden="true" />
          <span>该评论已删除</span>
        </span>
        {collapseControl && (
          <button
            type="button"
            className={`comment-collapse${collapseControl.collapsed ? ' is-collapsed' : ''}`}
            aria-expanded={!collapseControl.collapsed}
            aria-controls={collapseControl.controlsId}
            aria-label={collapseControl.collapsed ? '展开回复' : '收起回复'}
            title={collapseControl.collapsed ? collapseControl.closedLabel : collapseControl.openLabel}
            onClick={() => onToggleCollapse(node.id)}
          >
            <ChevronDown strokeWidth={1.85} aria-hidden="true" />
            <span>
              {collapseControl.collapsed ? collapseControl.closedLabel : collapseControl.openLabel}
            </span>
          </button>
        )}
      </div>
    );
  }

  const authorName = node.author.username ?? '匿名用户';
  const published = parseWallTime(node.created_at);
  const fullBeijingTime = published ? `${ymdhms(published)}（北京时间）` : undefined;
  const isPostAuthor = !node.anonymous && !!node.author.id && !!blogAuthorId && node.author.id === blogAuthorId;
  const canDelete = isAdmin || node.is_mine;
  const requiresReason = isAdmin && !node.is_mine;

  const authorAvatar = (
    <Avatar
      src={node.author.avatar_url}
      userId={node.author.id}
      frameUrl={node.author.frame_url}
      alt={authorName}
      className="comment-avatar-shell"
      imgClassName="comment-author-avatar"
    />
  );

  const showActionPill =
    !!currentUserId || node.likes_count > 0 || canComment || canDelete || !!canPin;

  return (
    <div
      className={`comment-item__body comment-entry comment-entry--${variant}${highlightClass}`}
      data-comment-entry={node.id}
    >
      <div className="comment-entry__avatar">
        {node.author.id ? (
          <Link href={`/u/${node.author.id}`} className="comment-avatar-link" title={authorName}>
            {authorAvatar}
          </Link>
        ) : (
          authorAvatar
        )}
      </div>

      <div className="comment-entry__main">
        <div className="comment-meta">
          {node.author.id ? (
            <Link href={`/u/${node.author.id}`} className="comment-author-link" title={authorName}>
              <span className="comment-author-name">{authorName}</span>
            </Link>
          ) : (
            <span className="comment-author-name">{authorName}</span>
          )}
          {isPostAuthor && <span className="comment-badge comment-badge--author">作者</span>}
          {isPinned && (
            <span className="comment-badge comment-badge--pinned">
              <Pin strokeWidth={2} aria-hidden="true" />
              <span>置顶</span>
            </span>
          )}
          {node.anonymous && (
            <span className="comment-badge comment-badge--anon" title="以化名发表的匿名评论">
              匿名
            </span>
          )}
          {published && (
            <time
              className="comment-time numeric"
              dateTime={isoWithOffset(published) ?? undefined}
              title={fullBeijingTime}
            >
              {formatSmartCommentTime(published, now)}
            </time>
          )}
        </div>

        {quoteRef && (
          <button
            type="button"
            className="comment-quote-ref"
            onPointerEnter={() => onTraceStart(quoteRef.id)}
            onPointerLeave={onTraceEnd}
            onFocus={() => onTraceStart(quoteRef.id)}
            onBlur={onTraceEnd}
            onClick={() => onLocate(quoteRef.id)}
            title="点击定位原评论"
          >
            {quoteRef.deleted ? (
              <span className="comment-quote-ref__snip">原评论已删除</span>
            ) : (
              <>
                <span className="comment-quote-ref__who">{quoteRef.author}：</span>
                <span className="comment-quote-ref__snip">{quoteRef.snippet}</span>
              </>
            )}
          </button>
        )}

        {node.content ? (
          <div className="comment-content">
            <CommentMarkdown content={node.content} />
          </div>
        ) : null}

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
              <BookOpenText strokeWidth={1.75} />
            </span>
            <span className="comment-blog__main">
              <span className="comment-blog__title">{node.blog.title}</span>
              {node.blog.author ? (
                <span className="comment-blog__author">@{node.blog.author}</span>
              ) : null}
            </span>
            <span className="comment-blog__arrow" aria-hidden="true">
              <ChevronRight strokeWidth={1.85} />
            </span>
          </a>
        )}
        {node.blog_missing && <div className="comment-blog-missing">[博客已删除]</div>}

        {(showActionPill || collapseControl) && (
          <div className="comment-actions">
            {showActionPill && (
              <div className="comment-action-pill">
                {currentUserId ? (
                  <button
                    type="button"
                    className={`comment-like${node.liked ? ' is-liked' : ''}${node.likes_count > 0 ? ' has-count' : ''}`}
                    onClick={() => onToggleLike(node)}
                    aria-pressed={node.liked}
                    aria-label={node.liked ? '取消点赞' : '点赞'}
                    title={node.liked ? '取消点赞' : '点赞'}
                  >
                    <Heart strokeWidth={1.85} aria-hidden="true" />
                    {node.likes_count > 0 && (
                      <span className="comment-like__count numeric">{node.likes_count}</span>
                    )}
                  </button>
                ) : node.likes_count > 0 ? (
                  <span className="comment-like comment-like--static has-count">
                    <Heart strokeWidth={1.85} aria-hidden="true" />
                    <span className="comment-like__count numeric">{node.likes_count}</span>
                  </span>
                ) : null}

                {canComment && (
                  <button
                    type="button"
                    className="comment-action"
                    onClick={() => onReply(node)}
                    aria-label="回复"
                    title="回复"
                  >
                    <MessageCircle strokeWidth={1.85} aria-hidden="true" />
                    <span className="visually-hidden">回复</span>
                  </button>
                )}

                {canPin && (
                  <button
                    type="button"
                    className={`comment-action comment-action--pin${isPinned ? ' is-pinned' : ''}`}
                    onClick={() => onTogglePin(node)}
                    aria-pressed={!!isPinned}
                    aria-label={isPinned ? '取消置顶' : '置顶评论'}
                    title={isPinned ? '取消置顶' : '置顶评论'}
                  >
                    <Pin strokeWidth={1.85} aria-hidden="true" />
                    <span className="visually-hidden">{isPinned ? '取消置顶' : '置顶评论'}</span>
                  </button>
                )}

                {canDelete && (
                  <button
                    type="button"
                    className="comment-action comment-action--danger"
                    onClick={() => onDelete(node.id, requiresReason)}
                    aria-label="删除"
                    title="删除评论"
                  >
                    <Trash2 strokeWidth={1.85} aria-hidden="true" />
                    <span className="visually-hidden">删除</span>
                  </button>
                )}
              </div>
            )}

            {collapseControl && (
              <button
                type="button"
                className={`comment-collapse${collapseControl.collapsed ? ' is-collapsed' : ''}`}
                aria-expanded={!collapseControl.collapsed}
                aria-controls={collapseControl.controlsId}
                aria-label={collapseControl.collapsed ? '展开回复' : '收起回复'}
                title={
                  collapseControl.collapsed ? collapseControl.closedLabel : collapseControl.openLabel
                }
                onClick={() => onToggleCollapse(node.id)}
              >
                <ChevronDown strokeWidth={1.85} aria-hidden="true" />
                <span>
                  {collapseControl.collapsed
                    ? collapseControl.closedLabel
                    : collapseControl.openLabel}
                </span>
              </button>
            )}
          </div>
        )}

        {replyTo?.id === node.id && replyForm}
      </div>
    </div>
  );
}

/** 根评论主楼卡片（L1 纸面卡 + 独立 L2 分支回复舱）。 */
function RootCommentCard({
  root,
  ...shared
}: { root: CommentNode } & EntrySharedProps) {
  const branches = root.children;
  const totalReplies = countComments(branches);
  const rootChildrenId = `comment-children-${root.id}`;
  const rootCollapsed = shared.collapsedIds.has(root.id);
  const isPinned = !root.is_deleted && !!root.pinned;

  return (
    <li className="comment-item comment-root-card" data-root-card={root.id}>
      <CommentEntry
        node={root}
        variant="root"
        canPin={shared.isBlogAuthor && !root.is_deleted}
        isPinned={isPinned}
        collapseControl={
          totalReplies > 0
            ? {
                controlsId: rootChildrenId,
                collapsed: rootCollapsed,
                openLabel: '收起',
                closedLabel: `展开 ${totalReplies} 条回复`,
              }
            : null
        }
        shared={shared}
      />

      {branches.length > 0 && (
        <ul
          className={`children comment-list comment-pods${rootCollapsed ? ' is-collapsed' : ''}`}
          id={rootChildrenId}
          aria-hidden={rootCollapsed || undefined}
          inert={rootCollapsed || undefined}
        >
          {branches.map((branch) => {
            const followups = collectBranchFollowups(branch);
            const branchChildrenId = `comment-children-${branch.id}`;
            const branchCollapsed = shared.collapsedIds.has(branch.id);

            return (
              <li key={branch.id} className="comment-item comment-pod">
                <CommentEntry
                  node={branch}
                  variant="pod"
                  collapseControl={
                    followups.length > 0
                      ? {
                          controlsId: branchChildrenId,
                          collapsed: branchCollapsed,
                          openLabel: '收起',
                          closedLabel: `展开 ${followups.length} 条追问`,
                        }
                      : null
                  }
                  shared={shared}
                />

                {followups.length > 0 && (
                  <ul
                    className={`children comment-list comment-pod__followups${branchCollapsed ? ' is-collapsed' : ''}`}
                    id={branchChildrenId}
                    aria-hidden={branchCollapsed || undefined}
                    inert={branchCollapsed || undefined}
                  >
                    {followups.map(({ node, quoteRef }) => (
                      <li key={node.id} className="comment-item comment-followup-item">
                        <CommentEntry
                          node={node}
                          variant="pod"
                          quoteRef={quoteRef}
                          shared={shared}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
