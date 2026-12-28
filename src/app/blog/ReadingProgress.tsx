'use client';

import { useEffect } from 'react';

// 博客详情页阅读进度条（页面顶部那条 .reading-progress）
//
// 【坐标必须同一套】进度 = 「文章已被阅读的竖直范围 / 文章总高」，分子分母都在**文档
// 坐标**里算：文章顶 = rect.top + scrollY，已读下沿 = scrollY + innerHeight。
// 旧实现把视口相对的 rect.top 与绝对坐标相减，代数上会在「可滚区间一半」就满格
// （长文中点即 100%）。判定「读完」= 文章底部对齐视窗底部 —— 此时分子恰为文章总高。
export default function ReadingProgress() {
  useEffect(() => {
    const target = document.querySelector<HTMLElement>('.reading-progress');
    if (!target) return;

    const article = document.querySelector<HTMLElement>('.blog-content-container');
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let current = 0;
    let goal = 0;
    let initialized = false;
    let raf = 0;
    let lastTick = 0;

    const paint = (pct: number) => {
      target.style.transform = `translate3d(${(pct - 100).toFixed(3)}%, 0, 0)`;
      target.style.opacity = pct > 0.05 ? '1' : '0';
    };

    const tick = (now: number) => {
      raf = 0;
      const dt = lastTick ? Math.min(0.05, (now - lastTick) / 1000) : 1 / 60;
      lastTick = now;
      // 18/s 指数阻尼：跟手沉稳且高刷丝滑，收敛后自动停帧零开销
      const alpha = 1 - Math.exp(-18 * dt);
      current += (goal - current) * alpha;
      if (Math.abs(goal - current) < 0.03) {
        current = goal;
        lastTick = 0;
        paint(current);
        return;
      }
      paint(current);
      raf = window.requestAnimationFrame(tick);
    };

    const update = () => {
      let percent = 0;
      if (article) {
        const rect = article.getBoundingClientRect();
        const articleTop = rect.top + window.scrollY;
        const readBottom = window.scrollY + window.innerHeight;
        const total = rect.height;
        if (total > 0) {
          percent = Math.min(Math.max((readBottom - articleTop) / total, 0), 1) * 100;
        }
      } else {
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        if (docHeight > 0) {
          percent = Math.min((window.scrollY / docHeight) * 100, 100);
        }
      }
      goal = percent;
      if (!initialized || reducedMotion?.matches) {
        initialized = true;
        current = goal;
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
        lastTick = 0;
        paint(current);
        return;
      }
      if (!raf) {
        lastTick = 0;
        raf = window.requestAnimationFrame(tick);
      }
    };

    // Worker 返回正文、媒体加载后，文章高度会在没有滚动事件时变化。
    const observer = new ResizeObserver(update);
    if (article) observer.observe(article);
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return null;
}