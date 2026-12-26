'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import RaricyLoader from './RaricyLoader';
import {
  markOverlayVisible,
  subscribeNavigation,
  type NavigationDirection,
  type NavigationTrigger,
} from './navigation-progress';
import {
  computeOpticalCenterY,
  getSafeViewportTop,
  useOpticalCenter,
} from './useOpticalCenter';

const PAGER_LOADER_DELAY_MS = 95;
const OVERLAY_LEAVE_MS = 210;
const PAGER_EXIT_MS = 210;
const ENTER_SETTLE_MS = 560;

type PendingMode = 'none' | 'blur' | 'pager-next' | 'pager-prev';
type OverlayState = 'hidden' | 'shown' | 'leaving';
type EnterState = 'next' | 'prev' | 'refresh' | null;

/**
 * 同页筛选 / 搜索 / 翻页的列表就地加载容器（严格区分「原地刷新」与「空间翻页」）：
 * - **筛选 / 搜索 / 排序（`trigger: 'default'`）**：保持原地原生高斯虚化 + 45% 光学中心 `RaricyLoader`；
 * - **翻页 / 跳页（`trigger: 'pager'`）**：不使用高斯模糊；底部选页栏作为高一级控制器原地稳停且
 *   全程可打断重选，仅正文卡片整块无错峰水平移出淡出；请求超过 95ms 时在纯净 L0 舞台淡入
 *   `RaricyLoader`，落地首帧绘制前静默归位至列表顶端（短列表 0px 不滚动）、实测透明度原位 0px
 *   柔隐淡出，再衔接新页卡片整块无错峰水平移入。
 */
export default function InlinePendingRegion({
  children,
  label = '加载列表中…',
  size = 56,
}: {
  children: ReactNode;
  label?: string;
  size?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  // 仅响应挂载后的同页 inline 导航；新挂载页面绝不继承上一次跨页或滞后 popstate 的陈旧 inline 状态。
  const [pendingMode, setPendingMode] = useState<PendingMode>('none');
  const [overlayState, setOverlayState] = useState<OverlayState>('hidden');
  const [enterState, setEnterState] = useState<EnterState>(null);
  const [enterDelayed, setEnterDelayed] = useState(false);
  const [suppressStagger, setSuppressStagger] = useState(false);
  const [frozenCenterY, setFrozenCenterY] = useState<number | null>(null);
  const [exitFromOpacity, setExitFromOpacity] = useState<number>(1);

  const overlayStateRef = useRef<OverlayState>(overlayState);
  overlayStateRef.current = overlayState;
  const loaderDelayTimerRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);
  const exitGhostTimerRef = useRef<number | null>(null);
  const exitGhostRootRef = useRef<HTMLDivElement | null>(null);
  const pagerSnapshotRef = useRef<{
    pagerClone: HTMLElement;
    pagerRect: { left: number; top: number; width: number; height: number };
    footerClone: HTMLElement | null;
    footerRect: { left: number; top: number; width: number; height: number } | null;
    scrollY: number;
  } | null>(null);
  const pendingMetaRef = useRef<{
    trigger: NavigationTrigger;
    direction: NavigationDirection;
    startSearch: string;
  } | null>(null);

  const liveCenterY = useOpticalCenter(hostRef, overlayState === 'shown', size);
  const liveCenterYRef = useRef<number | null>(liveCenterY);
  liveCenterYRef.current = liveCenterY;

  useEffect(() => {
    const clearTimer = (ref: { current: number | null }) => {
      if (ref.current !== null) {
        window.clearTimeout(ref.current);
        ref.current = null;
      }
    };

    const clearPagerExit = () => {
      clearTimer(exitGhostTimerRef);
      if (exitGhostRootRef.current) {
        exitGhostRootRef.current.remove();
        exitGhostRootRef.current = null;
      }
    };

    const findPagerEl = (el: HTMLElement): HTMLElement | null => {
      const inside = el.querySelector<HTMLElement>(
        ':scope > .inline-pending-region__body > .pagination, :scope > .inline-pending-region__body > .admin-pager'
      );
      if (inside) return inside;
      const sibling = el.nextElementSibling;
      if (sibling instanceof HTMLElement && (sibling.matches('.pagination') || sibling.matches('.admin-pager'))) {
        return sibling;
      }
      return null;
    };

    const sanitizeClone = (node: HTMLElement) => {
      node.removeAttribute('id');
      node.setAttribute('aria-hidden', 'true');
      node.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      node.querySelectorAll('a, button, input').forEach((el) => el.setAttribute('tabindex', '-1'));
    };

    const captureExitSnapshot = (targetPage: number | null) => {
      const hostEl = hostRef.current;
      if (!hostEl) {
        pagerSnapshotRef.current = null;
        return;
      }
      const pagerEl = findPagerEl(hostEl);
      if (!pagerEl) {
        pagerSnapshotRef.current = null;
        return;
      }
      const pr = pagerEl.getBoundingClientRect();
      if (pr.height <= 0 || pr.top >= window.innerHeight || pr.bottom <= 0) {
        pagerSnapshotRef.current = null;
        return;
      }
      const pagerClone = pagerEl.cloneNode(true) as HTMLElement;
      sanitizeClone(pagerClone);
      // 显式把乐观目标页码高亮同步到克隆体上，确保与实时点击反馈严格一致、零宽度跳变。
      if (targetPage !== null) {
        const activeClass = pagerClone.classList.contains('admin-pager') ? 'is-active' : 'active';
        pagerClone.querySelectorAll<HTMLElement>('[data-page]').forEach((el) => {
          const n = Number.parseInt(el.dataset.page ?? '', 10);
          if (Number.isFinite(n)) el.classList.toggle(activeClass, n === targetPage);
        });
      }

      const footerEl = document.querySelector<HTMLElement>('footer.site-footer');
      let footerClone: HTMLElement | null = null;
      let footerRect: { left: number; top: number; width: number; height: number } | null = null;
      if (footerEl) {
        const fr = footerEl.getBoundingClientRect();
        if (fr.height > 0 && fr.top < window.innerHeight && fr.bottom > 0) {
          footerClone = footerEl.cloneNode(true) as HTMLElement;
          sanitizeClone(footerClone);
          footerRect = { left: fr.left, top: fr.top, width: fr.width, height: fr.height };
        }
      }

      pagerSnapshotRef.current = {
        pagerClone,
        pagerRect: { left: pr.left, top: pr.top, width: pr.width, height: pr.height },
        footerClone,
        footerRect,
        scrollY: window.scrollY,
      };
    };

    return subscribeNavigation((ev) => {
      const nextActive = ev.active && ev.scope === 'inline';

      clearTimer(loaderDelayTimerRef);
      clearTimer(leaveTimerRef);

      if (nextActive) {
        clearTimer(enterTimerRef);
        clearPagerExit();
        const isPager = ev.trigger === 'pager';
        const nextMode: PendingMode = isPager
          ? ev.direction === 'prev'
            ? 'pager-prev'
            : 'pager-next'
          : 'blur';

        if (isPager) {
          // 翻页点击当下立即快照旧页选页栏（精确宽高与按钮组）及在屏底栏，
          // 防止新页提交改变页码窗口数量后选页栏离开瞬间突然变长/变短。
          captureExitSnapshot(ev.targetPage);
        } else {
          pagerSnapshotRef.current = null;
        }

        pendingMetaRef.current = {
          trigger: ev.trigger,
          direction: ev.direction,
          startSearch: window.location.search,
        };
        setPendingMode(nextMode);
        setSuppressStagger(true);
        setEnterState(null);
        setEnterDelayed(false);
        setFrozenCenterY(null);

        if (!isPager || overlayStateRef.current === 'shown') {
          // 筛选刷新即刻呈现加载动画；若翻页加载中途被用户改点打断且加载动画已在屏，则连续承接不闪断。
          markOverlayVisible();
          setOverlayState('shown');
        } else {
          // 翻页先让旧卡片从容滑出 ~95ms：极快响应直接丝滑翻页不闪加载图标，慢请求则优雅淡入纯净舞台。
          setOverlayState('hidden');
          loaderDelayTimerRef.current = window.setTimeout(() => {
            loaderDelayTimerRef.current = null;
            markOverlayVisible();
            setOverlayState('shown');
          }, PAGER_LOADER_DELAY_MS);
        }
        return;
      }

      const meta = pendingMetaRef.current;
      pendingMetaRef.current = null;
      const didSearchChange = Boolean(meta && window.location.search !== meta.startSearch);
      const reducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      setPendingMode('none');

      const hostEl = hostRef.current;
      const wasOverlayShown = overlayStateRef.current === 'shown';
      let capturedOpacity = 1;
      if (wasOverlayShown && overlayRef.current) {
        const parsed = Number.parseFloat(getComputedStyle(overlayRef.current).opacity);
        if (Number.isFinite(parsed)) {
          capturedOpacity = Math.max(0, Math.min(1, parsed));
        }
      }

      // 翻页落地：先记录加载动画在滚动前的屏幕坐标，再静默定位至列表顶端（短列表 0px 不滚动）：
      // - RaricyLoader 映射回同一屏幕像素，0px 零跳动原位柔隐淡出；
      // - 长列表归顶时，把点击当下快照的「旧选页栏 + 在屏底栏」作为刚体联动向下滑出屏幕底沿，
      //   宽度与间距 100% 锁定不跳变，彻底消除底栏一帧闪消与选页栏变长/变短。
      const exitSnap = pagerSnapshotRef.current;
      pagerSnapshotRef.current = null;

      if (didSearchChange && meta?.trigger === 'pager' && hostEl) {
        const prevRect = hostEl.getBoundingClientRect();
        const prevViewportY =
          liveCenterYRef.current !== null ? prevRect.top + liveCenterYRef.current : null;

        const safeTop = getSafeViewportTop(hostEl);
        const hostDocTop = prevRect.top + window.scrollY;
        const rawTarget = Math.max(0, Math.round(hostDocTop - safeTop - 16));
        const targetTop = rawTarget < 110 ? 0 : rawTarget;
        const preResetScrollY = window.scrollY;
        const didScroll = Math.abs(preResetScrollY - targetTop) > 20;
        if (didScroll) {
          window.scrollTo({ top: targetTop, behavior: 'instant' as ScrollBehavior });
        }

        if (didScroll && exitSnap && !reducedMotion) {
          clearPagerExit();
          const root = document.createElement('div');
          root.className = 'pager-exit-layer';
          root.setAttribute('aria-hidden', 'true');

          const rawDelta = exitSnap.scrollY - preResetScrollY;
          const scrollDelta = Math.abs(rawDelta) < 200 ? rawDelta : 0;
          const pagerTop = exitSnap.pagerRect.top + scrollDelta;

          const exitDist = Math.min(
            180,
            Math.max(108, Math.round(window.innerHeight - pagerTop + 24))
          );
          root.style.setProperty('--pager-exit-y', `${exitDist}px`);

          const { pagerClone, pagerRect, footerClone, footerRect } = exitSnap;
          pagerClone.classList.add('pager-exit-ghost');
          pagerClone.style.left = `${pagerRect.left.toFixed(2)}px`;
          pagerClone.style.top = `${pagerTop.toFixed(2)}px`;
          pagerClone.style.width = `${pagerRect.width.toFixed(2)}px`;
          pagerClone.style.height = `${pagerRect.height.toFixed(2)}px`;
          root.appendChild(pagerClone);

          if (footerClone && footerRect) {
            const footerTop = footerRect.top + scrollDelta;
            footerClone.classList.add('pager-exit-ghost', 'pager-exit-ghost--footer');
            footerClone.style.left = `${footerRect.left.toFixed(2)}px`;
            footerClone.style.top = `${footerTop.toFixed(2)}px`;
            footerClone.style.width = `${footerRect.width.toFixed(2)}px`;
            footerClone.style.height = `${footerRect.height.toFixed(2)}px`;
            root.appendChild(footerClone);
          }

          document.body.appendChild(root);
          exitGhostRootRef.current = root;
          exitGhostTimerRef.current = window.setTimeout(() => {
            clearPagerExit();
          }, PAGER_EXIT_MS);
        }

        if (wasOverlayShown) {
          const nextRect = hostEl.getBoundingClientRect();
          const minPad = Math.min(size / 2 + 16, nextRect.height / 2);
          const mappedCenter =
            prevViewportY !== null && nextRect.height > 0
              ? Math.round(
                  Math.max(minPad, Math.min(nextRect.height - minPad, prevViewportY - nextRect.top)) * 2
                ) / 2
              : computeOpticalCenterY(hostEl, size);
          if (mappedCenter !== null) {
            setFrozenCenterY(mappedCenter);
          }
        }
      }

      const willFadeOverlay = wasOverlayShown && capturedOpacity >= 0.04;

      if (didSearchChange && !reducedMotion) {
        clearTimer(enterTimerRef);
        const nextEnter: EnterState =
          meta?.trigger === 'pager'
            ? meta.direction === 'prev'
              ? 'prev'
              : 'next'
            : 'refresh';
        // 一旦进入同页翻页或刷新流程，持续压住单卡默认 .stagger-enter，
        // 避免入场类 560ms 后移除时把默认 .stagger-enter 重新触发一遍。
        setSuppressStagger(true);
        setEnterState(nextEnter);
        setEnterDelayed(meta?.trigger === 'pager' && willFadeOverlay);
        enterTimerRef.current = window.setTimeout(() => {
          setEnterState(null);
          setEnterDelayed(false);
          enterTimerRef.current = null;
        }, ENTER_SETTLE_MS);
      }

      if (wasOverlayShown) {
        markOverlayVisible();
        const bodyHasLoader = Boolean(
          hostEl?.querySelector('.inline-pending-region__body .raricy-loader-wrap')
        );
        if (reducedMotion || bodyHasLoader || !willFadeOverlay) {
          setOverlayState('hidden');
          setFrozenCenterY(null);
        } else {
          setExitFromOpacity(Number(capturedOpacity.toFixed(3)));
          setOverlayState('leaving');
          leaveTimerRef.current = window.setTimeout(() => {
            setOverlayState('hidden');
            setFrozenCenterY(null);
            leaveTimerRef.current = null;
          }, OVERLAY_LEAVE_MS);
        }
      } else {
        setOverlayState('hidden');
        setFrozenCenterY(null);
      }
    });
  }, [size]);

  useEffect(() => {
    return () => {
      if (loaderDelayTimerRef.current !== null) window.clearTimeout(loaderDelayTimerRef.current);
      if (leaveTimerRef.current !== null) window.clearTimeout(leaveTimerRef.current);
      if (enterTimerRef.current !== null) window.clearTimeout(enterTimerRef.current);
      if (exitGhostTimerRef.current !== null) window.clearTimeout(exitGhostTimerRef.current);
      if (exitGhostRootRef.current) {
        exitGhostRootRef.current.remove();
        exitGhostRootRef.current = null;
      }
      pagerSnapshotRef.current = null;
    };
  }, []);

  const effectiveCenterY =
    overlayState === 'leaving' && frozenCenterY !== null ? frozenCenterY : liveCenterY;
  const spinnerStyle =
    effectiveCenterY !== null
      ? ({ '--loader-center-y': `${effectiveCenterY}px` } as CSSProperties)
      : undefined;
  const overlayStyle =
    overlayState === 'leaving'
      ? ({ '--exit-from-opacity': exitFromOpacity } as CSSProperties)
      : undefined;

  const isBusy = pendingMode !== 'none';
  const regionClasses = [
    'inline-pending-region',
    pendingMode === 'blur' ? 'is-pending' : '',
    pendingMode === 'pager-next' ? 'is-pager-leaving is-pager-dir-next' : '',
    pendingMode === 'pager-prev' ? 'is-pager-leaving is-pager-dir-prev' : '',
    suppressStagger ? 'is-stagger-suppressed' : '',
    enterState ? `is-entering is-entering-${enterState}` : '',
    enterDelayed ? 'is-entering-after-loader' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={hostRef}
      className={regionClasses}
      data-inline-nav-scope="true"
      aria-busy={isBusy || undefined}
    >
      <div className="inline-pending-region__body">{children}</div>
      {overlayState !== 'hidden' ? (
        <div
          ref={overlayRef}
          className={`inline-pending-region__overlay${overlayState === 'leaving' ? ' is-leaving' : ''}`}
          style={overlayStyle}
        >
          <div className="inline-pending-region__spinner" style={spinnerStyle}>
            <RaricyLoader size={size} variant="inline" delayMs={0} disableExitGhost label={label} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
