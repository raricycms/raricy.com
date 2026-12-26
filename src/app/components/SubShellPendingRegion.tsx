'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import RaricyLoader from './RaricyLoader';
import {
  getNavigationState,
  markOverlayVisible,
  subscribeNavigation,
  type SubShellId,
} from './navigation-progress';
import { useOpticalCenter } from './useOpticalCenter';

const SUBSHELL_DELAY_MS = 90;
const SUBSHELL_LEAVE_MS = 260;

type OverlayState = 'hidden' | 'shown' | 'leaving';

/**
 * 共享子壳内容区加载容器（严格局限在子壳内容列内部，绝不遮挡侧栏、页眉或顶部导航标签）：
 * - 对内容本体施加原地高斯虚化（不盖带硬边的矩形毛玻璃补丁），边缘自然融入页底；
 * - 将 RaricyLoader 精准悬停在子壳可见内容列的 45% 心理学视觉中心。
 */
export default function SubShellPendingRegion({
  subShell,
  children,
  label = '加载内容…',
  size = 56,
}: {
  subShell: SubShellId;
  children: ReactNode;
  label?: string;
  size?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [overlayState, setOverlayState] = useState<OverlayState>('hidden');
  const stateRef = useRef<OverlayState>('hidden');
  stateRef.current = overlayState;
  const delayTimerRef = useRef<number | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const centerY = useOpticalCenter(hostRef, overlayState === 'shown', size);

  useEffect(() => {
    const clearTimers = () => {
      if (delayTimerRef.current !== null) {
        window.clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
      if (leaveTimerRef.current !== null) {
        window.clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    };

    const handle = (ev: ReturnType<typeof getNavigationState>) => {
      const mine = ev.active && ev.scope === 'subshell' && ev.subShell === subShell;
      clearTimers();
      if (mine) {
        delayTimerRef.current = window.setTimeout(() => {
          markOverlayVisible();
          setOverlayState('shown');
        }, SUBSHELL_DELAY_MS);
      } else if (stateRef.current === 'shown') {
        const reduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) {
          setOverlayState('hidden');
        } else {
          setOverlayState('leaving');
          leaveTimerRef.current = window.setTimeout(() => {
            setOverlayState('hidden');
          }, SUBSHELL_LEAVE_MS);
        }
      } else {
        setOverlayState('hidden');
      }
    };

    const unsub = subscribeNavigation(handle);
    return () => {
      unsub();
      clearTimers();
    };
  }, [subShell]);

  const spinnerStyle =
    centerY !== null
      ? ({ '--loader-center-y': `${centerY}px` } as CSSProperties)
      : undefined;

  return (
    <div
      ref={hostRef}
      className={`subshell-pending-region${overlayState === 'shown' ? ' is-pending' : ''}`}
      aria-busy={overlayState === 'shown' || undefined}
    >
      <div className="subshell-pending-region__body">{children}</div>
      {overlayState !== 'hidden' ? (
        <div
          className={`subshell-pending-region__overlay${overlayState === 'leaving' ? ' is-leaving' : ''}`}
          aria-live="polite"
        >
          <div className="subshell-pending-region__spinner" style={spinnerStyle}>
            <RaricyLoader size={size} variant="inline" delayMs={0} disableExitGhost label={label} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
