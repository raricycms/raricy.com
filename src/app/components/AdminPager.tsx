import Link from 'next/link';
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
import { pageWindow } from '@/lib/page-window';
import PagerShell from './PagerShell';

// 管理端分页 —— 一个组件，六个管理/公示页面共用；视觉与交互与 `SitePager` 完全对齐
//（L1 胶囊底座、窗口 ±2、常驻禁用态首末箭头、居中省略图标、原地稳停 + 0ms 乐观高亮）。
export default function AdminPager({
  page,
  pages,
  href,
}: {
  page: number;
  /** 总页数；<=1 时整块不渲染。 */
  pages: number;
  /** 第 n 页的地址（query 由调用方按各自参数拼）。 */
  href: (page: number) => string;
}) {
  if (pages <= 1) return null;

  return (
    <PagerShell className="admin-pager" ariaLabel="分页" currentPage={page} activeClass="is-active">
      {page > 1 ? (
        <Link
          className="admin-pager__link admin-pager__link--nav"
          href={href(page - 1)}
          scroll={false}
          data-pager-dir="prev"
          data-pager-target={page - 1}
          aria-label="上一页"
        >
          <ChevronLeft aria-hidden="true" size={16} />
        </Link>
      ) : (
        <span
          className="admin-pager__link admin-pager__link--nav is-disabled"
          aria-disabled="true"
          aria-label="上一页"
        >
          <ChevronLeft aria-hidden="true" size={16} />
        </span>
      )}

      {pageWindow(page, pages, 2).map((p, i) =>
        p === null ? (
          <span key={`gap-${i}`} className="admin-pager__gap" aria-hidden="true">
            <MoreHorizontal size={15} />
          </span>
        ) : p === page ? (
          <span
            key={p}
            data-page={p}
            className="admin-pager__link is-active numeric"
            aria-current="page"
          >
            {p}
          </span>
        ) : (
          <Link
            key={p}
            data-page={p}
            className="admin-pager__link numeric"
            href={href(p)}
            scroll={false}
            data-pager-dir={p > page ? 'next' : 'prev'}
            data-pager-target={p}
          >
            {p}
          </Link>
        )
      )}

      {page < pages ? (
        <Link
          className="admin-pager__link admin-pager__link--nav"
          href={href(page + 1)}
          scroll={false}
          data-pager-dir="next"
          data-pager-target={page + 1}
          aria-label="下一页"
        >
          <ChevronRight aria-hidden="true" size={16} />
        </Link>
      ) : (
        <span
          className="admin-pager__link admin-pager__link--nav is-disabled"
          aria-disabled="true"
          aria-label="下一页"
        >
          <ChevronRight aria-hidden="true" size={16} />
        </span>
      )}
    </PagerShell>
  );
}
