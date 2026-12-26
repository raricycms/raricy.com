'use client';

// 博客搜索表单 —— 站内 /blog、对外 /explore 与文章管理（/admin/blogs）共用：
// 胶囊输入框 + 内嵌「搜索」按钮，有搜索词时右侧给「清除」。
// 空搜索时拦截提交，去掉 search 参数并保留其他筛选。
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { beginNavigation, endNavigation, subscribeNavigation } from '@/app/components/navigation-progress';

export default function SearchForm({
  category,
  featured,
  search,
  clearHref,
  sort,
  scope,
  featuredValue,
  basePath = '/blog',
  placeholder = '搜索标题、作者、简介、正文...',
}: {
  /** 当前筛选的栏目值（目录页是 slug，文章管理是 id）；会随搜索作为隐藏字段带走。 */
  category?: string | null;
  featured: boolean;
  search: string;
  clearHref: string;
  /** URL 里显式合法的 sort，非空时随搜索请求带回，保住已选的排序 */
  sort: string | null;
  scope?: string;
  featuredValue?: string;
  /**
   * 表单提交到哪个列表页（`action` 与空搜索时的回退跳转都用它）。
   * `/explore`（对外公开列表）与 `/admin/blogs` 复用本组件，传它自己的路径；默认 `/blog`。
   *
   * ⚠️ 两处都要用 basePath：只改 `action` 漏改 `router.push` 的后果是
   * 「清空搜索框回车」把站外访客**甩到 core+ 的 /blog 上**（跳登录页），
   * 而带词搜索却正常 —— 一个只在清空时才现形、且看起来像「偶发」的 bug。
   */
  basePath?: string;
  /** 搜索范围因页而异（目录页与文章管理都含正文），占位提示随调用方给。 */
  placeholder?: string;
}) {
  const router = useRouter();
  const currentParams = useSearchParams();
  const [query, setQuery] = useState(search);
  const [submitting, setSubmitting] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  const refreshTokenRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setQuery(search);
    setSubmitting(false);
  }, [search]);

  useEffect(() => {
    return subscribeNavigation((ev) => {
      if (!ev.active) setSubmitting(false);
    });
  }, []);

  useEffect(() => {
    if (!isRefreshing && refreshTokenRef.current !== null) {
      endNavigation(refreshTokenRef.current);
      refreshTokenRef.current = null;
      setSubmitting(false);
    }
  }, [isRefreshing]);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = query.trim();
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (featuredValue) params.set('featured', featuredValue);
    else if (featured) params.set('featured', '1');
    if (scope && scope !== 'all') params.set('scope', scope);
    if (sort) params.set('sort', sort);
    if (trimmed) params.set('search', trimmed);
    const nextSearch = params.toString();
    const target = nextSearch ? `${basePath}?${nextSearch}` : basePath;

    setSubmitting(true);
    const token = beginNavigation('inline');
    if (nextSearch === currentParams.toString()) {
      refreshTokenRef.current = token;
      startRefresh(() => {
        router.refresh();
      });
    } else {
      router.push(target);
    }
  }

  return (
    <form
      method="GET"
      action={basePath}
      className="search-form"
      onSubmit={onSubmit}
    >
      {category && <input type="hidden" name="category" value={category} />}
      {(featuredValue || featured) && <input type="hidden" name="featured" value={featuredValue ?? '1'} />}
      {scope && scope !== 'all' && <input type="hidden" name="scope" value={scope} />}
      {sort && <input type="hidden" name="sort" value={sort} />}
      {/* 输入框与按钮同一个定位上下文：按钮绝对定位嵌在胶囊内部最右侧 */}
      <div className={`search-field${query ? ' search-field--has-clear' : ''}`}>
        <input
          ref={inputRef}
          type="search"
          aria-label="搜索文章"
          name="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="search-input"
        />
        {query ? (
          <button
            type="button"
            className="search-clear-icon"
            aria-label="清空搜索"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            <X size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
        <button type="submit" className="search-btn" aria-busy={submitting || undefined}>
          <span className={submitting ? 'btn-label--hidden' : undefined}>搜索</span>
          {submitting ? (
            <span className="btn-spinner-overlay" aria-hidden="true">
              <span className="btn-spinner" />
            </span>
          ) : null}
        </button>
      </div>
      {search && (
        <Link href={clearHref} className="search-clear-btn">
          清除
        </Link>
      )}
    </form>
  );
}
