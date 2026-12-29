'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpenText } from 'lucide-react';
import RaricyLoader from './RaricyLoader';
import { useExitTransition } from './useExitTransition';

type BlogRow = {
  id: string;
  title: string;
  description: string | null;
  author: string | null;
  updated_at: string | null;
};

const PER_PAGE = 20;

// 「引用博客」选择弹窗：按更新时间倒序 + 标题/简介/作者搜索 + 分页。
// 数据源是 GET /api/blogs（sort=updated&search=&per_page=&page=），**需 core+ 会话**
// —— 两个挂载点（评论编辑器、讨论）都在 core+ 页面下，请求带 same-origin 凭据。
export default function QuoteBlogModal({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (b: { id: string; title: string; description: string | null; author: string | null }) => void;
}) {
  const [query, setQuery] = useState('');
  const [blogs, setBlogs] = useState<BlogRow[]>([]);
  const [loading, setLoading] = useState(true);
  /** 加载失败的原因；null = 没失败。失败不能落进「没有匹配的博客」的空态。 */
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);

  const { leaving, requestClose } = useExitTransition(onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [requestClose]);

  useEffect(() => {
    const isTouch =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (!isTouch) inputRef.current?.focus({ preventScroll: true });
  }, []);

  async function load(q: string, p: number) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        sort: 'updated',
        per_page: String(PER_PAGE),
        page: String(p),
      });
      const trimmed = q.trim();
      if (trimmed) qs.set('search', trimmed);
      const res = await fetch(`/api/blogs?${qs.toString()}`, { credentials: 'same-origin' });
      const data = await res.json();
      if (data.code === 200 && Array.isArray(data.blogs)) {
        setBlogs(data.blogs as BlogRow[]);
        setPage(p);
        setPages(Math.max(1, Number(data.pagination?.pages) || 1));
      } else {
        // 401/403/500 都是「没读到」，不是「没有匹配」—— 要给出可区分的原因与重试入口。
        setError(data.message || '加载博客列表失败');
      }
    } catch {
      setError('网络错误，请稍后重试');
    } finally {
      setLoading(false);
    }
  }

  // 输入防抖搜索；条件变化回第 1 页
  useEffect(() => {
    const t = setTimeout(() => void load(query, 1), 200);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <div className={`modal-overlay chat-sheet-overlay show${leaving ? ' is-leaving' : ''}`} onClick={requestClose}>
      <div className="modal-dialog chat-blog-modal chat-sheet-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="chat-sheet__handle chat-sheet__handle--modal" aria-hidden="true" />
          <div className="modal-header">
            <h3 className="modal-title">引用博客</h3>
            <button type="button" className="chat-modal-close" onClick={requestClose} aria-label="关闭">
              ×
            </button>
          </div>
          <div className="modal-body">
            <input
              ref={inputRef}
              type="search"
              className="form-control chat-new-search"
              placeholder="搜索标题 / 简介 / 作者…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="chat-blog-list" data-smooth-scroll>
              {loading ? (
                <RaricyLoader size={36} variant="compact" delayMs={0} label="加载文章列表…" />
              ) : error ? (
                <div className="chat-new-empty">
                  {error}{' '}
                  <button
                    type="button"
                    className="read-btn"
                    onClick={() => void load(query, page)}
                  >
                    重试
                  </button>
                </div>
              ) : blogs.length === 0 ? (
                <div className="chat-new-empty">没有匹配的博客</div>
              ) : (
                blogs.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="chat-blog-item"
                    onClick={() => {
                      if (leaving) return;
                      onPick({
                        id: b.id,
                        title: b.title,
                        description: b.description ?? null,
                        author: b.author ?? null,
                      });
                      requestClose();
                    }}
                  >
                    <span className="chat-blog-item__icon" aria-hidden="true">
                      <BookOpenText />
                    </span>
                    <span className="chat-blog-item__main">
                      <span className="chat-blog-item__title">{b.title}</span>
                      <span className="chat-blog-item__meta meta-row">
                        <span>{b.author ? `@${b.author}` : '匿名'}</span>
                        {b.updated_at && <span className="numeric">更新于 {b.updated_at}</span>}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
            <div className="chat-pager">
              <button
                type="button"
                className="chat-pager__btn"
                disabled={loading || page <= 1}
                onClick={() => void load(query, page - 1)}
              >
                上一页
              </button>
              <span className="chat-pager__info numeric">
                第 {page} 页 / 共 {pages} 页
              </span>
              <button
                type="button"
                className="chat-pager__btn"
                disabled={loading || page >= pages}
                onClick={() => void load(query, page + 1)}
              >
                下一页
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
