'use client';

// 全局运行时异常兜底页：遵循 Raricy 无边框 L1 纸面（30px/20px）与方案 B 唯一实蓝重试按钮。

import { useEffect } from 'react';
import Link from 'next/link';
import { Home, RotateCcw } from 'lucide-react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="nf">
      <div className="nf__glow" aria-hidden="true" />
      <div className="nf__card" role="alert">
        <h1 className="nf__title">页面加载出错</h1>
        <div className="nf__divider" aria-hidden="true" />
        <p className="nf__msg">当前页面遇到意外异常，请尝试重新加载。</p>
        {error.digest ? (
          <p className="nf__hint numeric">错误编号：{error.digest}</p>
        ) : null}
        <div className="nf__actions">
          <button
            type="button"
            className="btn btn-primary-solid nf__btn-cta"
            onClick={() => reset()}
          >
            <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
            重试
          </button>
          <Link href="/" className="nf__btn nf__btn--ghost">
            <Home size={16} strokeWidth={1.75} aria-hidden="true" />
            返回首页
          </Link>
        </div>
      </div>
    </div>
  );
}
