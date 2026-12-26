'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MOTION_MS } from '@/lib/motion';

/**
 * 为条件挂载型弹窗与浮层补齐对称出场动画：
 * - `requestClose()` 触发 `leaving = true`（CSS 同步设 `pointer-events: none` 立即归还下层交互），
 *   播完退场动画后再调用 `onClose()` 卸载节点；
 * - `prefers-reduced-motion: reduce` 下跳过延时直接关闭。
 */
export function useExitTransition(onClose: () => void, durationMs: number = MOTION_MS) {
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const requestClose = useCallback(() => {
    if (leavingRef.current) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onCloseRef.current();
      return;
    }
    leavingRef.current = true;
    setLeaving(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onCloseRef.current();
    }, durationMs);
  }, [durationMs]);

  return { leaving, requestClose };
}
