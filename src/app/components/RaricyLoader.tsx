'use client';

// 原彩零位移「空隙互补」Raricy Logo 加载动画（见 docs/logo-loader-demo.html 与 DESIGN.md §5.1）。
// - 三角形每拍顺滑反旋 -120°、方块微领先 0.08 拍顺旋 +90°，在对应角处降速至 ~35% 绝不停死；
// - 大蓝圆与珊瑚小圆按余弦错峰呼吸缩放，彼此呼应补足空隙，零位移、零弹跳；
// - 全站共享单调 wall-clock 相位（performance.now() / 1000），在跨页舞台层 ↔ loading.tsx
//   或列表就地层 ↔ Suspense 交接时保持 0° 角度连续，杜绝角度重置瞬移；
// - 非 inline 档（loading.tsx / Suspense / 弹窗）卸载前自动捕获当前视口坐标与透明度，
//   交由全局 RouteProgress 播完 280ms 原位连续相位淡出；
// - prefers-reduced-motion: reduce 下静止停在原 Logo 姿态。

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { emitLoaderExit, getNavigationState, wasOverlayVisibleRecently } from './navigation-progress';
import { computeBlockOpticalMetrics } from './useOpticalCenter';
import { RARICY_LOGO_GEOMETRY } from './RaricyLogo';

const TWO_PI = Math.PI * 2;
const PERIOD = 1.48;
const MOD_TRI = 0.65;
const MOD_SQ = 0.62;
const MIN_VISIBLE_FOR_EXIT_MS = 60;

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

function glideAngle(u: number, stepDeg: number, mod: number): number {
  return stepDeg * (u - (mod / TWO_PI) * Math.sin(TWO_PI * u));
}

export interface RaricyLoaderProps {
  /** SVG 边长（px），常用 24 / 40 / 56 / 64。 */
  size?: number;
  /** 排布档位：行内 / 紧凑内嵌（弹窗、面板）/ 区块居中 / 整页居中。 */
  variant?: 'inline' | 'compact' | 'block' | 'page';
  /** 防闪烁延迟（ms），默认 80ms；主动点击进入的页面/弹窗/筛选传 0 立即柔显。 */
  delayMs?: number;
  /** 无障碍读屏标签（以及 showLabel=true 时的可见文字）。 */
  label?: string;
  showLabel?: boolean;
  /** 为 true 时不做卸载残影淡出（由外部容器自身管理淡出时传 true）。 */
  disableExitGhost?: boolean;
  className?: string;
}

export default function RaricyLoader({
  size = 56,
  variant = 'block',
  delayMs = 80,
  label = '加载中',
  showLabel = false,
  disableExitGhost = false,
  className,
}: RaricyLoaderProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const blueRef = useRef<SVGCircleElement>(null);
  const coralRef = useRef<SVGCircleElement>(null);
  const sqRef = useRef<SVGRectElement>(null);
  const triRef = useRef<SVGPathElement>(null);
  const [blockMetrics, setBlockMetrics] = useState<{ minHeight: number; paddingBottom: number } | null>(null);

  // 独立区块加载（列表 Suspense / 空内容列）：挂载首帧前量取视口剩余空间，
  // 让加载动画落在 45% 心理学视觉中心，与 InlinePendingRegion 交接时 0.0px 同心。
  useIsomorphicLayoutEffect(() => {
    if (variant !== 'block') return;
    const measure = () => {
      const el = wrapRef.current;
      if (!el) return;
      const next = computeBlockOpticalMetrics(el);
      setBlockMetrics((prev) =>
        prev && prev.minHeight === next.minHeight && prev.paddingBottom === next.paddingBottom
          ? prev
          : next
      );
    };
    measure();
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, [variant]);

  useIsomorphicLayoutEffect(() => {
    const mountAt = performance.now();

    const applyFrame = (t: number) => {
      const u = t / PERIOD;
      const triDeg = glideAngle(u, -120, MOD_TRI);
      const sqDeg = glideAngle(u + 0.08, 90, MOD_SQ);
      const blueScale = 0.985 + 0.085 * Math.cos(TWO_PI * u);
      const coralScale = 0.995 - 0.165 * Math.cos(TWO_PI * (u - 0.04));

      blueRef.current?.setAttribute('transform', `scale(${blueScale.toFixed(4)})`);
      coralRef.current?.setAttribute('transform', `scale(${coralScale.toFixed(4)})`);
      sqRef.current?.setAttribute('transform', `rotate(${sqDeg.toFixed(2)})`);
      triRef.current?.setAttribute('transform', `rotate(${triDeg.toFixed(2)})`);
    };

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      applyFrame(0);
      return;
    }

    // 使用全局单调时钟作为连续相位：不同实例交接不会把角度重置回 0，且在首帧前同步落位。
    let rafId = 0;
    const tick = (now: number) => {
      applyFrame(now / 1000);
      rafId = requestAnimationFrame(tick);
    };

    applyFrame(performance.now() / 1000);
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (disableExitGhost || variant === 'inline') return;
      if (performance.now() - mountAt < MIN_VISIBLE_FOR_EXIT_MS) return;
      // 若新一轮跨页导航已开始，跳过残影淡出避免与新加载叠层。
      if (variant === 'page' && getNavigationState().active) return;

      const wrap = wrapRef.current;
      const svg = svgRef.current;
      if (!wrap || !svg) return;
      if (wrap.closest('.is-leaving, .is-closing')) return;

      const computedOpacity = parseFloat(getComputedStyle(wrap).opacity);
      if (!Number.isFinite(computedOpacity) || computedOpacity < 0.12) return;

      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;

      emitLoaderExit({
        left: rect.left,
        top: rect.top,
        size: Math.round(rect.width),
        fromOpacity: Math.min(1, Number(computedOpacity.toFixed(3))),
        aboveModal: Boolean(wrap.closest('.modal, .modal-overlay, dialog')),
      });
    };
  }, [disableExitGhost, variant]);

  const [handoff] = useState(
    () => (variant === 'page' || variant === 'block') && wasOverlayVisibleRecently()
  );

  const variantClass =
    variant === 'page'
      ? ' raricy-loader-wrap--page'
      : variant === 'block'
        ? ' raricy-loader-wrap--block'
        : variant === 'compact'
          ? ' raricy-loader-wrap--compact'
          : '';
  const immediateClass = handoff
    ? ' raricy-loader-wrap--handoff'
    : delayMs <= 0
      ? ' raricy-loader-wrap--immediate'
      : '';
  const style: CSSProperties | undefined = (() => {
    const s: CSSProperties & { '--loader-delay'?: string } = {};
    if (!handoff && delayMs > 0) {
      s['--loader-delay'] = `${delayMs}ms`;
    }
    if (variant === 'block' && blockMetrics) {
      s.minHeight = `${blockMetrics.minHeight}px`;
      s.paddingTop = 0;
      s.paddingBottom = `${blockMetrics.paddingBottom}px`;
    }
    return Object.keys(s).length > 0 ? s : undefined;
  })();

  return (
    <div
      ref={wrapRef}
      className={`raricy-loader-wrap${variantClass}${immediateClass}${className ? ` ${className}` : ''}`}
      style={style}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <svg
        ref={svgRef}
        className="raricy-loader"
        width={size}
        height={size}
        viewBox={RARICY_LOGO_GEOMETRY.viewBox}
        aria-hidden="true"
      >
        <g transform={`translate(${RARICY_LOGO_GEOMETRY.blue.cx}, ${RARICY_LOGO_GEOMETRY.blue.cy})`}>
          <circle ref={blueRef} className="raricy-loader__blue" cx="0" cy="0" r={RARICY_LOGO_GEOMETRY.blue.r} />
        </g>
        <g transform={`translate(${RARICY_LOGO_GEOMETRY.coral.cx}, ${RARICY_LOGO_GEOMETRY.coral.cy})`}>
          <circle ref={coralRef} className="raricy-loader__coral" cx="0" cy="0" r={RARICY_LOGO_GEOMETRY.coral.r} />
        </g>
        <g transform={`translate(${RARICY_LOGO_GEOMETRY.teal.cx}, ${RARICY_LOGO_GEOMETRY.teal.cy})`}>
          <rect
            ref={sqRef}
            className="raricy-loader__teal"
            x={-RARICY_LOGO_GEOMETRY.teal.size / 2}
            y={-RARICY_LOGO_GEOMETRY.teal.size / 2}
            width={RARICY_LOGO_GEOMETRY.teal.size}
            height={RARICY_LOGO_GEOMETRY.teal.size}
            rx={RARICY_LOGO_GEOMETRY.teal.rx}
          />
        </g>
        <g transform={`translate(${RARICY_LOGO_GEOMETRY.yellow.cx}, ${RARICY_LOGO_GEOMETRY.yellow.cy})`}>
          <path
            ref={triRef}
            className="raricy-loader__yellow"
            d={RARICY_LOGO_GEOMETRY.yellow.path}
          />
        </g>
      </svg>
      {showLabel ? <p className="raricy-loader__label">{label}</p> : null}
    </div>
  );
}
