'use client';

// ─────────────────────────────────────────────────────────────────────────────
// AdminArticlesManager — 文章栏目管理页的交互层：
//   • 行首的方形勾选块 + 全选本页 / 清空
//   • 选中后从底部浮出批量操作胶囊（更新栏目 / 设为精选 / 下载原文）
//   • 每行动作簇委托给 <AdminBlogActions>（栏目下拉 + 查看 / 编辑 / 精选）
// 没有批量更新端点，这里对所选文章逐条 PATCH，可见结果等价（toast + 列表刷新）。
// 下载原文是普通 GET 链接（与收藏夹导出一致）：单篇回 .md、多篇回 .zip 由服务端定。
// 顶部筛选与博客目录（/blog）共用同一套控件：<SearchForm> + <BlogCategorySelect>。
// 搜索走 GET 表单由服务端重渲染，栏目下拉选中即跳转（两处都会丢掉 page）；
// 精选是独立复选框，切换即写 URL（不丢搜索词与栏目）。
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ExpandSelect from './ExpandSelect';
import InlinePendingRegion from './InlinePendingRegion';
import { beginNavigation } from './navigation-progress';
import {
  CheckCheck,
  FileText,
  Heart,
  Star,
  X,
} from 'lucide-react';
import AdminBlogActions, { type CategoryGroup } from './AdminBlogActions';
import AdminEmpty from './AdminEmpty';
import AdminPager from './AdminPager';
import AdminPick from './AdminPick';
import { confirmDialog } from './confirm';
import BlogCategorySelect, { type BlogCategoryExtraOption, type BlogCategoryOption } from '@/app/blog/BlogCategorySelect';
import SearchForm from '@/app/blog/SearchForm';

const ADMIN_CATEGORY_EXTRA_OPTIONS: BlogCategoryExtraOption[] = [
  { value: '-1', label: '未分类' },
];

export interface ArticleRow {
  id: string;
  title: string;
  description: string;
  author: string;
  date: string;
  likesCount: number;
  isFeatured: boolean;
  categoryId: number | null;
  categoryPath: string | null;
}

interface Pagination {
  page: number;
  pages: number;
  hasPrev: boolean;
  hasNext: boolean;
}

interface Props {
  articles: ArticleRow[];
  total: number;
  categoryGroups: CategoryGroup[];
  /** 筛选下拉的栏目树（与 /blog 目录同一个组件吃同一种选项）。 */
  categoryOptions: BlogCategoryOption[];
  currentCategoryId: string; // 原样回填筛选下拉（'' / '-1' / 数字）
  search: string;
  /** 只看精选（URL 带 featured=1）。 */
  featured: boolean;
  pagination: Pagination;
}

const toast = (msg: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
  const w = window as unknown as { showToast?: (m: string, t: string) => void };
  if (w.showToast) w.showToast(msg, type);
};

export default function AdminArticlesManager({
  articles,
  total,
  categoryGroups,
  categoryOptions,
  currentCategoryId,
  search,
  featured,
  pagination,
}: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchCategory, setBatchCategory] = useState('none');
  const [busyAction, setBusyAction] = useState<'category' | 'featured' | null>(null);
  const [optimisticFeatured, setOptimisticFeatured] = useState<boolean | null>(null);
  const busy = busyAction !== null;

  useEffect(() => {
    setOptimisticFeatured(null);
  }, [featured]);

  const effectiveFeatured = optimisticFeatured ?? featured;

  const pageIds = articles.map((a) => a.id);
  const selectedOnPage = pageIds.filter((id) => selected.has(id));
  const allSelected = pageIds.length > 0 && selectedOnPage.length === pageIds.length;
  const hasFilter = Boolean(currentCategoryId || search || featured);

  // 下载原文走普通 GET：浏览器按服务端的 Content-Disposition 落盘（单篇 .md / 多篇 .zip），
  // 选中集合的顺序就是页面上的顺序。
  const downloadHref = `/api/admin/blogs/download?ids=${encodeURIComponent(
    selectedOnPage.join(',')
  )}`;

  // 搜索框的「清除」只去掉搜索词，栏目筛选与精选复选框保留（与 /blog 目录一致）。
  const clearHref = (() => {
    const p = new URLSearchParams();
    if (currentCategoryId) p.set('category', currentCategoryId);
    if (featured) p.set('featured', '1');
    const s = p.toString();
    return s ? `/admin/blogs?${s}` : '/admin/blogs';
  })();

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const toggleAll = () => {
    const next = new Set(selected);
    if (allSelected) pageIds.forEach((id) => next.delete(id));
    else pageIds.forEach((id) => next.add(id));
    setSelected(next);
  };

  const clearSelection = () => setSelected(new Set());

  /**
   * 逐条 PATCH。**必须把失败原因带回来** —— 批量循环里只看 `code===200`
   * 会把 403/400/404 的具体文案整条丢掉，管理员只知道「成功了几篇」（R3-420）。
   */
  async function patchOne(
    id: string,
    body: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string }> {
    const res = await fetch(`/api/admin/blogs/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ code: res.status, message: '操作失败' }));
    return data.code === 200
      ? { ok: true, message: data.message || '操作成功' }
      : { ok: false, message: data.message || '操作失败' };
  }

  /**
   * 批量逐条 PATCH：返回成功数与失败清单（含服务端 message）。
   *
   * 选中集合的收尾也在这里：全部成功才清空；有失败则**只保留失败项的选中**，
   * 管理员改条件后可直接重试，成功的那批不会被重复提交。
   */
  async function patchMany(ids: string[], body: Record<string, unknown>) {
    const failed: { id: string; message: string }[] = [];
    let ok = 0;
    for (const id of ids) {
      const r = await patchOne(id, body);
      if (r.ok) ok += 1;
      else failed.push({ id, message: r.message });
    }
    if (failed.length === 0) clearSelection();
    else setSelected(new Set(failed.map((f) => f.id)));
    router.refresh();
    return { ok, failed };
  }

  async function batchUpdate() {
    if (selectedOnPage.length === 0 || busy) return;
    // 「设为未分类」是**批量移除归属**，不是一次普通改栏目：它会把这批文章从现栏目里
    // 全部移出（/blog 与栏目页的列表都会变动），且没有任何一篇文章会提示。多一步确认，
    // 文案写清影响条数——用户是在底部浮层里误触下拉时就该被拦住。
    if (batchCategory === 'none') {
      const n = selectedOnPage.length;
      const ok = await confirmDialog({
        title: '设为未分类',
        message: `确认把选中的 ${n} 篇文章设为未分类？\n它们会从当前栏目移出；文章本身不会被删除。`,
        confirmText: '确认移出',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusyAction('category');
    try {
      const categoryId = batchCategory === 'none' ? null : Number(batchCategory);
      const { ok, failed } = await patchMany(selectedOnPage, { categoryId });
      if (failed.length === 0) toast(`已更新 ${ok} 篇文章的栏目`, 'success');
      else if (ok === 0) toast(`更新失败：${failed.length} 篇均未成功（${failed[0].message}）`, 'error');
      else toast(`已更新 ${ok} 篇，${failed.length} 篇失败（${failed[0].message}）`, 'error');
    } catch {
      toast('网络错误，请稍后重试', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  async function batchFeatured() {
    if (selectedOnPage.length === 0 || busy) return;
    setBusyAction('featured');
    try {
      const { ok, failed } = await patchMany(selectedOnPage, { isFeatured: true });
      if (failed.length === 0) toast(`已将 ${ok} 篇文章设为精选`, 'success');
      else if (ok === 0) toast(`设置精选失败：${failed.length} 篇均未成功（${failed[0].message}）`, 'error');
      else toast(`已将 ${ok} 篇设为精选，${failed.length} 篇失败（${failed[0].message}）`, 'error');
    } catch {
      toast('网络错误，请稍后重试', 'error');
    } finally {
      setBusyAction(null);
    }
  }

  const qs = (page: number) => {
    const p = new URLSearchParams();
    if (currentCategoryId) p.set('category', currentCategoryId);
    if (featured) p.set('featured', '1');
    if (search) p.set('search', search);
    p.set('page', String(page));
    return `?${p.toString()}`;
  };

  // 精选复选框：切换后重新取数（丢掉 page），搜索词与栏目原样保留。
  const toggleFeatured = (next: boolean) => {
    setOptimisticFeatured(next);
    const p = new URLSearchParams();
    if (currentCategoryId) p.set('category', currentCategoryId);
    if (search) p.set('search', search);
    if (next) p.set('featured', '1');
    const s = p.toString();
    beginNavigation('inline');
    router.push(s ? `/admin/blogs?${s}` : '/admin/blogs');
  };

  return (
    <div className="admin-container">
      {/* 筛选和搜索栏 —— 胶囊底座，吸在顶栏下方。搜索框与栏目下拉直接复用
          博客目录的组件：搜索内嵌「搜索 / 清除」，栏目下拉选中即跳转。
          精选复选框是管理端多出来的一档，切换即写 URL。 */}
      <div className="admin-toolbar">
        <SearchForm
          key={`${currentCategoryId}:${featured ? '1' : '0'}:${search}`}
          basePath="/admin/blogs"
          category={currentCategoryId || null}
          featured={featured}
          search={search}
          clearHref={clearHref}
          sort={null}
        />

        <BlogCategorySelect
          basePath="/admin/blogs"
          showFeatured={false}
          keepFeatured
          categories={categoryOptions}
          currentValue={currentCategoryId || null}
          extraOptions={ADMIN_CATEGORY_EXTRA_OPTIONS}
        />

        <label className="admin-toolbar__check">
          <input
            type="checkbox"
            checked={effectiveFeatured}
            onChange={(e) => toggleFeatured(e.target.checked)}
          />
          只看精选
        </label>

        <span className="admin-toolbar__hint numeric">共 {total} 篇</span>
      </div>

      <div className="admin-list-head">
        <span className="meta-row">
          <span>本页 <span className="numeric">{articles.length}</span> 篇</span>
          {selectedOnPage.length > 0 ? (
            <span className="meta-pill">
              已选 <span className="numeric">{selectedOnPage.length}</span> 篇
            </span>
          ) : null}
        </span>
        {articles.length > 0 && (
          <div className="admin-list-head__actions">
            <button type="button" className="admin-list-head__btn" disabled={busy} onClick={toggleAll}>
              {allSelected ? <X aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
              {allSelected ? '取消全选' : '全选本页'}
            </button>
          </div>
        )}
      </div>

      {/* 文章列表 */}
      <InlinePendingRegion label="加载文章列表…">
      <div id="articlesList">
        {articles.map((a, i) => (
          <article
            key={a.id}
            className={`admin-row${selected.has(a.id) ? ' is-selected' : ''}`}
            data-article-id={a.id}
            style={{ '--i': i } as CSSProperties}
          >
            <div className="admin-row__pick">
              <AdminPick
                checked={selected.has(a.id)}
                onChange={() => toggle(a.id)}
                label={`选择文章：${a.title}`}
              />
            </div>

            <div className="admin-row__main">
              <div className="admin-row__title">
                <span className="admin-row__heading">{a.title}</span>
                {a.isFeatured && (
                  <span className="admin-chip admin-chip--featured">
                    <Star aria-hidden="true" />
                    精选
                  </span>
                )}
                {/* 只有「未分类」才单独给徽标：分类名已在下方栏目选择器里，正常分类
                    不必再重复一遍；未分类则值得在标题行一眼看见。 */}
                {!a.categoryPath && <span className="admin-chip admin-chip--amber">未分类</span>}
              </div>

              <div className="admin-row__meta">
                <span>{a.author}</span>
                <span className="numeric">{a.date}</span>
                <span className="admin-row__stat" title="点赞数">
                  <Heart aria-hidden="true" />
                  <span className="numeric">{a.likesCount}</span>
                </span>
                <span className="admin-row__id">#{a.id.slice(0, 8)}</span>
              </div>

              {a.description ? <p className="admin-row__desc">{a.description}</p> : null}

              <div className="admin-row__footer">
                <AdminBlogActions
                  blogId={a.id}
                  initialFeatured={a.isFeatured}
                  initialCategoryId={a.categoryId}
                  categoryOptions={categoryOptions}
                />
              </div>
            </div>
          </article>
        ))}

        {articles.length === 0 && (
          <AdminEmpty
            icon={FileText}
            title="没有找到文章"
            description="试试调整栏目筛选或换一个搜索关键词。"
          >
            {hasFilter ? (
              <Link href="/admin/blogs" className="btn btn-primary">
                清掉筛选
              </Link>
            ) : null}
          </AdminEmpty>
        )}
      </div>

      <AdminPager page={pagination.page} pages={pagination.pages} href={qs} />
      </InlinePendingRegion>

      {/* 批量操作：选中后从底部浮出。底座固定在视口底部，故补一段占位空白。 */}
      {selectedOnPage.length > 0 && (
        <>
          <div className="admin-dock" role="region" aria-label="批量操作">
            <span className="admin-dock__count">
              已选 <span className="numeric">{selectedOnPage.length}</span> 篇
            </span>
            <ExpandSelect
              className="admin-dock__select"
              value={batchCategory}
              onChange={setBatchCategory}
              disabled={busy}
              ariaLabel="批量更新的目标栏目"
              groups={[
                { options: [{ value: 'none', label: '设为未分类' }] },
                ...categoryGroups.map((g) => ({
                  label: g.label,
                  options: g.options.map((c) => ({ value: String(c.id), label: c.label })),
                })),
              ]}
            />
            <button
              type="button"
              className="btn btn-primary admin-dock__btn"
              disabled={busy}
              aria-busy={busyAction === 'category' || undefined}
              onClick={batchUpdate}
            >
              {busyAction === 'category' ? <span className="btn-spinner" aria-hidden="true" /> : null}
              <span>更新栏目</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary admin-dock__btn"
              disabled={busy}
              aria-busy={busyAction === 'featured' || undefined}
              onClick={batchFeatured}
            >
              {busyAction === 'featured' ? <span className="btn-spinner" aria-hidden="true" /> : null}
              <span>设为精选</span>
            </button>
            <a className="btn btn-secondary admin-dock__btn" href={downloadHref}>
              下载原文
            </a>
            <button
              type="button"
              className="btn btn-secondary admin-dock__btn"
              onClick={clearSelection}
              disabled={busy}
            >
              取消
            </button>
          </div>
          <div className="admin-dock-spacer" aria-hidden="true" />
        </>
      )}
    </div>
  );
}
