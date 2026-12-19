import { describe, expect, it } from 'vitest';
import { compileLocal } from 'reactive-md';
import type { LocalDocument, LocalNode } from 'reactive-md';
import { getNativeComponentCatalog, renderNativeSnippet } from 'reactive-md/authoring';

import {
  REACTIVE_COMPILE_OPTIONS,
} from '@/lib/reactive/host-components';
import { compileSource } from '@/lib/reactive/compile-source';
import {
  reactiveDiagnosticCodes,
  reactiveFallbackReasons,
  shouldRejectReactive,
} from '@/lib/reactive/diagnostics';
import { expandDocumentReferences } from '@/lib/reactive/ref-adapter';

const EMBED_REF = 'AbCd1234Ef';

describe('ReactiveMD 0.9 source phases', () => {
  const streamingSource = `${'paragraph '.repeat(500)}{{ 1 +`;
  const guardedFinalSource = `${'paragraph '.repeat(500)}${'{{ '.repeat(129)}`;

  it('lets streaming snapshots reach provisional compilation with unfinished expressions', () => {
    const result = compileSource(streamingSource, REACTIVE_COMPILE_OPTIONS, 'streaming');

    expect(result.ok, JSON.stringify(result)).toBe(true);
    if (result.ok) expect(result.status).toBe('partial');
  });

  it('keeps the incomplete-expression budget guard for final source', () => {
    const result = compileSource(guardedFinalSource, REACTIVE_COMPILE_OPTIONS, 'final');

    expect(result).toMatchObject({ ok: false, status: 'failed' });
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('local.budget');
  });
});

function collectNodes(nodes: readonly LocalNode[] | undefined, type: string): LocalNode[] {
  const found: LocalNode[] = [];
  const walk = (list: readonly LocalNode[]) => {
    for (const node of list) {
      if (node.type === type) found.push(node);
      if (node.children) walk(node.children);
    }
  };
  walk(nodes ?? []);
  return found;
}

describe('作者伪造的 <site-embed>', () => {
  it('作者源码中的标签只由 RMD 解释', async () => {
    const forged = `<site-embed kind="audio" ref="${EMBED_REF}" />`;

    const result = compileSource(`前 ${forged} 后`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { document, hostData } = await expandDocumentReferences(result.document, { mode: 'external' });
    expect(collectNodes(document.nodes, 'hostComponent')).toHaveLength(0);
    expect(hostData).toEqual({});
  });
});

// ═══ 三、拒绝判据 ════════════════════════════════════════════════════════════

describe('拒绝判据', () => {
  const options = REACTIVE_COMPILE_OPTIONS;

  it('干净编译不拒绝', () => {
    const result = compileLocal('普通正文，没有特殊语法。', options);
    expect(result.ok).toBe(true);
    expect(reactiveFallbackReasons(result)).toEqual([]);
  });

  it.each([
    '<div class="x">hi</div>',
    '<table><tr><td colspan="bad">x</td></tr></table>',
    '<div style="color:red">{{ missing }}',
  ])('原生 HTML 局部降级：Reactive 接受局部源码回退，不拒绝 %s', (source) => {
    const result = compileLocal(`${source}\n\n<counter bind="n" label="N" initial="2">`, options);
    expect(result.ok).toBe(true);
    expect(reactiveDiagnosticCodes(result)).toContain('local.html.fallback');
    expect(shouldRejectReactive(result)).toBe(false);
    if (result.ok) {
      expect(collectNodes(result.document.nodes, 'fallback')[0]?.value).toBe(source);
      expect(result.document.bindings.n).toBeDefined();
    }
  });

  it('local.component.unknown（未知标签）会拒绝', () => {
    const result = compileLocal('<audio controls></audio>', options);
    expect(reactiveDiagnosticCodes(result)).toContain('local.component.unknown');
    expect(shouldRejectReactive(result)).toBe(true);
  });

  it('安全 HTML 回退不能掩盖同一篇里的未知组件', () => {
    const result = compileLocal('<div class="x">hi</div>\n\n<my-widget />', options);
    expect(result.ok).toBe(true);
    expect(reactiveDiagnosticCodes(result)).toEqual(expect.arrayContaining(['local.html.fallback', 'local.component.unknown']));
    expect(shouldRejectReactive(result)).toBe(true);
  });

  it('数学显示降级（粗码与细分 messageKey）都会拒绝', () => {
    const command = compileLocal(String.raw`$\foo{x}$`, options);
    expect(command.ok).toBe(true);
    expect(reactiveDiagnosticCodes(command)).toContain('local.math.display');
    expect(reactiveFallbackReasons(command)).toContain('local.math.display.unsupported-command');
    expect(shouldRejectReactive(command)).toBe(true);

    const environment = compileLocal(
      String.raw`$$\begin{unknown}x\end{unknown}$$`,
      options
    );
    expect(reactiveFallbackReasons(environment)).toContain(
      'local.math.display.unsupported-environment'
    );
    expect(shouldRejectReactive(environment)).toBe(true);
  });

  it('反斜线行内和块级公式能编译为数学节点', () => {
    const result = compileLocal(String.raw`行内 \(x^2\)` + '\n\n' + String.raw`\[y^2\]`, REACTIVE_COMPILE_OPTIONS);
    expect(result.ok).toBe(true);
    expect(reactiveFallbackReasons(result)).toEqual([]);
    if (result.ok) {
      expect(collectNodes(result.document.nodes, 'inlineMath')).toHaveLength(1);
      expect(collectNodes(result.document.nodes, 'math')).toHaveLength(1);
    }
  });

  it('ok:false 一定拒绝，即使没有命中白名单', () => {
    const result = compileLocal('{{ 1 + }}', options);
    expect(result.ok).toBe(false);
    expect(reactiveFallbackReasons(result)).toEqual([]);
    expect(shouldRejectReactive(result)).toBe(true);
  });

  // 原来还有一条「白名单包含契约要求的全部码」：逐字抄 REACTIVE_FALLBACK_CODES 的
  // 12 个字符串断言它们都在常量里 —— 它只复述实现常量本身，上游新增码或删码都
  // 抓不到，真正的风险（降级码不在白名单 → 静默放行）由上面各条的 shouldRejectReactive
  // 行为断言覆盖。按 R4 静态清单口径删除（R4）。
});

function instantiateCatalogTemplate(
  component: ReturnType<typeof getNativeComponentCatalog>['components'][number]
): string {
  return renderNativeSnippet(component, '')
    .replace(/\{\{selection(?::(.*?))?\}\}/g, '$1')
    .replace(/\{\{caret\}\}/g, '')
    .replace(/\{\{select:(.*?)\}\}/g, '$1');
}

function componentNames(document: LocalDocument): string[] {
  const names: string[] = [];
  const walk = (nodes: LocalDocument['nodes']): void => {
    for (const node of nodes) {
      if (node.type === 'component' && node.name) names.push(node.name);
      if (node.children) walk(node.children);
    }
  };
  walk(document.nodes);
  return names;
}

describe('Components 目录模板 × 统一编译管线', () => {
  const catalog = getNativeComponentCatalog('zh');

  it('★ 目录非空，且每个模板都真的编译成对应组件节点 ★', () => {
    expect(catalog.components.length).toBeGreaterThan(20);
    for (const component of catalog.components) {
      const source = instantiateCatalogTemplate(component);
      // 只断言 ok 不够：section / table / progress 被当成历史 HTML 解包后同样 ok，
      // 但组件语义已经永久丢失。这里必须看到真实 component 节点。
      const result = compileLocal(source, REACTIVE_COMPILE_OPTIONS);
      const codes = result.diagnostics.map((d) => d.code);
      expect(result.ok, `${component.id}: ${codes.join(', ')}`).toBe(true);
      expect(codes, component.id).not.toContain('local.component.unknown');
      if (!result.ok) continue; // 上面的断言已失败；这里只为类型收窄
      expect(componentNames(result.document), component.id).toContain(component.id);
    }
  });

});
