import type { LocalCompileOptions, LocalHostComponentSchema } from 'reactive-md';

export const SITE_EMBED_TAG = 'site-embed';
/** 博客 / 剪贴板正文里的互动小说块：raw body 交给 Cattca 引擎，不按 Markdown 解析。 */
export const CATTCA_TAG = 'cattca';
export const REACTIVE_COMPILER_VERSION = 'reactive-md/0.10.1';
export const REACTIVE_MAX_SYNTAX_NODES = 50_000;
/** 正文单篇上限 250k；raw body 默认 100k，放宽到与正文上限一致。 */
export const REACTIVE_MAX_RAW_BODY_CHARS = 250_000;

export const CATTCA_SCHEMA: LocalHostComponentSchema = {
  name: CATTCA_TAG,
  form: 'container',
  props: { title: { kind: 'string' } },
  body: 'raw',
};

export const REACTIVE_HOST_COMPONENTS: readonly LocalHostComponentSchema[] = [CATTCA_SCHEMA];

export const REACTIVE_COMPILE_OPTIONS: LocalCompileOptions = {
  strict: false,
  markdownBreaks: true,
  hostComponents: REACTIVE_HOST_COMPONENTS,
  limits: {
    maxSyntaxNodes: REACTIVE_MAX_SYNTAX_NODES,
    maxParseWork: 1_000_000,
    maxRawBodyChars: REACTIVE_MAX_RAW_BODY_CHARS,
  },
};
