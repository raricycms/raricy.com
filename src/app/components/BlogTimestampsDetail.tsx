'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type TransitionEvent as ReactTransitionEvent,
} from 'react';
import { ChevronRight } from 'lucide-react';
import { MOTION_MS } from '@/lib/motion';

interface Props {
  summaryContent: ReactNode;
  panelContent: ReactNode;
}

type Phase = 'closed' | 'opening' | 'open' | 'closing';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 文章详情页的时间眉标交互壳（仅 detail 模式挂载，列表页保持纯服务端零 JS）。
 *
 * 保留原生 `<details>/<summary>` 语义与单元/E2E 契约，采用单舞台定心变形：
 * - 展开/收起时由实测宽高驱动整颗胶囊从中心对称伸缩（720ms），右侧 26px 箭头圆钮紧贴端帽顺滑随动；
 * - 摘要与完整时间两层内容在过渡期间锚定于内容区正中，严格「先淡出、留白、再淡入」零推挤零重影；
 * - 动画落定后释放行内宽高，恢复响应式自适应；点击空白、焦点离开或按 Escape 自动缩回。
 */
export default function BlogTimestampsDetail({ summaryContent, panelContent }: Props) {
  const [phase, setPhase] = useState<Phase>('closed');

  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const summaryInnerRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const fromSizeRef = useRef<{ w: number; h: number } | null>(null);

  const mountedOpen = phase !== 'closed';
  const isOpen = phase === 'opening' || phase === 'open';
  const isAnimating = phase === 'opening' || phase === 'closing';

  const clearPending = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const clearInlineSize = useCallback(() => {
    const el = detailsRef.current;
    if (!el) return;
    el.style.width = '';
    el.style.height = '';
  }, []);

  const captureCurrentSize = useCallback(() => {
    const el = detailsRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { w: rect.width, h: rect.height };
  }, []);

  const openCapsule = useCallback(() => {
    clearPending();
    if (prefersReducedMotion()) {
      clearInlineSize();
      setPhase('open');
      return;
    }
    fromSizeRef.current = captureCurrentSize();
    setPhase('opening');
  }, [clearPending, clearInlineSize, captureCurrentSize]);

  const closeCapsule = useCallback(
    (returnFocus = false) => {
      clearPending();
      if (returnFocus) summaryRef.current?.focus();
      if (prefersReducedMotion()) {
        clearInlineSize();
        setPhase('closed');
        return;
      }
      fromSizeRef.current = captureCurrentSize();
      setPhase('closing');
    },
    [clearPending, clearInlineSize, captureCurrentSize]
  );

  // 在首帧绘制前测量目标宽高，并从当前实测宽高平滑过渡到目标宽高。
  useLayoutEffect(() => {
    const el = detailsRef.current;
    if (!el || (phase !== 'opening' && phase !== 'closing')) return;

    const from = fromSizeRef.current;
    fromSizeRef.current = null;
    if (!from) {
      clearInlineSize();
      setPhase(phase === 'opening' ? 'open' : 'closed');
      return;
    }

    // 胶囊外壳固定 4px 内距 + 右侧 26px 圆钮 = 34px，内容舞台精确落在 inset: 4px 30px 4px 4px。
    const CHROME_W = 34;
    const CHROME_H = 8;
    const maxW = Math.max(120, el.parentElement?.clientWidth ?? window.innerWidth - 40);

    let targetW = from.w;
    let targetH = from.h;

    if (phase === 'opening') {
      const track = panelRef.current?.querySelector<HTMLElement>('.blog-timestamps__track');
      if (track) {
        const rect = track.getBoundingClientRect();
        targetW = Math.min(maxW, Math.ceil(rect.width) + CHROME_W);
        targetH = Math.max(34, Math.ceil(rect.height) + CHROME_H);
      }
    } else {
      const inner = summaryInnerRef.current;
      if (inner) {
        const rect = inner.getBoundingClientRect();
        targetW = Math.min(maxW, Math.ceil(rect.width) + CHROME_W);
        targetH = 34;
      }
    }

    // 先钉死起始尺寸（临时禁过渡避免首帧跳变），强制回流后再放开到目标尺寸。
    el.style.transition = 'none';
    el.style.width = `${from.w}px`;
    el.style.height = `${from.h}px`;
    void el.offsetWidth;
    el.style.transition = '';

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      el.style.width = `${targetW}px`;
      el.style.height = `${targetH}px`;
    });

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      clearInlineSize();
      setPhase((cur) => (cur === 'opening' ? 'open' : cur === 'closing' ? 'closed' : cur));
    }, MOTION_MS + 60);

    return () => {
      clearPending();
    };
  }, [phase, clearInlineSize, clearPending]);

  useEffect(() => clearPending, [clearPending]);

  useEffect(() => {
    if (!isOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!detailsRef.current?.contains(event.target as Node)) {
        closeCapsule(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeCapsule(true);
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, closeCapsule]);

  function handleSummaryClick(event: ReactMouseEvent<HTMLElement>) {
    // 由组件接管开关节奏，避免原生 <details> 瞬间移除 [open] 打断收起动画。
    event.preventDefault();
    if (isOpen) closeCapsule(false);
    else openCapsule();
  }

  function handleBlur(event: ReactFocusEvent<HTMLDetailsElement>) {
    // 焦点离开整颗胶囊（如按 Tab 跳走或点击他处）时自动缩回。
    if (!isOpen) return;
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      closeCapsule(false);
    }
  }

  function handleDetailsTransitionEnd(event: ReactTransitionEvent<HTMLDetailsElement>) {
    if (event.target !== event.currentTarget || event.propertyName !== 'width') return;
    clearPending();
    clearInlineSize();
    setPhase((cur) => (cur === 'opening' ? 'open' : cur === 'closing' ? 'closed' : cur));
  }

  const className = [
    'blog-timestamps__details',
    isOpen ? 'is-open' : '',
    isAnimating ? 'is-animating' : '',
    phase === 'opening' ? 'is-opening' : '',
    phase === 'closing' ? 'is-closing' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <details
      ref={detailsRef}
      className={className}
      open={mountedOpen}
      onBlur={handleBlur}
      onTransitionEnd={handleDetailsTransitionEnd}
    >
      <summary
        ref={summaryRef}
        className="blog-timestamps__summary"
        title="查看完整时间（北京时间）"
        aria-expanded={isOpen}
        onClick={handleSummaryClick}
      >
        <span className="blog-timestamps__summary-stage">
          <span ref={summaryInnerRef} className="blog-timestamps__summary-inner">
            {summaryContent}
          </span>
        </span>
        <span className="blog-timestamps__toggle-icon" aria-hidden="true">
          <ChevronRight className="blog-timestamps__chevron" size={14} strokeWidth={1.75} />
        </span>
      </summary>
      <div ref={panelRef} className="blog-timestamps__panel" tabIndex={-1}>
        {panelContent}
      </div>
    </details>
  );
}
