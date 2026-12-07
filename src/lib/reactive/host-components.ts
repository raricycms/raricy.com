// ─────────────────────────────────────────────────────────────────────────────
// host-components.ts — ReactiveMD 共享编译选项与外部组件清单
//
// 自 reactive-md 0.10 起，外部组件通过 instance config（SDK 包）注册，
// 不再使用旧的 `hostComponents` 通道；`config` 与 `hostComponents` 互斥。
// 这里只放可序列化清单，供服务端编译、客户端 Worker 与引用适配共用；
// React 实现见 `src/app/components/reactive/reactive-host.ts`。
// ─────────────────────────────────────────────────────────────────────────────

import type { LocalCompileOptions } from 'reactive-md';
import { createLocalConfig, defineLocalComponent, localComponentRequirement } from 'reactive-md/sdk';
import { cattca } from './cattca-package/manifest';

export const SITE_EMBED_TAG = 'site-embed';
/** 博客 / 剪贴板正文里的互动小说块：raw body 交给 cattca-package 解释器。 */
export const CATTCA_TAG = 'cattca';
export const REACTIVE_COMPILER_VERSION = 'reactive-md/0.10.1';
export const REACTIVE_MAX_SYNTAX_NODES = 50_000;
/** 正文单篇上限 250k；raw body 默认 100k，放宽到与正文上限一致。 */
export const REACTIVE_MAX_RAW_BODY_CHARS = 250_000;
/** 上游扩展协议版本（`reactive-md/sdk` 只导出类型，不导出该常量）。 */
export const REACTIVE_EXTENSIONS_PROTOCOL = 'reactive-md-extensions/v1';

/**
 * `site-embed` 是引用展开阶段合成的宿主节点（见 ref-adapter），作者不会手写；
 * 组件清单只需声明渲染时读取的 kind / ref。
 */
export const SITE_EMBED_DEFINITION = defineLocalComponent({
  id: 'site/embed',
  name: SITE_EMBED_TAG,
  version: '1.0.0',
  protocol: 'reactive-md-component/v1',
  form: 'leaf',
  props: {
    kind: { kind: 'string' },
    ref: { kind: 'string' },
  },
  capabilities: { interactive: true, static: true, ssr: true, offline: true },
});

/** 合成的节点不在编译期清单里，渲染前由 ref-adapter 把这条需求补进文档。 */
export const SITE_EMBED_REQUIREMENT = localComponentRequirement(SITE_EMBED_DEFINITION);

export const REACTIVE_CONFIG = createLocalConfig({
  components: [cattca, SITE_EMBED_DEFINITION],
});

export const REACTIVE_COMPILE_OPTIONS: LocalCompileOptions = {
  strict: false,
  markdownBreaks: true,
  config: REACTIVE_CONFIG,
  limits: {
    maxSyntaxNodes: REACTIVE_MAX_SYNTAX_NODES,
    maxParseWork: 1_000_000,
    maxRawBodyChars: REACTIVE_MAX_RAW_BODY_CHARS,
  },
};
