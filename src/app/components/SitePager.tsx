import Link from 'next/link';
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react';
import { pageWindow } from '@/lib/page-window';
import PagerShell from './PagerShell';
import SitePageJump from './SitePageJump';

/**
 * 站内分页 —— 博客 / 通知 / 对外目录 / 小鱼干流水 / 图床与音频床管理共用这一份。
 *
 * 【层级与交互口径】
 * - 与顶部筛选条、左侧栏同属高一级的列表控制器：翻页时稳停原地、0ms 乐观高亮目标页码
 *   并允许加载中途随时打断重选，仅上方内容正文区做无错峰水平推拉；
 * - 外层 L1 卡片底大胶囊底座（呼应顶部筛选条），页码走 `btn-tab` + 等宽数字；
 * - 页码窗口收紧为当前页 `±2`（首尾常驻、居中 `<MoreHorizontal />` 折叠），
 *   首末页保留禁用态 `<` / `>` 占位防横向跳动；
 * - 当前页仍保留 `<Link>`（维持 `tests/e2e/notifications.spec.ts` 选择器契约）。
 */
export default function SitePager({
  page,
  pages,
  href,
  jump = true,
}: {
  page: number;
  /** 总页数；<= 1 时整块不渲染（分页只在真的有多页时出现）。 */
  pages: number;
  /** 第 n 页的地址（相对或绝对都行，`Link` 都认）。 */
  href: (page: number) => string;
  /** 是否带「跳页」复合胶囊（默认带，与博客 / 通知一致）。 */
  jump?: boolean;
}) {
  if (pages <= 1) return null;

  return (
    <PagerShell className="pagination" ariaLabel="分页" currentPage={page} activeClass="active">
      <div className="pagination__pages">
        {page > 1 ? (
          <Link
            href={href(page - 1)}
            scroll={false}
            data-pager-dir="prev"
            data-pager-target={page - 1}
            className="page-link page-link--nav"
            aria-label="上一页"
          >
            <ChevronLeft aria-hidden="true" size={16} />
          </Link>
        ) : (
          <span
            className="page-link page-link--nav is-disabled"
            aria-disabled="true"
            aria-label="上一页"
          >
            <ChevronLeft aria-hidden="true" size={16} />
          </span>
        )}

        {pageWindow(page, pages, 2).map((p, i) =>
          p === null ? (
            <span key={`gap-${i}`} className="page-ellipsis" aria-hidden="true">
              <MoreHorizontal size={15} />
            </span>
          ) : (
            <Link
              key={p}
              href={href(p)}
              scroll={false}
              data-page={p}
              data-pager-dir={p > page ? 'next' : p < page ? 'prev' : undefined}
              data-pager-target={p !== page ? p : undefined}
              data-no-progress={p === page ? 'true' : undefined}
              className={`numeric page-link${p === page ? ' active' : ''}`}
              aria-current={p === page ? 'page' : undefined}
            >
              {p}
            </Link>
          )
        )}

        {page < pages ? (
          <Link
            href={href(page + 1)}
            scroll={false}
            data-pager-dir="next"
            data-pager-target={page + 1}
            className="page-link page-link--nav"
            aria-label="下一页"
          >
            <ChevronRight aria-hidden="true" size={16} />
          </Link>
        ) : (
          <span
            className="page-link page-link--nav is-disabled"
            aria-disabled="true"
            aria-label="下一页"
          >
            <ChevronRight aria-hidden="true" size={16} />
          </span>
        )}
      </div>

      {jump && <SitePageJump totalPages={pages} current={page} />}
    </PagerShell>
  );
}
