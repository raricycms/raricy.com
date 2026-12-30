// 站点主矢量 Logo —— 与 public/static/img/favicon.svg、RaricyLoader 及 poster.ts 共用同一套
// 512×512 居中几何，四色直接绑定 _root.scss 的 --logo-* 令牌（大圆蓝 = --color-brand-primary），
// 随 <html data-theme="light|dark"> 与首页 1100ms 日落月升无缝变色。

export const RARICY_LOGO_GEOMETRY = {
  viewBox: '0 0 512 512',
  blue: { cx: 182.5, cy: 178.5, r: 118 },
  coral: { cx: 390.5, cy: 115, r: 57 },
  teal: { cx: 184.5, cy: 395.5, size: 117, rx: 10 },
  yellow: {
    cx: 354.65,
    cy: 309.55,
    /** 以三角形质心 (0, 0) 为原点的等边圆角三角路径，供静态 Logo 与 RaricyLoader 旋转共用。 */
    path: 'M 6 -89.61 L 80.60 39.61 Q 86.60 50 74.60 50 L -74.60 50 Q -86.60 50 -80.60 39.61 L -6 -89.61 Q 0 -100 6 -89.61 Z',
  },
} as const;

export interface RaricyLogoProps {
  size?: number;
  className?: string;
  decorative?: boolean;
  label?: string;
}

export default function RaricyLogo({
  size = 30,
  className,
  decorative = true,
  label = 'Raricy 聪明山',
}: RaricyLogoProps) {
  const { blue, coral, teal, yellow } = RARICY_LOGO_GEOMETRY;
  const halfTeal = teal.size / 2;

  return (
    <svg
      className={`raricy-logo${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox={RARICY_LOGO_GEOMETRY.viewBox}
      aria-hidden={decorative ? 'true' : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
    >
      <circle
        className="raricy-logo__part raricy-logo__blue"
        cx={blue.cx}
        cy={blue.cy}
        r={blue.r}
      />
      <circle
        className="raricy-logo__part raricy-logo__coral"
        cx={coral.cx}
        cy={coral.cy}
        r={coral.r}
      />
      <rect
        className="raricy-logo__part raricy-logo__teal"
        x={teal.cx - halfTeal}
        y={teal.cy - halfTeal}
        width={teal.size}
        height={teal.size}
        rx={teal.rx}
      />
      <path
        className="raricy-logo__part raricy-logo__yellow"
        transform={`translate(${yellow.cx}, ${yellow.cy})`}
        d={yellow.path}
      />
    </svg>
  );
}
