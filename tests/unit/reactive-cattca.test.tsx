// @vitest-environment jsdom
// ─────────────────────────────────────────────────────────────────────────────
// reactive-cattca.test.tsx —— 正文 `<cattca>` 块的编译 / 写入闸门 / 静态形态。
//
// 三件容易静默坏掉的事：
//   · 没有 host schema 时标签会变成 fallback（页面显示源码），所以 schema 必须进共享选项；
//   · 少写 `</cattca>` 时编译器只给警告，写入闸门必须自己拦；
//   · 静态卡片 / 导出件不能把脚本源码贴给读者。
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { compileLocal, type LocalNode } from 'reactive-md';
import {
  CATTCA_TAG,
  REACTIVE_COMPILE_OPTIONS,
} from '@/lib/reactive/host-components';
import { detectReactiveSyntax } from '@/lib/reactive/detect-format';
import { findCattcaBlockProblem, validateContentForPublish } from '@/lib/reactive/publish';
import { readCattcaBlock, renderCattcaStatic } from '@/app/components/reactive/cattca-static';
import { CattcaBlockView } from '@/app/components/reactive/CattcaBlockView';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCRIPT = `</let hp = 100;/>
你在房间里。
</apply hp /> 点体力。`;

const SOURCE = `<cattca title="测试故事">\n${SCRIPT}\n</cattca>`;

function cattcaNode(source = SOURCE): LocalNode {
  const result = compileLocal(source, REACTIVE_COMPILE_OPTIONS);
  if (!result.ok) throw new Error('fixture compile failed: ' + result.diagnostics.map(d => d.code).join(','));
  const node = result.document.nodes.find((item) => item.type === 'hostComponent' && item.name === CATTCA_TAG);
  if (!node) throw new Error('fixture did not produce a cattca host component');
  return node;
}

describe('cattca 块的编译', () => {
  it('注册为容器 host component，正文进 rawBody 且不被 Markdown 改写', () => {
    const node = cattcaNode();
    expect(node.name).toBe(CATTCA_TAG);
    expect(node.hostForm).toBe('container');
    expect(node.attrs?.title).toBe('测试故事');
    const body = node.children?.find((child) => child.type === 'rawBody');
    expect(body?.value).toContain('</let hp = 100;/>');
    expect(body?.value).toContain('</apply hp />');
  });

  it('只有 cattca 的正文也算 reactive，不会被记成 markdown', () => {
    const detection = detectReactiveSyntax(SOURCE);
    expect(detection.valid).toBe(true);
    expect(detection.format).toBe('reactive');
    expect(detection.syntaxVersion).not.toBeNull();
    expect(detection.evidence).toContain('component:cattca');
  });

  it('raw body 上限放宽到正文上限（默认 100k 会挡住长故事）', () => {
    const long = `<cattca>\n${'字'.repeat(120_000)}\n</cattca>`;
    const result = compileLocal(long, REACTIVE_COMPILE_OPTIONS);
    expect(result.ok).toBe(true);
  });
});

describe('cattca 块的写入闸门', () => {
  it('完整块通过', async () => {
    const result = await validateContentForPublish({ content: SOURCE });
    expect(result.ok).toBe(true);
  });

  it('缺关闭标签被拒（编译器只给警告，闸门必须拦）', async () => {
    const result = await validateContentForPublish({ content: '<cattca>\n故事正文\n\n后记' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.codes).toContain('cattca.block');
  });

  it('空块被拒', async () => {
    const result = await validateContentForPublish({ content: '<cattca>\n\n</cattca>' });
    expect(result.ok).toBe(false);
  });

  it('代码围栏里展示的标签不算真块', async () => {
    const source = '示例：\n\n```html\n<cattca>\n故事\n</cattca>\n```\n';
    const result = await validateContentForPublish({ content: source });
    expect(result.ok).toBe(true);
    expect(findCattcaBlockProblem(source)).toBeNull();
  });

  it('块内再出现 <cattca> 行不制造第二个开块', () => {
    const source = '<cattca>\n<cattca>\n文本\n</cattca>';
    expect(findCattcaBlockProblem(source)).toBeNull();
  });
});

describe('cattca 块的静态形态', () => {
  it('卡片只出标题与说明，不回显脚本源码', async () => {
    const node = cattcaNode();
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement('div', null, renderCattcaStatic(node)));
    });
    try {
      expect(container.querySelector('[data-cattca-static]')).not.toBeNull();
      expect(container.textContent).toContain('互动小说');
      expect(container.textContent).toContain('测试故事');
      expect(container.innerHTML).not.toContain('</let');
      expect(container.innerHTML).not.toContain('</apply');
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('readCattcaBlock 对损坏节点给空脚本而不是抛错', () => {
    const broken: LocalNode = { type: 'hostComponent', id: 'x', name: CATTCA_TAG, attrs: {}, range: { start: 0, end: 0 } };
    expect(readCattcaBlock(broken)).toEqual({ title: null, script: '' });
  });
});

describe('cattca 块的宿主渲染分支', () => {
  async function renderBlock(mode: 'static' | 'interactive') {
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(CattcaBlockView, { node: cattcaNode(), mode }));
    });
    return { container, root };
  }

  it('static 首屏只出卡片，不渲染播放器', async () => {
    const { container, root } = await renderBlock('static');
    try {
      expect(container.querySelector('[data-cattca-static]')).not.toBeNull();
      expect(container.querySelector('.cattca-reader')).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('interactive 先出「开始阅读」闸门', async () => {
    const { container, root } = await renderBlock('interactive');
    try {
      const button = [...container.querySelectorAll('button')].find((item) => item.textContent === '开始阅读');
      expect(button).not.toBeUndefined();
      expect(container.querySelector('.cattca-reader')).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });
});
