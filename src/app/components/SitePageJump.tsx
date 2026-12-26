'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { beginNavigation, type NavigationDirection } from './navigation-progress';

/**
 * 分页的「跳页」复合胶囊 —— 由 `SitePager` 渲染，页面里别再各写一份。
 *
 * 外观与顶部 `.search-field` 同源：整枚 `36px`（触屏 `40px`）L2 胶囊内嵌左侧纯数字输入
 * （占位 `输入页码`）与右侧 `30×30px` 同心正圆 `btn-primary` 向右小箭头钮（`ChevronRight`），
 * 焦点蓝光挂在整枚外壳 `:focus-within` 上；跳页保留全部查询参数并走 `inline + pager` 定向翻页。
 */
export default function SitePageJump({
  totalPages,
  current,
}: {
  totalPages: number;
  current: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');

  function jump() {
    const trimmed = value.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }
    let page = Number.parseInt(trimmed, 10);
    if (Number.isNaN(page) || page < 1) page = 1;
    if (page > totalPages) page = totalPages;
    setValue('');
    inputRef.current?.blur();
    if (page === current) return;

    const params = new URLSearchParams(searchParams.toString());
    params.set('page', String(page));
    const direction: NavigationDirection = page > current ? 'next' : 'prev';
    // 跳页永远属于当前页列表的局部翻页，严格走 inline + pager 协调，绝不拉起全屏毛玻璃。
    beginNavigation('inline', null, { trigger: 'pager', direction, targetPage: page });
    router.push(`?${params.toString()}`, { scroll: false });
  }

  return (
    <span className="page-jump">
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        placeholder="输入页码"
        aria-label={`输入页码跳转（共 ${totalPages} 页）`}
        className="page-input numeric"
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D+/g, ''))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            jump();
          }
        }}
      />
      <button
        type="button"
        onClick={jump}
        className="page-btn"
        aria-label="跳转到指定页码"
        title="跳转"
      >
        <ChevronRight aria-hidden="true" size={16} strokeWidth={2.1} />
      </button>
    </span>
  );
}
