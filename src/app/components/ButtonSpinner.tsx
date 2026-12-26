'use client';

/**
 * 按钮内部单色细环（方案 A：currentColor）。
 * 专用于 14–16px 按钮行内提交态，在品牌实蓝 / 危险实红 / 浅底次级等任意胶囊按钮上保持高对比。
 */
export default function ButtonSpinner({ className }: { className?: string }) {
  return (
    <span
      className={className ? `btn-spinner ${className}` : 'btn-spinner'}
      aria-hidden="true"
    />
  );
}
