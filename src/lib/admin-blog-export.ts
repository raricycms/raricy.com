// ─────────────────────────────────────────────────────────────────────────────
// admin-blog-export.ts — 文章管理「下载原文」：文件名、YAML front matter 与 ZIP 打包（纯函数）
//
// 导出物 = YAML front matter（标题 / 作者 / 摘要 / 原文链接 / 时间等）+ 库内正文原文。
// 正文**原样输出**：不渲染、不改写增强语法、不追加标题 —— 这是「raw text」的契约；
// 元数据里的 `updated_at` 取 BlogContent.updatedAt，摘要取 Blog.description。
//
// 【文件名】`作者名-标题-时间.md` 的三段都来自作者输入，每段都过 cleanPart：
//   · 去掉 Windows 不允许的字符与控制字符（CR/LF 同时是响应头注入面）；
//   · 去掉双向控制符（文件名里的 RTL override 能把 .md 伪装成别的扩展名）；
//   · 先按码点截断、再按 UTF-8 字节预算收一次 —— 全中文长标题也不会超过文件系统上限；
//   · ZIP 内同名追加 -2 / -3（按小写比较，Windows 解压时才不会互相覆盖）。
//
// 【格式】单篇直接给 `.md`，多篇打包 `.zip`（由路由按文件数选择，本模块只产文件）。
// ZIP 用 fflate（已是依赖），只写正文条目、不写目录项。
// ─────────────────────────────────────────────────────────────────────────────

import yaml from 'js-yaml';
import { strToU8, zipSync } from 'fflate';
import { categoryFullPath, ymd } from './format';
import { isoWithOffset } from './db-time';

/** 导出文件的扩展名。单篇与 ZIP 内的条目一致。 */
export const ARTICLE_FILE_EXT = '.md';

/** 作者名最多保留的码点数。 */
const AUTHOR_MAX_CHARS = 24;

/** 标题最多保留的码点数。 */
const TITLE_MAX_CHARS = 48;

/**
 * 作者名 + 标题合计的 UTF-8 字节预算。
 *
 * 常见文件系统单个名字上限 255 字节，日期、分隔符、扩展名还要占二十来字节；
 * 中文一个字 3 字节、emoji 4 字节，按码点截断不足以防超限，所以再用字节收一次。
 */
const NAME_BYTE_BUDGET = 150;

const UNKNOWN_AUTHOR = '未知作者';
const UNTITLED = '无标题';
const NO_DATE = '无日期';

/** 文章下载所需的字段（由 admin-blog-service.listBlogsForExport 取数）。 */
export interface ArticleExportSource {
  id: string;
  title: string;
  description: string | null;
  createdAt: Date | null;
  visibility: string;
  isFeatured: boolean | null;
  likesCount: number | null;
  commentsCount: number | null;
  author: { username: string | null } | null;
  category: { name: string; parentId: number | null; parent: { name: string } | null } | null;
  content: { content: string; updatedAt: Date | null } | null;
}

/** 一篇待导出的文件（文件名已去重，不含目录）。 */
export interface ArticleFile {
  fileName: string;
  markdown: string;
}

const UTF8 = new TextEncoder();

function byteLength(value: string): number {
  return UTF8.encode(value).length;
}

/** 按 UTF-8 字节数截断（不切半个字符），并去掉截断后残留的尾部空白与点。 */
function clipToBytes(value: string, maxBytes: number): string {
  let out = '';
  let used = 0;
  for (const ch of value) {
    const size = byteLength(ch);
    if (used + size > maxBytes) break;
    out += ch;
    used += size;
  }
  return out.replace(/[.\s]+$/, '');
}

/**
 * 把一段用户输入清洗成文件名片段。
 *
 * 用**黑名单**而不是白名单：标题里的中文标点（，！？）是有效内容，白名单会把它们
 * 一并删掉。真正危险的是路径分隔符、Windows 保留字符、控制符与双向控制符。
 */
function cleanPart(raw: string | null | undefined, maxChars: number, fallback: string): string {
  let value = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\u061C\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 折叠点、去掉首尾点与空格：`..` 是路径穿越，尾随点在 Windows 上会被静默吃掉。
  value = value.replace(/^[.\s]+/, '').replace(/\.{2,}/g, '.');
  value = Array.from(value).slice(0, maxChars).join('').replace(/[.\s]+$/, '');
  return value || fallback;
}

/**
 * 单篇的文件名：`作者名-标题-时间.md`；创建时间缺失时用「无日期」。
 *
 * 这里只按单篇生成；同名去重由 buildArticleFiles 负责（单篇场景不需要）。
 */
export function articleFileName(source: ArticleExportSource): string {
  const author = cleanPart(source.author?.username, AUTHOR_MAX_CHARS, UNKNOWN_AUTHOR);
  let title = cleanPart(source.title, TITLE_MAX_CHARS, UNTITLED);

  const remaining = NAME_BYTE_BUDGET - byteLength(author);
  if (remaining > 0) title = clipToBytes(title, remaining) || UNTITLED;

  const date = ymd(source.createdAt) ?? NO_DATE;
  let base = `${author}-${title}-${date}`;

  // Windows 保留设备名（CON / NUL / COM1 …）。完整名字里带日期几乎不可能命中，
  // 但加一道前缀的代价是零，避免未来改命名规则时踩坑。
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)) base = `_${base}`;

  return `${base}${ARTICLE_FILE_EXT}`;
}

/**
 * 单篇的 .md 内容：YAML front matter + 原样正文。
 *
 * @param origin 站点 origin（如 `https://raricy.com`）；为空时 `url` 退化为站内相对路径
 */
export function buildArticleMarkdown(source: ArticleExportSource, origin = ''): string {
  const base = origin ? origin.replace(/\/+$/, '') : '';
  const meta = {
    title: source.title,
    author: source.author?.username ?? UNKNOWN_AUTHOR,
    // 摘要就是列表页用的 Blog.description；作者没填时留空，不拿正文现编。
    summary: source.description ?? '',
    url: `${base}/blog/${source.id}`,
    id: source.id,
    created_at: isoWithOffset(source.createdAt),
    updated_at: isoWithOffset(source.content?.updatedAt),
    category: source.category ? categoryFullPath(source.category) : null,
    visibility: source.visibility,
    featured: source.isFeatured ?? false,
    likes: source.likesCount ?? 0,
    comments: source.commentsCount ?? 0,
  };

  // lineWidth: -1 —— 不要让 js-yaml 按 80 列折行，长摘要应保持一行可读。
  let frontMatter = yaml.dump(meta, { lineWidth: -1, noRefs: true });
  if (!frontMatter.endsWith('\n')) frontMatter += '\n';

  return `---\n${frontMatter}---\n\n${source.content?.content ?? ''}`;
}

/**
 * 把若干篇文章转成待导出的文件清单，并解决同名冲突（`foo.md` → `foo-2.md`）。
 *
 * 冲突按小写比较：Windows / macOS 解压时大小写不敏感，`A.md` 与 `a.md` 会互相覆盖。
 */
export function buildArticleFiles(
  sources: ArticleExportSource[],
  origin = ''
): ArticleFile[] {
  const used = new Set<string>();
  return sources.map((source) => {
    const base = articleFileName(source);
    const stem = base.slice(0, -ARTICLE_FILE_EXT.length);
    let fileName = base;
    let n = 2;
    while (used.has(fileName.toLowerCase())) {
      fileName = `${stem}-${n}${ARTICLE_FILE_EXT}`;
      n += 1;
    }
    used.add(fileName.toLowerCase());
    return { fileName, markdown: buildArticleMarkdown(source, origin) };
  });
}

/** 多篇打包：每个文件一个条目，ZIP 条目名就是下载时看到的文件名。 */
export function buildArticlesZip(files: ArticleFile[]): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const file of files) entries[file.fileName] = strToU8(file.markdown);
  return zipSync(entries);
}

/** ZIP 的下载名：`文章导出-YYYY-MM-DD.zip`（date 由调用方按站点时区给）。 */
export function articlesZipName(date: string): string {
  return `文章导出-${date}.zip`;
}
