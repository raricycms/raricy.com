// ─────────────────────────────────────────────────────────────────────────────
// blog-excerpt.test.ts —— 主页高卡片（h≥2）那段纯文本摘要的清洗与截断
//
// 【背景】2026-10 改版后，个人主页的文章块在 h≥2 时显示一段正文摘要。摘要是**读时
// 现算**的（不落库、不进 config），所以它的行为只能靠这里钉住：正文是作者写的
// Markdown，可能含代码块、图片、HTML、`[@…]` 引用 token；摘要必须是**一行纯文本**。
//
// 【为什么这些用例】每一条都对应一种「漏出来就很难看」的东西：代码块里的花括号、
// 图片 URL、HTML 标签原文、引用 token 的英文 ID。摘要不是安全边界（React 按纯文本
// 渲染），但漏出这些东西会让人以为主页坏了。
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest';
import {
  blogExcerpt,
  buildBlogExcerpt,
  __blogExcerptCacheSizeForTests,
  __BLOG_EXCERPT_CACHE_LIMIT_FOR_TESTS,
  __clearBlogExcerptCacheForTests,
} from '@/lib/blog-excerpt';

describe('blogExcerpt：Markdown 标记与噪音清除', () => {
  it('围栏代码块整段丢掉，未闭合的丢到文末', () => {
    expect(blogExcerpt('前面\n```ts\nconst a = 1;\n```\n后面')).toBe('前面 后面');
    expect(blogExcerpt('前面\n~~~js\nlet b = 2\n~~~~\n后面')).toBe('前面 后面');
    // 未闭合：宁可少一段，也不把半截代码漏出来
    expect(blogExcerpt('正文\n```\nconst leaked = 1;')).toBe('正文');
    // 引用里的围栏（`> ``` `）同样识别
    expect(blogExcerpt('> ```\n> code\n> ```\n正文')).toBe('正文');
  });

  it('行内代码连内容一起删（变量名不该进摘要）', () => {
    expect(blogExcerpt('用 `npm ci` 安装')).toBe('用 安装');
    expect(blogExcerpt('``const x = 1`` 是声明')).toBe('是声明');
  });

  it('图片连 alt 一起删，链接保留文字、URL 不出现', () => {
    expect(blogExcerpt('图 ![封面](/static/a.png) 在这里')).toBe('图 在这里');
    expect(blogExcerpt('![封面][cover] 结束')).toBe('结束');
    expect(blogExcerpt('读 [阅读全文](/blog/abc) 吧')).toBe('读 阅读全文 吧');
    const withTitle = blogExcerpt('[外链](https://example.com/a "标题") 结尾');
    expect(withTitle).toBe('外链 结尾');
    expect(withTitle).not.toContain('http');
    // URL 里带括号也不能把尾巴漏出来
    expect(blogExcerpt('[条目](https://zh.wikipedia.org/wiki/A_(b)) 完')).toBe('条目 完');
  });

  it('HTML 标签只去标签，script / style 连内容一起删', () => {
    expect(blogExcerpt('<p>段落</p><br><strong>加粗</strong>')).toBe('段落 加粗');
    expect(blogExcerpt('前<script>alert("x")</script>后')).toBe('前后');
    expect(blogExcerpt('前<!-- 注释 -->后')).toBe('前后');
    expect(blogExcerpt('<https://example.com/x> 结尾')).toBe('https://example.com/x 结尾');
  });

  it('引用 token 整块丢掉（[@8位] / [@音频/ID] / [@用户/名字]）', () => {
    expect(blogExcerpt('见 [@8位/9位/10位] 和 [@音频/abc123] 和 [@用户/alice]')).toBe('见 和 和');
  });

  it('标题、引用、列表、强调标记都去掉', () => {
    const md = ['# 大标题', '', '> 一段引用', '', '- 一', '- 二', '', '**粗**体 ~~删除~~ _斜_'].join('\n');
    expect(blogExcerpt(md)).toBe('大标题 一段引用 一 二 粗体 删除 斜');
  });

  it('表格只留文字、分隔行不出现', () => {
    expect(blogExcerpt('| 名称 | 值 |\n|---|:---:|\n| a | 1 |')).toBe('名称 值 a 1');
  });

  it('链接定义行整行删（否则 URL 会当正文漏出来）', () => {
    expect(blogExcerpt('正文\n\n[ref]: https://example.com "标题"')).toBe('正文');
  });

  it('反斜杠转义按字面处理后再清标记', () => {
    expect(blogExcerpt('\\*不是列表\\*')).toBe('不是列表');
  });

  it('空白折叠成一行（含 CRLF 与制表符）', () => {
    const out = blogExcerpt('  a\r\n\r\n   b\t\tc  ');
    expect(out).toBe('a b c');
    expect(out).not.toContain('\n');
  });

  it('空正文与纯空白正文返回空串', () => {
    expect(blogExcerpt('')).toBe('');
    expect(blogExcerpt('   \n\n\t ')).toBe('');
    expect(blogExcerpt('```\nonly code\n```')).toBe('');
  });
});

describe('blogExcerpt：截断', () => {
  it('超长时切到 max 再补省略号（省略号在 max 之外）', () => {
    const long = 'a'.repeat(500);
    expect(blogExcerpt(long)).toBe('a'.repeat(280) + '…');
    expect(blogExcerpt(long, 10)).toBe('a'.repeat(10) + '…');
  });

  it('刚好等于 max 时不截断、不加省略号', () => {
    const exact = 'b'.repeat(280);
    expect(blogExcerpt(exact)).toBe(exact);
    expect(blogExcerpt(exact)).not.toContain('…');
  });

  it('★ 截断不切坏代理对（emoji 剩完整的字符 + 省略号）', () => {
    const emoji = '😀'.repeat(200); // 每个占两个 UTF-16 码元
    // max=5 落在第 3 个 emoji 的高代理项之后：整个字符让出去，剩 2 个 emoji
    const out = blogExcerpt(emoji, 5);
    expect(out).toBe('😀😀…');
    expect(out.length).toBe(5);
    // 非截断路径也不能动代理对
    expect(blogExcerpt('😀😀', 10)).toBe('😀😀');
  });

  it('max ≤ 0 返回空串', () => {
    expect(blogExcerpt('abc', 0)).toBe('');
    expect(blogExcerpt('abc', -1)).toBe('');
  });
});

describe('buildBlogExcerpt：按格式分派', () => {
  const REACTIVE_FIXTURE = [
    '<computed name="derived" value="{{ 2 * 2 }}" />',
    '<const name="fixed" value="{{ 99 }}" />',
    '<validation when="{{ amount > 0 }}" message="校验失败文案" fields="amount" />',
    '',
    '# 标题',
    '',
    '<panel title="面板">面板 **文字** {{ 2*3 }}</panel>',
    '',
    '<card title="卡片">卡片内容</card>',
    '',
    '<if when="{{ false }}">条件隐藏哨兵</if>',
    '',
    '<if when="{{ true }}">条件成立也不进摘要</if>',
    '',
    '<tabs bind="tab" initial="a">',
    '<tab label="甲" value="a">标签甲 {{ 1/0 }}</tab>',
    '<tab label="乙" value="b">标签乙</tab>',
    '</tabs>',
    '',
    '脚注[^note]',
    '',
    '<site-embed kind="audio" ref="Abc123" />',
    '',
    '参考 [@8位abc] 结束',
    '',
    '<slider bind="amount" label="数量" initial="5" min="0" max="10" />',
  ].join('\n');

  it('保留容器文字，丢弃声明 / 组件标签 / 脚注 / 引用 token', () => {
    const out = buildBlogExcerpt(REACTIVE_FIXTURE, 'reactive');
    expect(out).toBe('标题 面板 文字 6 卡片内容 标签甲 标签乙 脚注 参考 结束');
    expect(out).not.toContain('校验失败文案');
    expect(out).not.toContain('99');
    expect(out).not.toContain('{{');
    expect(out).not.toContain('<panel');
    expect(out).not.toContain('[@');
    // 与 public-blog-search 的 SKIPPED_COMPONENTS 同口径：`if` 整棵子树不进摘要，
    // 不执行读者交互、不按条件分支取文字。
    expect(out).not.toContain('条件隐藏哨兵');
    expect(out).not.toContain('条件成立也不进摘要');
  });

  it('{{ 2*3 }} 按初始状态求值成 6，失败的表达式整段省略（不回显源码）', () => {
    const out = buildBlogExcerpt(REACTIVE_FIXTURE, 'reactive');
    expect(out).toContain('6');
    expect(out).not.toContain('1/0');
    expect(out).not.toContain('1 / 0');
  });


  it('历史 HTML 媒体的内部 token 不进摘要', () => {
    const out = buildBlogExcerpt(
      '<video src="https://example.com/a.mp4"></video>\n\n前文正文',
      'reactive'
    );
    expect(out).toContain('前文正文');
    expect(out).not.toContain('媒体:');
    expect(out).not.toContain('[[媒体');
  });

  it('编译失败返回空串（不把源码漏成摘要）', () => {
    expect(buildBlogExcerpt('<panel>未闭合', 'reactive')).toBe('');
    expect(buildBlogExcerpt('{{ 未闭合', 'reactive')).toBe('');
  });

  // R3-105：摘要在主页请求里逐卡同步编译。病态正文（海量未闭合标记）超线性，
  // 必须与阅读 / 发布共用同一个语法预算闸门；超预算给空串（少一段摘要），不编译。
  it('★ 超过语法预算的病态正文直接给空串（不进入超线性编译）', () => {
    expect(buildBlogExcerpt('{{ '.repeat(2_000), 'reactive')).toBe('');
    // 预算内的正常结构不受影响（不误伤）
    expect(buildBlogExcerpt('<div>正文</div>', 'reactive')).toContain('正文');
  });

  it('markdown / null / 未识别格式仍走原来的 Markdown 路径', () => {
    const md = '# 标题\n\n**粗**体 [@8位abc]';
    expect(buildBlogExcerpt(md, 'markdown')).toBe(blogExcerpt(md));
    expect(buildBlogExcerpt(md, null)).toBe(blogExcerpt(md));
    expect(buildBlogExcerpt(md, undefined)).toBe(blogExcerpt(md));
  });

  // R3-133：主页请求里每张高卡片都同步编译一次，隔离语料实测 10 张 8KB 卡片
  // ≈ 212ms。摘要纯函数、键内含正文，因此进程内缓存只省重复编译、不改变读时现算。
  it('★ 相同正文只编译一次，结果不变；不同正文各自入缓存', () => {
    __clearBlogExcerptCacheForTests();
    const a = buildBlogExcerpt('<card>甲</card>', 'reactive');
    const b = buildBlogExcerpt('<card>甲</card>', 'reactive');
    expect(a).toBe('甲');
    expect(b).toBe(a);
    expect(__blogExcerptCacheSizeForTests()).toBe(1);
    buildBlogExcerpt('<card>乙</card>', 'reactive');
    expect(__blogExcerptCacheSizeForTests()).toBe(2);
    // max 不同是不同结果，必须分开缓存（键含 max）
    buildBlogExcerpt('abcdef', 'markdown', 3);
    expect(__blogExcerptCacheSizeForTests()).toBe(3);
    expect(buildBlogExcerpt('abcdef', 'markdown', 3)).toBe('abc…');
  });

  it('★ 缓存有上限：超出后淘汰最老条目，不无界增长', () => {
    __clearBlogExcerptCacheForTests();
    for (let i = 0; i < __BLOG_EXCERPT_CACHE_LIMIT_FOR_TESTS + 5; i++) {
      buildBlogExcerpt(`<card>第 ${i} 张</card>`, 'reactive');
    }
    expect(__blogExcerptCacheSizeForTests()).toBe(__BLOG_EXCERPT_CACHE_LIMIT_FOR_TESTS);
    // 淘汰后仍能算对（不是返回被吞掉的旧值）
    expect(buildBlogExcerpt('<card>新的</card>', 'reactive')).toBe('新的');
  });
});

it('主页直接按源码生成摘要，增强语法不回显源码', () => {
  expect(buildBlogExcerpt('# 标题', 'auto')).toBe(blogExcerpt('# 标题'));
  expect(buildBlogExcerpt('<card>内容</card>', 'auto')).toBe('内容');
  expect(buildBlogExcerpt('{{ 1 + }}', 'auto')).toBe('');
});
