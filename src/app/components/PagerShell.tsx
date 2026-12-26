'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { subscribeNavigation } from './navigation-progress';

/**
 * 分页控制器外壳（高于卡片正文的控制层）：
 * - 翻页加载期间稳停原地、不随卡片横移或模糊，保持 100% 可点击打断重选；
 * - 收到 `scope === 'inline' && trigger === 'pager'` 时 0ms 乐观把激活态切至目标页码，
 *   让手眼即时确认命中，且支持加载中途改点其他页码连续切换；
 * - 以轻量 DOM 类同步替代重渲染，保持 `SitePager` / `AdminPager` 作为服务端组件零函数 prop 冲突。
 */
export default function PagerShell({
  className,
  ariaLabel = '分页',
  currentPage,
  activeClass,
  children,
}: {
  className: string;
  ariaLabel?: string;
  currentPage: number;
  activeClass: 'active' | 'is-active';
  children: ReactNode;
}) {
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const syncHighlight = (targetPage: number | null) => {
      const nav = navRef.current;
      if (!nav) return;
      const items = nav.querySelectorAll<HTMLElement>('[data-page]');
      items.forEach((el) => {
        const pageNum = Number.parseInt(el.dataset.page ?? '', 10);
        if (!Number.isFinite(pageNum)) return;
        const shouldActive = targetPage !== null ? pageNum === targetPage : pageNum === currentPage;
        el.classList.toggle(activeClass, shouldActive);
      });
      if (targetPage !== null) {
        nav.setAttribute('data-pager-pending', String(targetPage));
      } else {
        nav.removeAttribute('data-pager-pending');
      }
    };

    // 服务端新页码提交时确保高亮严格回归真实 currentPage。
    syncHighlight(null);

    return subscribeNavigation((ev) => {
      if (ev.active && ev.scope === 'inline' && ev.trigger === 'pager' && ev.targetPage !== null) {
        syncHighlight(ev.targetPage);
      } else if (!ev.active) {
        syncHighlight(null);
      }
    });
  }, [currentPage, activeClass]);

  return (
    <nav ref={navRef} className={className} aria-label={ariaLabel}>
      {children}
    </nav>
  );
}
