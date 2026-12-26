'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MOTION_MS } from '@/lib/motion';

/**
 * 轻量条件弹窗双向过渡壳（配合 `.modal-overlay.show` / `.is-leaving`）：
 * - 关闭瞬间立刻挂 `.is-leaving`（pointer-events: none 归还下层交互），
 *   并在 720ms 退场期内保活最后一份内容快照，防止受控数据置空导致卡片中途变白；
 * - 途中再次打开可无缝打断回升；prefers-reduced-motion: reduce 跳过延时直接关闭。
 */
export default function ModalOverlay({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const lastChildrenRef = useRef<ReactNode>(children);
  if (open && children) {
    lastChildrenRef.current = children;
  }

  useEffect(() => {
    if (open) {
      setMounted(true);
      setLeaving(false);
      return;
    }
    if (!mounted) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setMounted(false);
      return;
    }
    setLeaving(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setLeaving(false);
    }, MOTION_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  if (!mounted) return null;

  return (
    <div
      className={`modal-overlay show${leaving ? ' is-leaving' : ''}`}
      onClick={onClose}
    >
      {open ? children : lastChildrenRef.current}
    </div>
  );
}
