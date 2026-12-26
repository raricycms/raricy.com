'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import RaricyLoader from './RaricyLoader';
import { MOTION_MS } from '@/lib/motion';

// ─────────────────────────────────────────────────────────────────────────────
// PosterModal — 画报 / 收款码的预览与下载弹窗
//
// 图是**服务端渲染好的 PNG**（/api/poster/...），所以前端只有三件事：取图、预览、下载。
//
// 【为什么点开才取图】每次请求都会真的跑一遍 sharp 光栅化，还占生成配额
// （RULES.posterMinute）。页面一加载就取，等于每次看主页/看余额都白烧一次 CPU。
// 所以 <img> 只在弹窗打开时才挂进 DOM。
//
// 【失败态】提供重试和联系入口；部署诊断留在服务端日志中。
// ─────────────────────────────────────────────────────────────────────────────

export default function PosterModal({
  label,
  src,
  downloadName,
  title,
  hint,
  triggerClassName,
}: {
  /** 触发按钮的内容（可以带图标 span） */
  label: ReactNode;
  /** PNG 地址 */
  src: string;
  /** 下载时的文件名 */
  downloadName: string;
  /** 弹窗标题 */
  title: string;
  /** 弹窗底部的说明 */
  hint: string;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  function requestClose() {
    if (leaving) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setOpen(false);
      return;
    }
    setLeaving(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setLeaving(false);
      setOpen(false);
    }, MOTION_MS);
  }

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  // 每次打开都从头来一遍 —— 不然关掉再开会停在上一轮的 ready/failed
  useEffect(() => {
    if (!open) return;
    setLeaving(false);
    setState('loading');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => setOpen(true)}>
        {label}
      </button>

      {open && (
        <div className={`modal-overlay show${leaving ? ' is-leaving' : ''}`} onClick={requestClose}>
          <div className="modal-dialog poster-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-content">
              <div className="modal-header">
                <h3 className="modal-title">{title}</h3>
                <button
                  type="button"
                  className="poster-close"
                  onClick={requestClose}
                  aria-label="关闭"
                >
                  ×
                </button>
              </div>

              <div className="modal-body poster-body">
                <div className="poster-frame">
                  {/* 图要一直挂在 DOM 里：拿掉它就收不到 onLoad / onError。
                      display:none 的图片照样会加载、照样触发事件。 */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="poster-frame__img"
                    key={attempt}
                    src={src}
                    alt={title}
                    style={{ display: state === 'ready' ? 'block' : 'none' }}
                    onLoad={() => setState('ready')}
                    onError={() => setState('failed')}
                  />
                  {state === 'loading' && (
                    <RaricyLoader size={44} variant="compact" delayMs={0} label="正在生成…" showLabel />
                  )}
                  {state === 'failed' && (
                    <div className="poster-state" role="alert">
                      <p>生成失败，请重试。</p>
                      <button type="button" className="button button-secondary" onClick={() => { setState('loading'); setAttempt(value => value + 1); }}>重试</button>{' '}
                      <a className="button button-secondary" href="/contact">反馈问题</a>
                    </div>
                  )}
                </div>

                {state === 'ready' && (
                  <>
                    <div className="poster-actions">
                      <a
                        className="poster-actions__btn poster-actions__btn--primary"
                        href={src}
                        download={downloadName}
                      >
                        下载 PNG
                      </a>
                      <a
                        className="poster-actions__btn"
                        href={src}
                        target="_blank"
                        rel="noreferrer"
                      >
                        新标签打开
                      </a>
                    </div>
                    <p className="poster-hint">{hint}</p>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
