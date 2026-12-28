'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MOTION_MS } from '@/lib/motion';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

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
    if (prefersReducedMotion()) {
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

/**
 * 条件显示元素的对称退场保活（可随时打断重开）：
 * - `present: true` 立即挂载并进入显示态；
 * - `present: false` 进入 `leaving` 退场态，播完 `durationMs` 后彻底卸载（释放 DOM）；
 * - 退场中途 `present` 再次变为 `true` 时立即取消卸载，无闪烁续接。
 */
export function usePresence(present: boolean, durationMs: number = 200) {
  const [mounted, setMounted] = useState(present);
  const [leaving, setLeaving] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (present) {
      setMounted(true);
      setLeaving(false);
      return;
    }
    if (!mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      setLeaving(false);
      return;
    }
    setLeaving(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setMounted(false);
      setLeaving(false);
    }, durationMs);
  }, [present, mounted, durationMs]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    []
  );

  return { mounted, leaving };
}
