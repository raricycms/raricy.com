'use client';

// 统一弹窗外壳（全站 720ms 升起 + 720ms 落回，遮罩 240ms 淡入淡出）。
// 职责：
//   - 受控开关的挂载/退场生命周期：关闭瞬间移除 .is-open（pointer-events: none 立即释放），
//     保留 DOM 720ms 播完落回后再卸载；途中再次打开可无缝打断回升。
//   - 维护全局 Escape 栈（多层弹窗仅关闭最顶层）与关闭后焦点归还触发元素。
//   - 统一渲染圆形无边框关闭钮（.btn-close）与无分割线三段布局。

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { MOTION_MS } from '@/lib/motion';

export interface ModalProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  maxWidth?: number;
  footer?: ReactNode;
  footerSplit?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
  showCloseButton?: boolean;
  /** 打开并进入可见态时自动聚焦的元素（防 visibility:hidden 阶段聚焦被浏览器忽略）。 */
  initialFocusRef?: RefObject<HTMLElement | null>;
  ariaLabel?: string;
  role?: 'dialog' | 'alertdialog';
  className?: string;
  dialogClassName?: string;
  contentClassName?: string;
  bodyClassName?: string;
  children: ReactNode;
}

const openModalStack: string[] = [];

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export default function Modal({
  id,
  open,
  onClose,
  title,
  size = 'md',
  maxWidth,
  footer,
  footerSplit = false,
  closeOnBackdrop = true,
  closeOnEsc = true,
  showCloseButton = true,
  initialFocusRef,
  ariaLabel,
  role = 'dialog',
  className,
  dialogClassName,
  contentClassName,
  bodyClassName,
  children,
}: ModalProps) {
  const modalId = useId();
  const titleId = useId();
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 控制挂载 / 720ms 升落退场与焦点归还
  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;

    if (open) {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      setMounted(true);
      if (prefersReducedMotion()) {
        setVisible(true);
      } else {
        raf1 = requestAnimationFrame(() => {
          raf2 = requestAnimationFrame(() => {
            setVisible(true);
          });
        });
      }
    } else {
      setVisible(false);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus({ preventScroll: true });
      }
      if (mounted) {
        const delay = prefersReducedMotion() ? 0 : MOTION_MS;
        closeTimer = setTimeout(() => {
          setMounted(false);
        }, delay);
      }
    }

    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, [open, mounted]);

  // 可见帧自动聚焦目标元素（确保 .modal.is-open 已经把 visibility 切为 visible）
  useEffect(() => {
    if (!visible || !initialFocusRef?.current) return;
    const id = requestAnimationFrame(() => {
      initialFocusRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [visible, initialFocusRef]);

  // Escape 栈：嵌套弹窗仅关闭最顶层
  useEffect(() => {
    if (!open) return;
    openModalStack.push(modalId);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!closeOnEsc || e.key !== 'Escape') return;
      if (openModalStack[openModalStack.length - 1] !== modalId) return;
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      const idx = openModalStack.lastIndexOf(modalId);
      if (idx >= 0) openModalStack.splice(idx, 1);
    };
  }, [open, closeOnEsc, modalId]);

  if (!mounted || typeof document === 'undefined') return null;

  const sizeClass = size === 'sm' ? ' modal--sm' : size === 'lg' ? ' modal--lg' : '';
  const rootClass = `modal${sizeClass}${visible ? ' is-open' : ''}${className ? ` ${className}` : ''}`;

  return createPortal(
    <div
      id={id}
      className={rootClass}
      role={role}
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel : undefined}
      aria-hidden={!visible}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`modal-dialog${dialogClassName ? ` ${dialogClassName}` : ''}`}
        style={maxWidth ? { maxWidth: `${maxWidth}px` } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`modal-content${contentClassName ? ` ${contentClassName}` : ''}`}>
          {(title || showCloseButton) && (
            <div className="modal-header">
              {title ? (
                <h3 className="modal-title" id={titleId}>
                  {title}
                </h3>
              ) : (
                <span />
              )}
              {showCloseButton && (
                <button
                  type="button"
                  className="btn-close"
                  aria-label="关闭"
                  onClick={onClose}
                />
              )}
            </div>
          )}
          <div className={`modal-body${bodyClassName ? ` ${bodyClassName}` : ''}`}>{children}</div>
          {footer ? (
            <div className={`modal-footer${footerSplit ? ' modal-footer--split' : ''}`}>
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
