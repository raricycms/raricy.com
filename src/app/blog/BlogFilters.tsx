'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** 筛选条位于右栏，常驻渐隐蒙版以视口两边为边界，随窗口或滚动条宽度变化同步更新。 */
export default function BlogFilters({ children }: { children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = host.current!;
    function measure() {
      element.style.setProperty('--filters-left', `${element.getBoundingClientRect().left}px`);
      element.style.setProperty('--filters-viewport', `${document.documentElement.clientWidth}px`);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(document.documentElement);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return <div ref={host} className="blog-filters" role="group" aria-label="文章筛选">{children}</div>;
}
