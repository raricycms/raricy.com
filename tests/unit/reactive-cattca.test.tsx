// @vitest-environment jsdom
// ─────────────────────────────────────────────────────────────────────────────
// reactive-cattca.test.tsx —— 正文 `<cattca>` 块（RMD-Market 组件包）
//
// 覆盖四件容易静默坏掉的事：
//   · 清单与渲染宿主必须是同一份 config（否则渲染器拒绝编译产物）；
//   · 编译结果是 SDK 容器组件，raw body 原样保存、不按 Markdown 改写；
//   · 引擎行为（选项 / 输入 / 表达式沙箱 / 步数预算）来自上游实现；
//   · 写入闸门拒绝缺关闭标签 / 空块，静态与交互渲染都不回显脚本源码。
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { compileLocal, type LocalNode } from 'reactive-md';
import {
  CATTCA_TAG,
  REACTIVE_COMPILE_OPTIONS,
  REACTIVE_CONFIG,
} from '@/lib/reactive/host-components';
import { REACTIVE_HOST } from '@/app/components/reactive/reactive-host';
import CompiledDocumentView from '@/app/components/reactive/CompiledDocumentView';
import { detectReactiveSyntax } from '@/lib/reactive/detect-format';
import { findCattcaBlockProblem, validateContentForPublish } from '@/lib/reactive/publish';
import {
  chooseCattca,
  compileCattca,
  evaluateCattcaExpression,
  startCattca,
  submitCattcaText,
} from '@/lib/reactive/cattca-package';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SCRIPT = `</let hp = 100;/>
你在房间里。
</apply hp /> 点体力。`;

const SOURCE = `<cattca label="测试故事">\n${SCRIPT}\n</cattca>`;

const outputTexts = (state: ReturnType<typeof startCattca>): string[] =>
  state.output.map((entry) => entry.text);

function cattcaNode(source = SOURCE): LocalNode {
  const result = compileLocal(source, REACTIVE_COMPILE_OPTIONS);
  if (!result.ok) throw new Error('fixture compile failed: ' + result.diagnostics.map(d => d.code).join(','));
  const node = result.document.nodes.find((item) => item.type === 'hostComponent' && item.name === CATTCA_TAG);
  if (!node) throw new Error('fixture did not produce a cattca host component');
  return node;
}

async function renderDocument(source: string, mode: 'interactive' | 'static' = 'interactive') {
  const result = compileLocal(source, REACTIVE_COMPILE_OPTIONS);
  if (!result.ok) throw new Error('fixture compile failed: ' + result.diagnostics.map(d => d.code).join(','));
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(CompiledDocumentView, {
      document: result.document,
      reactConfig: REACTIVE_HOST.reactConfig,
      hostData: {},
      mode,
    }));
  });
  return { container, root };
}

async function unmount(root: ReturnType<typeof createRoot>, container: HTMLElement) {
  await act(async () => root.unmount());
  container.remove();
}

describe('cattca 组件包接线', () => {
  it('编译清单与 React 宿主使用同一个 config.key', () => {
    expect(REACTIVE_CONFIG.key).toBe(REACTIVE_HOST.config.key);
  });

  it('清单声明为 raw-body 容器', () => {
    const node = cattcaNode();
    expect(node.name).toBe(CATTCA_TAG);
    expect(node.hostForm).toBe('container');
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

describe('cattca 引擎（上游行为）', () => {
  it('文本与 apply 按顺序进正文', () => {
    const state = startCattca(compileCattca('你好</apply 1 + 2/>'));
    expect(outputTexts(state)).toEqual(['你好', '3']);
    expect(state.finished).toBe(true);
  });

  it('let / set 按数值语义计算', () => {
    const state = startCattca(compileCattca('</let a = 1; set a = a + 2; apply a/>'));
    expect(outputTexts(state)).toEqual(['3']);
  });

  it('label / goto / if 实现计数循环', () => {
    const state = startCattca(compileCattca(
      '</let n = 0; label loop; set n = n + 1; if n > 2 -> goto done; apply n; goto loop; label done; apply "done";/>',
    ));
    expect(outputTexts(state)).toEqual(['1', '2', 'done']);
    expect(state.error).toBeNull();
  });

  it('input case 暂停、记录选择并跳转', () => {
    const source = '开始'
      + '</input case 选择: \'A\' -> goto a: \'B\' -> goto b;/>'
      + '</label a/>A 结局</exit/>'
      + '</label b/>B 结局</exit/>';
    const program = compileCattca(source);
    const started = startCattca(program);
    expect(started.pending?.kind).toBe('choice');
    const chosen = chooseCattca(program, started, 0);
    expect(chosen.variables['选择']).toBe('A');
    expect(outputTexts(chosen).join('\n')).toMatch(/A 结局/);
    expect(chosen.finished).toBe(true);
  });

  it('input text 暂停并接受输入', () => {
    const program = compileCattca('</let name; input text name;/>你好，</apply name;/>');
    const started = startCattca(program);
    expect(started.pending?.kind).toBe('text');
    const resumed = submitCattcaText(program, started, '小明');
    expect(outputTexts(resumed)).toEqual(['你好，', '小明']);
    expect(resumed.variables.name).toBe('小明');
  });

  it('表达式只暴露白名单 Math，不能访问全局对象', () => {
    expect(evaluateCattcaExpression('1 + 2 * 3')).toBe(7);
    expect(evaluateCattcaExpression('"a" + 1')).toBe('a1');
    expect(evaluateCattcaExpression('true ? 1 : 2')).toBe(1);
    expect(evaluateCattcaExpression('Math.max(3, 7)')).toBe(7);
    expect(() => evaluateCattcaExpression('Math.random()')).toThrow(/不支持/);
    expect(() => evaluateCattcaExpression('window')).toThrow(/未声明变量/);
  });

  it('无解表达式按源码显示', () => {
    const state = startCattca(compileCattca('</apply 你好世界/>'));
    expect(outputTexts(state)).toEqual(['你好世界']);
  });

  it('死循环在步数预算处停下', () => {
    const state = startCattca(compileCattca('</label loop; goto loop;/>'));
    expect(state.error ?? '').toMatch(/步数/);
    expect(state.finished).toBe(true);
  });
});

describe('cattca 块的交互渲染', () => {
  const CHOICE_SOURCE = [
    '<cattca label="选择">',
    "开始</input case: '甲' -> goto 甲: '乙' -> goto 乙;/>",
    '</label 甲/>',
    '选了甲。',
    '</exit/>',
    '</label 乙/>',
    '选了乙。',
    '</exit/>',
    '</cattca>',
  ].join('\n');

  it('出 transcript 与选项，点击后推进', async () => {
    const { container, root } = await renderDocument(CHOICE_SOURCE);
    try {
      expect(container.querySelector('.rmd-cattca')).not.toBeNull();
      expect(container.textContent).toContain('选择');
      expect(container.textContent).toContain('开始');
      const choice = [...container.querySelectorAll<HTMLButtonElement>('.rmd-cattca-choice')]
        .find((item) => item.textContent === '甲');
      expect(choice).not.toBeUndefined();
      await act(async () => choice!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(container.textContent).toContain('选了甲。');
      expect(container.querySelector('.rmd-cattca-choice')).toBeNull();
    } finally {
      await unmount(root, container);
    }
  });

  it('static 模式不推进，也没有脚本源码', async () => {
    const { container, root } = await renderDocument(CHOICE_SOURCE, 'static');
    try {
      const before = container.textContent;
      const choice = container.querySelector<HTMLButtonElement>('.rmd-cattca-choice');
      await act(async () => choice?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(container.textContent).toBe(before);
      expect(container.innerHTML).not.toContain('</let');
      expect(container.innerHTML).not.toContain('</apply');
    } finally {
      await unmount(root, container);
    }
  });

  it('旧 title 属性作为 label 的兼容别名', async () => {
    const source = `<cattca title="测试故事">\n${SCRIPT}\n</cattca>`;
    const { container, root } = await renderDocument(source);
    try {
      expect(container.querySelector('.rmd-cattca-title')?.textContent).toBe('测试故事');
    } finally {
      await unmount(root, container);
    }
  });
});

describe('cattca 的 XSS 边界', () => {
  it('标题与故事文本里的 HTML 只作为文本显示', async () => {
    const source = [
      '<cattca label="<b>标题</b>">',
      '<img src=x onerror=alert(1)>',
      '文字 & <em>标签',
      '</cattca>',
    ].join('\n');
    const { container, root } = await renderDocument(source);
    try {
      expect(container.querySelector('img')).toBeNull();
      expect(container.querySelector('em')).toBeNull();
      expect(container.querySelector('.rmd-cattca-title')?.textContent).toBe('<b>标题</b>');
      expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
      expect(container.textContent).toContain('<em>标签');
      expect(container.innerHTML).toContain('&lt;img src=x onerror=alert(1)&gt;');
    } finally {
      await unmount(root, container);
    }
  });

  it('故事里夹带 script 标签只会得到解析错误，不会生成 DOM', async () => {
    const source = '<cattca label="x">\n<script>alert(1)</script>\n</cattca>';
    const { container, root } = await renderDocument(source);
    try {
      expect(container.querySelector('script')).toBeNull();
      expect(container.querySelector('[data-cattca-state="error"]')).not.toBeNull();
      expect(container.innerHTML).not.toContain('<script');
      expect(container.textContent).toContain('命令块缺少结束定界符');
    } finally {
      await unmount(root, container);
    }
  });

  it('选项文本里的 HTML 转义显示为按钮文字', async () => {
    const source = [
      '<cattca label="x">',
      "开始</input case: '<img src=x onerror=alert(1)>' -> goto a;/>",
      '</label a/>',
      '结局。',
      '</exit/>',
      '</cattca>',
    ].join('\n');
    const { container, root } = await renderDocument(source);
    try {
      const choice = container.querySelector('.rmd-cattca-choice');
      expect(choice?.textContent).toBe('<img src=x onerror=alert(1)>');
      expect(choice?.querySelector('img')).toBeNull();
    } finally {
      await unmount(root, container);
    }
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
