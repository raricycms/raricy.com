'use client';

// 原彩零位移「空隙互补」Raricy Logo 加载动画（见 docs/logo-loader-demo.html 与 DESIGN.md §6.1）。
// - 三角形每拍顺滑反旋 -120°、方块微领先 0.08 拍顺旋 +90°，在对应角处降速至 ~35% 绝不停死；
// - 大蓝圆与珊瑚小圆按余弦错峰呼吸缩放，彼此呼应补足空隙，零位移、零弹跳；
// - 默认 200ms 延迟防快响应闪烁；prefers-reduced-motion: reduce 下静止停在原 Logo 姿态。

import { useEffect, useRef, type CSSProperties } from 'react';

const TWO_PI = Math.PI * 2;
const PERIOD = 1.48;
const MOD_TRI = 0.65;
const MOD_SQ = 0.62;

function glideAngle(u: number, stepDeg: number, mod: number): number {
  return stepDeg * (u - (mod / TWO_PI) * Math.sin(TWO_PI * u));
}

export interface RaricyLoaderProps {
  /** SVG 边长（px），常用 24 / 40 / 56 / 64 / 72。 */
  size?: number;
  /** 排布档位：行内 / 区块居中 / 整页居中。 */
  variant?: 'inline' | 'block' | 'page';
  /** 防闪烁延迟（ms），默认 200ms；传 0 时立即显现。 */
  delayMs?: number;
  /** 无障碍读屏标签（以及 showLabel=true 时的可见文字）。 */
  label?: string;
  showLabel?: boolean;
  className?: string;
}

export default function RaricyLoader({
  size = 56,
  variant = 'block',
  delayMs = 200,
  label = '加载中',
  showLabel = false,
  className,
}: RaricyLoaderProps) {
  const blueRef = useRef<SVGCircleElement>(null);
  const coralRef = useRef<SVGCircleElement>(null);
  const sqRef = useRef<SVGRectElement>(null);
  const triRef = useRef<SVGPathElement>(null);

  useEffect(() => {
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

    let simTime = 0;
    let lastNow = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      simTime += dt;
      applyFrame(simTime);
      rafId = requestAnimationFrame(tick);
    };

    applyFrame(0);
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const variantClass =
    variant === 'page'
      ? ' raricy-loader-wrap--page'
      : variant === 'block'
        ? ' raricy-loader-wrap--block'
        : '';
  const immediateClass = delayMs <= 0 ? ' raricy-loader-wrap--immediate' : '';
  const style =
    delayMs > 0
      ? ({ '--loader-delay': `${delayMs}ms` } as CSSProperties)
      : undefined;

  return (
    <div
      className={`raricy-loader-wrap${variantClass}${immediateClass}${className ? ` ${className}` : ''}`}
      style={style}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <svg
        className="raricy-loader"
        width={size}
        height={size}
        viewBox="0 0 512 512"
        aria-hidden="true"
      >
        <g transform="translate(174.5, 187.5)">
          <circle ref={blueRef} className="raricy-loader__blue" cx="0" cy="0" r="118" />
        </g>
        <g transform="translate(382.5, 124)">
          <circle ref={coralRef} className="raricy-loader__coral" cx="0" cy="0" r="57" />
        </g>
        <g transform="translate(176.5, 404.5)">
          <rect ref={sqRef} className="raricy-loader__teal" x="-58.5" y="-58.5" width="117" height="117" rx="10" />
        </g>
        <g transform="translate(346.65, 318.55)">
          <path
            ref={triRef}
            className="raricy-loader__yellow"
            d="M 6 -89.61 L 80.60 39.61 Q 86.60 50 74.60 50 L -74.60 50 Q -86.60 50 -80.60 39.61 L -6 -89.61 Q 0 -100 6 -89.61 Z"
          />
        </g>
      </svg>
      {showLabel ? <p className="raricy-loader__label">{label}</p> : null}
    </div>
  );
}
