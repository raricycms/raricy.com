'use client';

import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * 视觉心理学中心比（45%）：几何 50% 在人眼感知中会略显下坠，
 * 将加载动画落在可见区域高度约 45% 处可获得最自然的视觉平衡。
 */
export const OPTICAL_CENTER_RATIO = 0.45;

/** 读取顶栏高度及宿主正上方吸顶工具栏底边，算出无遮挡视口顶线。 */
export function getSafeViewportTop(hostEl: Element): number {
  const rawNav = getComputedStyle(document.documentElement)
    .getPropertyValue('--navbar-height')
    .trim();
  const navHeight = Number.parseFloat(rawNav) || 64;
  let safeTop = navHeight;

  const vh = window.innerHeight;
  const hostRect = hostEl.getBoundingClientRect();
  const checkStickyCandidate = (el: Element | null) => {
    if (!el) return;
    const style = getComputedStyle(el);
    if (style.position !== 'sticky' && style.position !== 'fixed') return;
    const r = el.getBoundingClientRect();
    // 只有水平方向确实覆盖在宿主列上方的吸顶条（如筛选条、窄屏顶部横向管理导航）才计入顶线；
    // 桌面端并排在左侧的竖排侧栏（.admin-sidebar）不与右侧内容列水平重叠，不能误算为顶线。
    const overlapsHorizontally = r.right > hostRect.left + 8 && r.left < hostRect.right - 8;
    if (
      overlapsHorizontally &&
      r.height > 0 &&
      r.bottom > safeTop &&
      r.top <= safeTop + 28 &&
      r.bottom < vh * 0.55
    ) {
      safeTop = Math.max(safeTop, r.bottom);
    }
  };

  // 1) 同级紧邻在宿主前面的吸顶条（如 .blog-filters / .notifications-toolbar-wrap / .admin-toolbar）
  checkStickyCandidate(hostEl.previousElementSibling);

  // 2) 窄屏管理端顶部横向吸顶侧栏（.admin-sidebar）
  const adminLayout = hostEl.closest('.admin-layout');
  if (adminLayout) {
    checkStickyCandidate(adminLayout.querySelector(':scope > .admin-sidebar'));
  }

  return safeTop;
}

/** 单次计算宿主元素在当前视口可见跨度内的 45% 心理学视觉中心 Y（相对宿主顶部，单位 px）。 */
export function computeOpticalCenterY(el: Element, spinnerSize = 56): number | null {
  const rect = el.getBoundingClientRect();
  if (rect.height <= 0) return null;

  const vh = window.innerHeight;
  const safeTop = getSafeViewportTop(el);
  const visTop = Math.max(rect.top, safeTop);
  let visBottom = Math.min(rect.bottom, vh);

  // 翻页期间底部选页栏原地稳停不移动，加载动画自动避让其顶部，落在上方纯净画布的 45% 光学中心。
  const pagerEl = el.querySelector(
    ':scope > .inline-pending-region__body > .pagination, :scope > .inline-pending-region__body > .admin-pager'
  );
  if (pagerEl) {
    const pagerRect = pagerEl.getBoundingClientRect();
    if (pagerRect.height > 0 && pagerRect.top < visBottom && pagerRect.top > visTop + spinnerSize + 28) {
      visBottom = Math.min(visBottom, pagerRect.top - 16);
    }
  }

  const visH = visBottom - visTop;

  const minPad = Math.min(spinnerSize / 2 + 16, rect.height / 2);

  let localY: number;
  if (visH <= 16) {
    localY = rect.height * OPTICAL_CENTER_RATIO;
  } else {
    const opticalViewportY = visTop + visH * OPTICAL_CENTER_RATIO;
    localY = opticalViewportY - rect.top;
  }

  const clamped = Math.max(minPad, Math.min(rect.height - minPad, localY));
  return Math.round(clamped * 2) / 2;
}

/**
 * 计算加载区域（hostEl）当前在视口内可见部分的心理学视觉中心 Y（相对 hostEl 顶部，单位 px）。
 * - 无论区域是 180px 短列表、640px 首屏流还是 3000px 滚到一半的长页，都精准落在可见区的 45% 处；
 * - 仅在 `active` 为 true 时挂载被动 scroll/resize 监听；退场期间冻结坐标防止淡出漂移。
 */
export function useOpticalCenter(
  hostRef: RefObject<HTMLElement | null>,
  active: boolean,
  spinnerSize = 56
): number | null {
  const [centerY, setCenterY] = useState<number | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (!active) return;

    const compute = () => {
      const el = hostRef.current;
      if (!el) return;
      const rounded = computeOpticalCenterY(el, spinnerSize);
      if (rounded === null) return;
      setCenterY((prev) => (prev === rounded ? prev : rounded));
    };

    compute();

    let rafId = 0;
    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        compute();
      });
    };

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && hostRef.current) {
      ro = new ResizeObserver(schedule);
      ro.observe(hostRef.current);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
    };
  }, [active, hostRef, spinnerSize]);

  return centerY;
}

/**
 * 为独立空区 block 加载器（如列表 Suspense fallback、/settings 首屏）计算自适应光学高度：
 * 使 `minHeight = 视口剩余高度`、`paddingBottom = 10% * minHeight`，
 * flex 居中后恰好落在可见空白区 `45%` 心理学视觉中心，与 `useOpticalCenter` 0.0px 同心对齐。
 */
export function computeBlockOpticalMetrics(el: Element): { minHeight: number; paddingBottom: number } {
  const rect = el.getBoundingClientRect();
  const safeTop = getSafeViewportTop(el);
  const visTop = Math.max(rect.top, safeTop);
  const availH = Math.max(220, Math.min(window.innerHeight - safeTop, Math.round(window.innerHeight - visTop)));
  // flex center with paddingBottom = (1 - 2 * ratio) * H places item center at ratio * H (45%).
  const paddingBottom = Math.round(availH * (1 - 2 * OPTICAL_CENTER_RATIO));
  return { minHeight: availH, paddingBottom };
}
