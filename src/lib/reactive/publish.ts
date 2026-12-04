import { LOCAL_SYNTAX_VERSION } from 'reactive-md';
import type { ContentFormat, ContentWriteErrorCode } from '../content-format';
import { maskMarkdownCode } from '../favorite-refs';
import { detectReactiveSyntax } from './detect-format';

export interface ValidateContentInput {
  content: string;
}

/** 发布被拒的**类型化**错误：route 用它折 400，不靠比对错误文案。 */
export class ReactivePublishError extends Error {
  readonly code: ContentWriteErrorCode;

  constructor(message: string, code: ContentWriteErrorCode = 'content_unrenderable') {
    super(message);
    this.name = 'ReactivePublishError';
    this.code = code;
  }
}

export type ValidateContentResult =
  | {
      ok: true;
      /** 写回正文行 `syntax_version` 的值：含增强语法 = 当前版本，纯 Markdown = null。 */
      syntaxVersion: string | null;
      /** 解析器实际认出的格式（日志 / 测试用，不落库）。 */
      detectedFormat: ContentFormat;
    }
  | {
      ok: false;
      reason: 'compile' | 'fallback';
      codes: string[];
    };

/**
 * 互动小说块的结构检查。
 *
 * 为什么要单独查：`<cattca>` 少写关闭标签时编译只给一条 `local.recovery.unclosed`
 * 警告，`ok` 仍为 true —— 不拦的话，后文会被当成脚本源码原样贴出来（实测如此）。
 * 这里与编译器同口径：开 / 关标签都必须独占一行，代码围栏里的示例不参与。
 */
export function findCattcaBlockProblem(source: string): string | null {
  const masked = maskMarkdownCode(source);
  let open = false;
  let body = '';
  for (const rawLine of masked.split('\n')) {
    const text = rawLine.trim();
    if (!open) {
      if (/^<cattca(?:\s[^>]*)?>$/.test(text)) {
        open = true;
        body = '';
      }
      continue;
    }
    if (text === '</cattca>') {
      if (body.trim() === '') return '互动小说块 <cattca> 的内容为空';
      open = false;
      continue;
    }
    body += rawLine + '\n';
  }
  return open ? '互动小说块 <cattca> 缺少独占一行的 </cattca> 关闭标签' : null;
}

/**
 * 写入闸门：**只看正文本身**能不能编译。调用方不再「声明格式」，所以也没有
 * 「Markdown 里写了增强语法」这一种拒绝 —— 识别出增强语法就按增强语法保存。
 * 半截增强语法（`invalid-enhanced`）仍是编译失败，整篇拒绝。
 */
export async function validateContentForPublish(input: ValidateContentInput): Promise<ValidateContentResult> {
  const detected = detectReactiveSyntax(input.content);
  if (detected.codes.includes('local.budget')) return { ok: false, reason: 'compile', codes: detected.codes };
  if (!detected.valid) return { ok: false, reason: 'compile', codes: detected.codes };
  const cattcaProblem = findCattcaBlockProblem(input.content);
  if (cattcaProblem) return { ok: false, reason: 'compile', codes: ['cattca.block'] };
  return {
    ok: true,
    syntaxVersion: detected.format === 'reactive' ? LOCAL_SYNTAX_VERSION : null,
    detectedFormat: detected.format,
  };
}
