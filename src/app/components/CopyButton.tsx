'use client';

// 全站就地复制反馈原语（DESIGN.md §5.5）：
// 点击复制后原地切换 Copy → ✓（持续 1.5s 自动复位），成功时不刷全局 Toast；
// 仅在剪贴板完全不可用且 fallback 失败时提示错误 Toast。

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { showToast } from './toast';

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 浏览器拒权或非安全上下文，落到临时 textarea fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-999999px';
    ta.style.top = '-999999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function useCopyFeedback(resetMs = 1500) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copy = useCallback(
    async (text: string, errorMsg = '复制失败，请手动复制'): Promise<boolean> => {
      const ok = await copyToClipboard(text);
      if (ok) {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), resetMs);
      } else if (errorMsg) {
        showToast(errorMsg, 'error');
      }
      return ok;
    },
    [resetMs]
  );

  return { copied, copy };
}

export interface CopyButtonProps {
  text: string | (() => string);
  /** 不传 label 时渲染 50% 圆形纯图标钮（含 44px 隐形触控热区）。 */
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  tooltip?: string;
  className?: string;
  iconSize?: number;
  disabled?: boolean;
  onCopied?: () => void;
}

export default function CopyButton({
  text,
  label,
  copiedLabel = '已复制',
  ariaLabel = '复制',
  tooltip,
  className,
  iconSize = 15,
  disabled = false,
  onCopied,
}: CopyButtonProps) {
  const { copied, copy } = useCopyFeedback(1500);
  const isIconOnly = !label;

  async function handleClick() {
    if (disabled) return;
    const value = typeof text === 'function' ? text() : text;
    const ok = await copy(value);
    if (ok) onCopied?.();
  }

  return (
    <button
      type="button"
      className={`copy-btn${isIconOnly ? ' copy-btn--icon' : ''}${copied ? ' is-copied' : ''}${className ? ` ${className}` : ''}`}
      onClick={handleClick}
      disabled={disabled}
      aria-label={copied ? copiedLabel : ariaLabel}
      data-tooltip={tooltip ? (copied ? copiedLabel : tooltip) : undefined}
    >
      {copied ? (
        <Check size={iconSize} strokeWidth={2.2} aria-hidden="true" />
      ) : (
        <Copy size={iconSize} strokeWidth={1.75} aria-hidden="true" />
      )}
      {label ? <span>{copied ? copiedLabel : label}</span> : null}
    </button>
  );
}
