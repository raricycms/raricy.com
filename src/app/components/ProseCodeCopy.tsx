'use client';

// 正文代码块就地复制增强器（DESIGN.md §6.4）：
// 为 dangerouslySetInnerHTML 渲染出的文档 / 指南 / 评论 / 讨论 `<pre>` 代码块
// 在右上角挂载无边框就地 `Copy → ✓`（1.5s 自动复位）按钮，不刷全局 Toast。
// 通过外包 `.prose-code-wrap` 固定按钮在代码块右上角，避免横向滚动时跟随滚走。

import { useEffect, useRef } from 'react';
import { copyToClipboard } from './CopyButton';

const COPY_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

const CHECK_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

/**
 * 扫描容器内所有非 ReactiveMD 的 `<pre>` 代码块，外包 `.prose-code-wrap`
 * 并在右上角附加就地 `Copy → ✓` 按钮。幂等，可随 HTML 重渲染重复调用。
 */
export function attachCodeCopyButtons(root: ParentNode): () => void {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const pres = [...root.querySelectorAll<HTMLPreElement>('pre')];

  for (const pre of pres) {
    // ReactiveMD 的 `.md-code-block > pre` 自带复制按钮，跳过避免重复。
    if (pre.closest('.md-code-block')) continue;
    // 已经挂载过按钮的跳过。
    if (pre.parentElement?.classList.contains('prose-code-wrap')) continue;

    const parent = pre.parentNode;
    if (!parent) continue;

    const wrap = document.createElement('div');
    wrap.className = 'prose-code-wrap';
    parent.insertBefore(wrap, pre);
    wrap.appendChild(pre);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prose-code-copy';
    btn.setAttribute('aria-label', '复制代码');
    btn.setAttribute('data-tooltip', '复制代码');
    btn.innerHTML = COPY_SVG;

    let resetTimer: ReturnType<typeof setTimeout> | null = null;
    btn.addEventListener('click', async () => {
      const codeEl = pre.querySelector('code');
      const text = (codeEl ?? pre).textContent ?? '';
      const ok = await copyToClipboard(text);
      if (!ok) return;
      btn.classList.add('is-copied');
      btn.setAttribute('aria-label', '已复制');
      btn.setAttribute('data-tooltip', '已复制');
      btn.innerHTML = CHECK_SVG;
      if (resetTimer) {
        clearTimeout(resetTimer);
        timers.delete(resetTimer);
      }
      resetTimer = setTimeout(() => {
        btn.classList.remove('is-copied');
        btn.setAttribute('aria-label', '复制代码');
        btn.setAttribute('data-tooltip', '复制代码');
        btn.innerHTML = COPY_SVG;
        if (resetTimer) timers.delete(resetTimer);
        resetTimer = null;
      }, 1500);
      timers.add(resetTimer);
    });

    wrap.appendChild(btn);
  }

  return () => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
  };
}

/**
 * 承载可信静态文档 / 指南 HTML 的薄客户端容器。
 * 将 dangerouslySetInnerHTML 与 useEffect 增强收在同一组件内，确保先完成 SSR 水合再注入
 * 代码块复制按钮，彻底避免服务端/客户端树不一致告警。
 */
export function ProseHtml({
  as = 'div',
  className,
  html,
}: {
  as?: 'article' | 'div';
  className: string;
  html: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return attachCodeCopyButtons(el);
  }, [html]);

  if (as === 'article') {
    return (
      <article
        ref={ref as React.RefObject<HTMLElement>}
        className={className}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
