/** 正文格式的 API 标签与请求白名单。 */
export const CONTENT_FORMATS = ['markdown', 'reactive'] as const;
export type ContentFormat = (typeof CONTENT_FORMATS)[number];

/** 正文行缺失时的显示档。 */
export const DEFAULT_CONTENT_FORMAT: ContentFormat = 'markdown';

export const CONTENT_FORMAT_LABELS: Record<ContentFormat, string> = {
  markdown: 'Markdown',
  reactive: 'ReactiveMD',
};

/** 缺失 / 未知的自描述值 → null（调用方保留字面量，不猜）。 */
export function parseContentFormat(value: unknown): ContentFormat | null {
  return value === 'markdown' || value === 'reactive' ? value : null;
}

/** 写入闸门的**稳定错误码**（前端按码提示，不解析中文 message）。 */
export const CONTENT_WRITE_ERROR_CODES = {
  invalid_format: 'invalid_content_format',
  reactive_invalid: 'content_unrenderable',
} as const;

export type ContentWriteErrorCode =
  (typeof CONTENT_WRITE_ERROR_CODES)[keyof typeof CONTENT_WRITE_ERROR_CODES];
