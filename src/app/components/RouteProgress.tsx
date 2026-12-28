'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import RaricyLoader from './RaricyLoader';
import {
  beginNavigation,
  classifyNavigation,
  endNavigation,
  markOverlayVisible,
  subscribeLoaderExit,
  subscribeNavigation,
  type LoaderExitGhost,
  type NavigationDirection,
  type NavigationEvent,
} from './navigation-progress';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const STAGE_TAKEOVER_DELAY_MS = 90;
const STAGE_LEAVE_MS = 280;
const GHOST_LEAVE_MS = 280;
const SAFETY_TIMEOUT_MS = 12000;

type StageState = 'hidden' | 'shown' | 'leaving';

/**
 * 全站导航即时反馈宿主（严格按作用域边界工作）：
 * 1. 顶部 `2.5px` 品牌蓝进度条：响应所有 `global` / `subshell` / `inline` 站内导航（0ms）；
 * 2. 全屏毛玻璃舞台 `.route-stage-loader`：**仅在 `scope === 'global'`（跨顶层页面跳转）时触发**，
 *    绝对不接管同页翻页/筛选（`inline`）或共享子壳内切页（`subshell`）；
 * 3. 原位卸载淡出残影：承接页内 `<Suspense>` 与弹窗 `RaricyLoader` 卸载时的 280ms 连续相位淡出。
 */
export default function RouteProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const committedRouteRef = useRef({ pathname, search: searchKey ? `?${searchKey}` : '' });
  committedRouteRef.current = { pathname, search: searchKey ? `?${searchKey}` : '' };

  const [visible, setVisible] = useState(false);
  const [stageState, setStageState] = useState<StageState>('hidden');
  const [exitGhosts, setExitGhosts] = useState<LoaderExitGhost[]>([]);

  const progressWrapRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const activeTokenRef = useRef<number>(0);
  const stageStateRef = useRef<StageState>('hidden');
  stageStateRef.current = stageState;

  // 连续 60/120fps GPU 进度条状态（直接写 transform，零 React 重渲染与零重排）
  const visibleRef = useRef(false);
  const progressValRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const stageTimerRef = useRef<number | null>(null);
  const stageLeaveTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const ghostTimersRef = useRef<Map<number, number>>(new Map());

  const applyBarProgress = (value: number) => {
    const clamped = Math.max(0, Math.min(100, value));
    progressValRef.current = clamped;
    const bar = progressBarRef.current;
    if (bar) {
      bar.style.transform = `translate3d(${(clamped - 100).toFixed(3)}%, 0, 0)`;
    }
    const wrap = progressWrapRef.current;
    if (wrap) {
      wrap.setAttribute('aria-valuenow', String(Math.round(clamped)));
    }
  };

  const stopProgressRaf = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const clearTimers = () => {
    stopProgressRaf();
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }
    if (stageLeaveTimerRef.current !== null) {
      window.clearTimeout(stageLeaveTimerRef.current);
      stageLeaveTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  useEffect(() => {
    const isReducedMotion = () =>
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const handleEvent = (ev: NavigationEvent) => {
      if (ev.active) {
        clearTimers();
        activeTokenRef.current = ev.token;
        visibleRef.current = true;
        setVisible(true);
        setStageState('hidden');

        if (isReducedMotion()) {
          applyBarProgress(64);
        } else {
          // 从 0% 零瞬移起跑，以双指数 C∞ 连续曲线丝滑逼近 90%：
          // 起手灵敏响应（80ms 约 14.5%、200ms 约 30%），随后自然减速滑行、绝不卡顿停跳。
          applyBarProgress(0);
          const startAt = performance.now();
          const tickCrawl = (now: number) => {
            const t = Math.max(0, (now - startAt) / 1000);
            const next = 90 * (1 - 0.52 * Math.exp(-t / 0.24) - 0.48 * Math.exp(-t / 2.6));
            applyBarProgress(next);
            if (next < 89.8) {
              rafRef.current = window.requestAnimationFrame(tickCrawl);
            } else {
              rafRef.current = null;
            }
          };
          rafRef.current = window.requestAnimationFrame(tickCrawl);
        }

        // 严格边界：只有跨顶层页面的 global 跳转才允许拉起全屏毛玻璃舞台。
        if (ev.scope === 'global') {
          stageTimerRef.current = window.setTimeout(() => {
            if (activeTokenRef.current !== ev.token) return;
            setStageState('shown');
            markOverlayVisible();
          }, STAGE_TAKEOVER_DELAY_MS);
        }

        safetyTimerRef.current = window.setTimeout(() => {
          endNavigation(ev.token);
        }, SAFETY_TIMEOUT_MS);
      } else {
        clearTimers();

        if (stageStateRef.current === 'shown') {
          markOverlayVisible();
          if (isReducedMotion()) {
            setStageState('hidden');
          } else {
            setStageState('leaving');
            stageLeaveTimerRef.current = window.setTimeout(() => {
              setStageState('hidden');
            }, STAGE_LEAVE_MS);
          }
        } else {
          setStageState('hidden');
        }

        if (!visibleRef.current) return;

        const scheduleFadeOut = (holdMs: number) => {
          hideTimerRef.current = window.setTimeout(() => {
            visibleRef.current = false;
            setVisible(false);
            // 等 260ms 透明度完全淡出后再把滑块归位到 -100%，避免淡出中途肉眼可见回弹。
            resetTimerRef.current = window.setTimeout(() => {
              if (!visibleRef.current) applyBarProgress(0);
            }, 280);
          }, holdMs);
        };

        if (isReducedMotion()) {
          applyBarProgress(100);
          scheduleFadeOut(80);
        } else {
          // 从当前真实进度以平滑三次缓出顺滑扫至 100%，再轻停 40ms 柔和淡出。
          const from = progressValRef.current;
          const finishMs = from > 92 ? 140 : 230;
          const startAt = performance.now();
          const tickFinish = (now: number) => {
            const u = Math.min(1, (now - startAt) / finishMs);
            const eased = 1 - Math.pow(1 - u, 3);
            applyBarProgress(from + (100 - from) * eased);
            if (u < 1) {
              rafRef.current = window.requestAnimationFrame(tickFinish);
            } else {
              rafRef.current = null;
              scheduleFadeOut(40);
            }
          };
          rafRef.current = window.requestAnimationFrame(tickFinish);
        }
      }
    };

    const unsubscribe = subscribeNavigation(handleEvent);
    return () => {
      unsubscribe();
      clearTimers();
    };
  }, []);

  // 承接 Suspense / 弹窗内 RaricyLoader 卸载时的原位淡出残影。
  useEffect(() => {
    const timers = ghostTimersRef.current;
    const unsubscribe = subscribeLoaderExit((ghost) => {
      setExitGhosts((prev) => [...prev.slice(-2), ghost]);
      const timer = window.setTimeout(() => {
        timers.delete(ghost.id);
        setExitGhosts((prev) => prev.filter((item) => item.id !== ghost.id));
      }, GHOST_LEAVE_MS);
      timers.set(ghost.id, timer);
    });
    return () => {
      unsubscribe();
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // 路由地址或查询参数落地时在浏览器首帧绘制前同步收尾，避免旧虚化态与新卡片入场叠出一帧闪烁。
  useIsomorphicLayoutEffect(() => {
    endNavigation();
  }, [pathname, searchKey]);

  // 捕获站内 <a> 点击与浏览器前进/后退，按严格作用域分类分发。
  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      const nestedControl = target.closest('button, input, select, textarea, [data-no-progress]');
      if (nestedControl && nestedControl !== anchor && anchor.contains(nestedControl)) return;
      if (anchor.hasAttribute('download')) return;
      if (anchor.hasAttribute('data-no-progress')) return;
      if (anchor.target && anchor.target !== '_self') return;

      const rawHref = anchor.getAttribute('href');
      if (
        !rawHref ||
        rawHref.startsWith('#') ||
        rawHref.startsWith('mailto:') ||
        rawHref.startsWith('tel:') ||
        rawHref.startsWith('javascript:')
      ) {
        return;
      }

      let nextUrl: URL;
      let curUrl: URL;
      try {
        nextUrl = new URL(anchor.href, window.location.href);
        curUrl = new URL(window.location.href);
      } catch {
        return;
      }

      if (nextUrl.origin !== curUrl.origin) return;

      const decision = classifyNavigation(curUrl, nextUrl, anchor.dataset.navMode);
      if (!decision) return;
      const rawDir = anchor.dataset.pagerDir;
      const pagerDir: NavigationDirection = rawDir === 'next' || rawDir === 'prev' ? rawDir : null;
      const rawTarget = Number.parseInt(anchor.dataset.pagerTarget ?? '', 10);
      const targetPage = Number.isSafeInteger(rawTarget) && rawTarget >= 1 ? rawTarget : null;
      beginNavigation(
        decision.scope,
        decision.subShell,
        pagerDir ? { trigger: 'pager', direction: pagerDir, targetPage } : undefined
      );
    };

    const onPageShow = () => {
      endNavigation();
    };

    const onPopState = () => {
      const cur = committedRouteRef.current;
      let nextUrl: URL;
      let curUrl: URL;
      try {
        nextUrl = new URL(window.location.href);
        curUrl = new URL(`${cur.pathname}${cur.search}`, window.location.origin);
      } catch {
        endNavigation();
        return;
      }

      // 若 Next.js 已从路由缓存同步完成返回恢复，或本次仅为同页 hash 回退，直接收尾，
      // 绝不再滞后开启加载态（避免返回到 /blog 等列表页后永久卡在模糊 + RaricyLoader）。
      if (nextUrl.pathname === curUrl.pathname && nextUrl.search === curUrl.search) {
        endNavigation();
        return;
      }

      // 按真实起止路径严格分类作用域（跨页返回走 global 90ms 防闪，同页筛选/翻页返回才走 inline）。
      const decision = classifyNavigation(curUrl, nextUrl);
      if (!decision) {
        endNavigation();
        return;
      }
      beginNavigation(decision.scope, decision.subShell);
    };

    document.addEventListener('click', onDocumentClick, true);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('popstate', onPopState);
    return () => {
      document.removeEventListener('click', onDocumentClick, true);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  return (
    <>
      <div
        ref={progressWrapRef}
        className={`route-progress${visible ? ' is-visible' : ''}`}
        role="progressbar"
        aria-label="页面加载进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        aria-hidden={!visible}
      >
        <div ref={progressBarRef} className="route-progress__bar" />
      </div>

      {stageState !== 'hidden' ? (
        <div
          className={`route-stage-loader${stageState === 'leaving' ? ' is-leaving' : ''}`}
          aria-live="polite"
        >
          <RaricyLoader size={64} variant="inline" delayMs={0} disableExitGhost label="页面加载中…" />
        </div>
      ) : null}

      {exitGhosts.map((ghost) => (
        <div
          key={ghost.id}
          className={`loader-exit-ghost${ghost.aboveModal ? ' loader-exit-ghost--modal' : ''}`}
          style={
            {
              left: `${ghost.left}px`,
              top: `${ghost.top}px`,
              '--exit-from-opacity': ghost.fromOpacity,
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <RaricyLoader size={ghost.size} variant="inline" delayMs={0} disableExitGhost label="" />
        </div>
      ))}
    </>
  );
}
