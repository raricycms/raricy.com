// ─────────────────────────────────────────────────────────────────────────────
// admin-blog-export.test.ts —— 「下载原文」的纯逻辑：文件名、front matter、ZIP
//
// 重点不在排版文案，而在两类**会静默出错**的地方：
//   ① 文件名：作者输入里的斜杠 / CRLF / 双向控制符 / 超长中文不能逃出名字；
//   ② front matter：摘要里有换行或 `---` 时，元数据仍可被 YAML 解析，且正文逐字不变。
// 路由层的档位与 Content-Type 由 tests/route/admin-blog-download.test.ts 负责。
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest';
import yaml from 'js-yaml';
import { strFromU8, unzipSync } from 'fflate';
import {
  articleFileName,
  articlesZipName,
  buildArticleFiles,
  buildArticleMarkdown,
  buildArticlesZip,
  type ArticleExportSource,
} from '@/lib/admin-blog-export';

function source(overrides: Partial<ArticleExportSource> = {}): ArticleExportSource {
  return {
    id: 'blog-1',
    title: '标题',
    description: '摘要',
    createdAt: new Date('2026-11-28T10:00:00.000Z'),
    visibility: 'internal',
    isFeatured: false,
    likesCount: 0,
    commentsCount: 0,
    author: { username: '张三' },
    category: null,
    content: { content: '# 正文', updatedAt: new Date('2026-11-29T12:30:00.000Z') },
    ...overrides,
  };
}

/** 从 .md 里切出 front matter 的 YAML 文本与正文。 */
function splitFrontMatter(markdown: string): { meta: Record<string, unknown>; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(markdown);
  if (!match) throw new Error(`front matter 形状不对：\n${markdown}`);
  return { meta: yaml.load(match[1]) as Record<string, unknown>, body: match[2] };
}

describe('articleFileName：作者名-标题-时间.md', () => {
  it('按「作者-标题-YYYY-MM-DD.md」拼装', () => {
    expect(articleFileName(source({ author: { username: '张三' }, title: '你好世界' }))).toBe(
      '张三-你好世界-2026-11-28.md'
    );
  });

  it('作者 / 标题 / 时间缺失时给固定占位', () => {
    expect(
      articleFileName(source({ author: null, title: '', createdAt: null }))
    ).toBe('未知作者-无标题-无日期.md');
  });

  it('去掉路径分隔符、Windows 保留字符与控制字符（含 CRLF）', () => {
    const name = articleFileName(
      source({ title: 'a/b\\c:d*e?f"g<h>i|j\r\nk' })
    );
    expect(name).not.toMatch(/[<>:"/\\|?*\u0000-\u001F]/);
    expect(name).toBe('张三-a b c d e f g h i j k-2026-11-28.md');
  });

  it('去掉双向控制符（避免扩展名伪装）并折叠前导点', () => {
    const name = articleFileName(source({ title: '\u202Egnp.exe\u202C' }));
    expect(name).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    expect(name).toBe('张三-gnp.exe-2026-11-28.md');
  });

  it('超长中文 / emoji 标题按字节预算截断，完整名字不超过 255 字节', () => {
    const name = articleFileName(source({ title: '很长的标题🐱'.repeat(60) }));
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(name.endsWith('-2026-11-28.md')).toBe(true);
    // 不能切出半个代理对（TextEncoder 会把孤立代理项编码成 U+FFFD）
    expect(name).not.toContain('\uFFFD');
  });
});

describe('buildArticleMarkdown：YAML front matter + 原样正文', () => {
  it('放入摘要、原文链接与时间等元数据，正文逐字保留', () => {
    const content = '# 标题\n\n正文 --- 不是分隔线\n';
    const markdown = buildArticleMarkdown(
      source({ description: '这是摘要', content: { content, updatedAt: null } }),
      'https://raricy.com/'
    );
    const { meta, body } = splitFrontMatter(markdown);

    expect(meta.title).toBe('标题');
    expect(meta.author).toBe('张三');
    expect(meta.summary).toBe('这是摘要');
    expect(meta.url).toBe('https://raricy.com/blog/blog-1');
    expect(meta.id).toBe('blog-1');
    expect(meta.created_at).toBe('2026-11-28T10:00:00.000+08:00');
    expect(meta.updated_at).toBeNull();
    expect(meta.visibility).toBe('internal');
    expect(meta.featured).toBe(false);
    expect(body).toBe(content);
  });

  it('摘要里带换行 / `---` 时 front matter 仍是合法 YAML，正文不变', () => {
    const content = '---\n正文第一行就以分隔线开头\n';
    const { meta, body } = splitFrontMatter(
      buildArticleMarkdown(
        source({
          description: '第一行\n---\n第三行',
          content: { content, updatedAt: null },
        })
      )
    );
    expect(meta.summary).toBe('第一行\n---\n第三行');
    expect(body).toBe(content);
  });

  it('站内栏目的 category 写成「父 > 子」；无栏目时为 null', () => {
    const { meta } = splitFrontMatter(
      buildArticleMarkdown(
        source({
          category: { name: '子栏目', parentId: 1, parent: { name: '父栏目' } },
        })
      )
    );
    expect(meta.category).toBe('父栏目 > 子栏目');
    expect(splitFrontMatter(buildArticleMarkdown(source())).meta.category).toBeNull();
  });
});

describe('buildArticleFiles / buildArticlesZip', () => {
  it('同名文件按大小写不敏感去重（-2 / -3）', () => {
    const files = buildArticleFiles([
      source({ id: 'a', title: 'Test' }),
      source({ id: 'b', title: 'test' }),
      source({ id: 'c', title: 'TEST' }),
    ]);
    expect(files.map((f) => f.fileName)).toEqual([
      '张三-Test-2026-11-28.md',
      '张三-test-2026-11-28-2.md',
      '张三-TEST-2026-11-28-3.md',
    ]);
  });

  it('ZIP 条目名就是文件名，内容与单篇导出一致', () => {
    const files = buildArticleFiles([
      source({ id: 'a', title: '甲' }),
      source({ id: 'b', title: '乙', content: { content: '乙的正文', updatedAt: null } }),
    ]);
    const entries = unzipSync(buildArticlesZip(files));
    expect(Object.keys(entries)).toEqual(files.map((f) => f.fileName));
    expect(strFromU8(entries['张三-乙-2026-11-28.md'])).toBe(files[1].markdown);
    expect(strFromU8(entries['张三-甲-2026-11-28.md'])).toContain('甲');
  });

  it('ZIP 下载名带日期', () => {
    expect(articlesZipName('2026-11-28')).toBe('文章导出-2026-11-28.zip');
  });
});
