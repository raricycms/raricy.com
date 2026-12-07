'use client';

// ─────────────────────────────────────────────────────────────────────────────
// CattcaBlockView.tsx — 正文里 `<cattca>` 块的宿主渲染器
//
// 三种形态：
//   · static / preview —— 只读卡片（SSR、无 JS、导出、编辑器预览），不加载引擎；
//   · interactive      —— 先出「开始阅读」闸门，点击后才动态加载 CattcaPlayer；
//   · 空块             —— 可见说明，不静默白屏。
//
// 安全边界：
//   · 脚本只交给 CattcaPlayer；这里不读、不回显、不 eval；
//   · 引擎预算收紧（步数 / 输出字符），防 `goto` 死循环与超长输出卡住读者；
//   · 播放器内部仍用 marked + DOMPurify 渲染输出，正文 HTML 不进 React 的原始 HTML。
// ─────────────────────────────────────────────────────────────────────────────

import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { LocalNode } from 'reactive-md';
import type { LocalRenderMode } from 'reactive-md/react';
import { CattcaStaticCard, readCattcaBlock } from './cattca-static';

/** 嵌入式播放器的运行预算：远大于现有故事（约 1,000 步），又能截住死循环。 */
const CATTCA_EMBED_MAX_STEPS = 20_000;
const CATTCA_EMBED_MAX_OUTPUT_CHARS = 500_000;

const CattcaPlayer = dynamic(() => import('@/app/components/CattcaPlayer'), {
  ssr: false,
  loading: () => (
    <div className="reactive-cattca__loading" role="status">
      正在载入互动小说引擎…
    </div>
  ),
});

export interface CattcaBlockViewProps {
  node: LocalNode;
  mode: LocalRenderMode;
  /** 编辑器预览：只读卡片，不加载引擎、不运行脚本。 */
  preview?: boolean;
}

export function CattcaBlockView({ node, mode, preview = false }: CattcaBlockViewProps) {
  const { title, script } = readCattcaBlock(node);
  const [started, setStarted] = useState(false);

  if (preview) {
    return <CattcaStaticCard title={title} note="编辑器预览不运行互动小说；发布后读者可开始阅读。" />;
  }

  // staticFirst 的首屏与无 JS 快照都落在这里；不能渲染播放器，否则 SSR 与导出会带一套空壳。
  if (mode === 'static') {
    return <CattcaStaticCard title={title} note="互动小说：开启 JavaScript 后可在这里阅读。" />;
  }

  if (!script.trim()) {
    return <CattcaStaticCard title={title} note="互动小说块内容为空，发布前请补上脚本正文。" />;
  }

  if (!started) {
    return (
      <div className="reactive-cattca reactive-cattca--gate">
        <div className="reactive-cattca__head">
          <span className="reactive-cattca__badge">互动小说</span>
          {title ? <span className="reactive-cattca__title">{title}</span> : null}
        </div>
        <p className="reactive-cattca__note">开始后在本页内阅读；选项与输入都只影响这个故事。</p>
        <button
          type="button"
          className="reactive-cattca__start"
          onClick={() => setStarted(true)}
        >
          开始阅读
        </button>
      </div>
    );
  }

  return (
    <div className="reactive-cattca reactive-cattca--player">
      <CattcaPlayer
        script={script}
        variant="embed"
        maxSteps={CATTCA_EMBED_MAX_STEPS}
        maxOutputChars={CATTCA_EMBED_MAX_OUTPUT_CHARS}
      />
    </div>
  );
}
