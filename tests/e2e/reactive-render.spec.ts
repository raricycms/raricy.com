// ─────────────────────────────────────────────────────────────────────────────
// reactive-render.spec.ts — ReactiveMD 的发布、源码保存与按需阅读闭环
//
// 为什么这条必须在真浏览器里：静态正文由客户端组件的 `mode="static"` 做 SSR，
// 「无 JS 也有正文」「无快照也能交互」「reactive 源码没有掉进旧 Markdown 解析器」
// 三件事单测都盖不住。
//
// 数据用 API 造；不准备任何持久编译快照。
// ─────────────────────────────────────────────────────────────────────────────

import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SEED_USERS } from './seed';
import { loginViaApi, uniqueTag } from './helpers';

/** 合法的 1×1 PNG（服务端按 magic bytes 嗅探，且要过 sharp）。 */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function uploadImageViaApi(page: Page): Promise<string> {
  const res = await page.request.post('/api/images', {
    multipart: { file: { name: 'reactive.png', mimeType: 'image/png', buffer: PNG_1X1 } },
  });
  expect(res.status(), `传图失败：${await res.text()}`).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

async function createClipViaApi(page: Page, content: string): Promise<string> {
  const res = await page.request.post('/api/clipboard', {
    data: { title: `reactive-${uniqueTag()}`, content, publicity: true },
  });
  expect(res.status(), `建剪贴板失败：${await res.text()}`).toBe(200);
  const json = (await res.json()) as { id?: string; clip?: { id: string } };
  const id = json.id ?? json.clip?.id;
  expect(typeof id).toBe('string');
  return id!;
}

async function createBlogViaApi(
  page: Page,
  options: { content: string; format: 'markdown' | 'reactive'; visibility?: string }
): Promise<string> {
  const res = await page.request.post('/api/blogs', {
    data: {
      title: `reactive-${uniqueTag()}`,
      description: 'reactive e2e',
      content: options.content,
      visibility: options.visibility ?? 'internal',
      format: options.format,
    },
  });
  expect(res.status(), `发文失败：${await res.text()}`).toBe(200);
  return ((await res.json()) as { blog_id: string }).blog_id;
}

test.describe('ReactiveMD 发布与阅读', () => {
  for (const width of [1280, 390]) {
  test(`云剪贴板 RMD 保存原文，radio-group 与滑块可交互，更新后正常重读（${width}px）`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loginViaApi(page, SEED_USERS.core.username);
    const title = `source-only-${uniqueTag()}`;
    const source = [
      '旧片段正文', '',
      '<radio-group bind="pace" label="节奏" initial="guided">',
      '<option value="guided">跟随</option>', '<option value="free">自由</option>',
      '</radio-group>', '', '<slider bind="n" label="人数" initial="2" min="1" max="5">',
      '', '人数 {{ n }} 人，节奏 {{ pace }}。',
    ].join('\n');
    const response = await page.request.post('/api/clipboard', { data: { title, content: source, format: 'reactive', publicity: true } });
    expect(response.status(), await response.text()).toBe(200);
    const { id } = await response.json();
    await page.goto(`/clipboard/${id}`);
    const body = page.locator('.reactive-document');
    await expect(body).toContainText('人数 2 人');
    const slider = body.getByRole('slider', { name: '人数' });
    await slider.focus(); await slider.press('ArrowRight');
    await expect(body).toContainText('人数 3 人');
    await body.getByRole('radio', { name: '自由' }).check();
    await expect(body).toContainText('节奏 free');
    const { clip: stored } = await (await page.request.get(`/api/clipboard/${id}`)).json();
    expect(stored.content).toBe(source);
    expect(stored.syntax_version).toBe('local-draft-4');
    const edited = source.replace('旧片段正文', '更新后的片段正文');
    const updated = await page.request.put(`/api/clipboard/${id}`, { data: { title, content: edited, format: 'reactive', publicity: true } });
    expect(updated.status(), await updated.text()).toBe(200);
    await page.reload();
    await expect(body).toContainText('更新后的片段正文');
    await expect(body).toContainText('人数 2 人');
  });
  }

  test('reactive 发布后阅读页可交互，保留引用、脚注、软换行与曲线', async ({
    page,
  }) => {
    await loginViaApi(page, SEED_USERS.core.username);
    const imageId = await uploadImageViaApi(page);
    const clipId = await createClipViaApi(page, '剪贴板里的公开正文');

    const content = [
      '# Reactive 标题',
      '',
      '第一行',
      '第二行',
      '',
      '<panel title="调整">',
      '<slider bind="n" label="人数" initial="2" min="1" max="5">',
      '</panel>',
      '',
      '人数 {{ n }} 人。',
      '',
      '<select bind="course" label="课程类型" initial="theory">',
      '<option value="theory">理论</option>',
      '<option value="lab">实验</option>',
      '</select>',
      '',
      '当前课程 {{ course }}。',
      '',
      '<plot min="-2" max="2" samples="80" label="曲线示例">',
      String.raw`$$ \begin{cases} x = t \\ y = t^2 \end{cases} $$`,
      '$$ x^2 + y^2 = 1 $$',
      '</plot>',
      '',
      '<gallery label="图集示例">',
      '<gallery-item>',
      '### 图集首项',
      '',
      `[@${imageId}]`,
      '</gallery-item>',
      '<gallery-item>',
      '### 图集次项',
      '</gallery-item>',
      '</gallery>',
      '',
      `[@${clipId}]`,
      '',
      // 宿主标签由站点在编译后生成，作者写入的标签由 RMD 作为未注册标签处理。
      '<site-embed kind="vote" ref="Abc123456" />',
      '',
      '```js',
      'const a = 1;',
      '```',
      '',
      '脚注[^1]',
      '',
      '[^1]: 脚注内容',
    ].join('\n');

    const blogId = await createBlogViaApi(page, { content, format: 'reactive' });

    await page.goto(`/blog/${blogId}`);
    const container = page.locator('#userContentContainer');
    await expect(container).toHaveAttribute('data-content-renderer', 'reactive');

    await expect(container.getByRole('slider', { name: '人数' })).toHaveAttribute('aria-valuenow', '2');
    await container.getByRole('combobox', { name: '课程类型' }).click();
    await page.getByRole('option', { name: '实验' }).click();
    await expect(container).toContainText('当前课程 lab。');
    await expect(container.getByRole('list', { name: '曲线图例' }).getByRole('listitem')).toHaveCount(2);
    // 交互模式下 plot 由 Mafs 的 <polyline> 绘制；静态 SSR 仍输出带类名的 SVG path。
    // 两种形态都算「曲线已渲染」，不要只认其中一个实现。
    const plotCurves = container.locator('.local-visual-plot-line, .local-mafs-plot svg polyline');
    // Mafs 水合完成前可能一次都取不到 → 用轮询等曲线出现，别把水合时序算进断言。
    await expect.poll(() => plotCurves.count()).toBeGreaterThanOrEqual(2);

    // 站点统一软换行规则：Markdown 与 Reactive 都把单换行渲染成 <br>，
    // 这样 Markdown 追加组件、format 自动升级后排版不变。
    await expect(container.locator('p br')).not.toHaveCount(0);
    await expect(container).toContainText('第一行');
    await expect(container).toContainText('第二行');

    // 五类引用：图片内联、剪贴板正文内联（不套外壳、不是卡片）、
    // 伪造宿主标签拿不到数据，只渲染失败占位
    const gallery = container.getByRole('region', { name: '图集示例' });
    await expect(gallery.locator(`img[src*="/api/images/${imageId}/raw"]`)).toHaveCount(1);
    await expect(container).toContainText('剪贴板里的公开正文');
    await expect(container.locator(`a[href="/clipboard/${clipId}"]`)).toHaveCount(0);
    await expect(container.locator('.vote-embed')).toHaveCount(0);
    await expect(container.locator('.site-embed__status--error')).toHaveCount(1);

    // 脚注可跳、代码高亮还在；reactive 源码没有以字面量漏出来
    await expect(container.locator('.local-footnote-ref a')).toHaveCount(1);
    await expect(container.locator('pre code.hljs')).toHaveCount(1);
    await expect(container).not.toContainText('{{ n }}');
    await expect(container).not.toContainText('<panel');
  });

  test('cattca 互动小说块由组件包渲染并可交互', async ({ page }) => {
    await loginViaApi(page, SEED_USERS.core.username);
    const content = [
      '<cattca label="端到端故事">',
      "开始</input case: '甲' -> goto 甲: '乙' -> goto 乙;/>",
      '</label 甲/>',
      '选了甲。',
      '</exit/>',
      '</label 乙/>',
      '选了乙。',
      '</exit/>',
      '</cattca>',
    ].join('\n');
    const blogId = await createBlogViaApi(page, { content, format: 'reactive' });

    await page.goto(`/blog/${blogId}`);
    const block = page.locator('.rmd-cattca');
    await expect(block).toBeVisible();
    await expect(block).toContainText('端到端故事');
    await expect(block).toContainText('开始');
    await block.getByRole('button', { name: '甲' }).click();
    await expect(block).toContainText('选了甲。');
    // 脚本源码不上屏
    await expect(block).not.toContainText('</let');
    await expect(block).not.toContainText('</input');
  });

  test('Markdown 正文保留加粗和可操作的 HTML 折叠', async ({ page }) => {
    await loginViaApi(page, SEED_USERS.core.username);
    const blogId = await createBlogViaApi(page, {
      content: '## 普通标题\n\n正文 **加粗**\n\n<details><summary>查看详情</summary>折叠正文</details>',
      format: 'markdown',
    });

    await page.goto(`/blog/${blogId}`);
    await expect(page.locator('#userContentContainer[data-content-renderer="reactive"]')).toHaveCount(1);
    await expect(page.locator('#userContentContainer strong')).toHaveText('加粗');
    await expect(page.locator('.reactive-document')).toHaveCount(1);
    const disclosure = page.getByRole('button', { name: '查看详情' });
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    await disclosure.press('Enter');
    await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#userContentContainer').getByText('折叠正文')).toBeVisible();
  });

  test('无 JS：public reactive 文章的静态正文与脚注仍可读', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();

    // 造数要 JS 关掉之前先用另一个 context 登录（API 请求不依赖页面 JS）。
    const authorContext = await browser.newContext();
    const authorPage = await authorContext.newPage();
    await loginViaApi(authorPage, SEED_USERS.core.username);
    const blogId = await createBlogViaApi(authorPage, {
      content: '# 无 JS 标题\n\n正文段落。\n\n脚注[^1]\n\n[^1]: 脚注内容',
      format: 'reactive',
      visibility: 'public',
    });
    await authorContext.close();

    await page.goto(`/blog/${blogId}`);
    const container = page.locator('#userContentContainer');
    await expect(container).toHaveAttribute('data-content-renderer', 'reactive');
    await expect(container.locator('h1')).toContainText('无 JS 标题');
    await expect(container.locator('.local-footnote-ref a')).toHaveCount(1);
    await expect(container).toContainText('正文段落。');
    await context.close();
  });
});


test.describe('统一管线的兼容与保存边界', () => {
  test('★ 普通多行 MD 追加组件后保存重开：<br> / 公式 / 引用都不变 ★', async ({ page }) => {
    await loginViaApi(page, SEED_USERS.core.username);
    const clipId = await createClipViaApi(page, '被引用的剪贴板正文');
    const base = [
      '第一行',
      '第二行',
      '',
      '公式 $x_1 + y_2$ 与引用 [@' + clipId + ']。',
      '',
      '[链接](https://example.com) 结束',
    ].join('\n');
    const blogId = await createBlogViaApi(page, { content: base, format: 'markdown' });

    const updated = await page.request.put(`/api/blogs/${blogId}`, {
      data: {
        title: `mixed-${uniqueTag()}`,
        description: 'mixed',
        content: `${base}

<counter bind="n" label="N" initial="1" />`,
        visibility: 'internal',
        format: 'reactive',
      },
    });
    expect(updated.status(), await updated.text()).toBe(200);

    await page.goto(`/blog/${blogId}`);
    const container = page.locator('#userContentContainer');
    await expect(container).toHaveAttribute('data-content-renderer', 'reactive');
    // 折行必须是真实 <br>，不能只看 textContent。
    await expect(container.locator('p br')).not.toHaveCount(0);
    await expect(container).toContainText('第一行');
    await expect(container).toContainText('第二行');
    await expect(container.locator('.local-math-inline, .local-math-display').first()).toBeVisible({ timeout: 15_000 });
    await expect(container).toContainText('被引用的剪贴板正文');
    await page.reload();
    await expect(page.locator('#userContentContainer p br')).not.toHaveCount(0);
  });

});

test.describe('ReactiveMD 编辑器预览', () => {
  test('reactive 格式的预览走 ReactivePreview（组件可交互、无编译错误）', async ({ page }) => {
    await loginViaApi(page, SEED_USERS.core.username);
    await page.goto('/blog/upload');

    // 作者界面已移除手动格式选择：插入的组件 / 表达式会让编辑器自动升级为
    // Reactive（异步分析，下面的 preview 断言带 20s 等待）。
    await page.locator('#editor .cm-content').click();
    // 一次性插入整篇：逐行 `type` 会触发 CM6 的标签自动闭合，凭空多出 `</slider>`，
    // 而 ReactiveMD 的控件是自闭合标签 —— 那份源码会直接编译失败。
    await page.keyboard.insertText(
      [
        '# 预览标题',
        '',
        '<panel title="调整">',
        '<slider bind="n" label="人数" initial="2" min="1" max="5">',
        '</panel>',
        '',
        '人数 {{ n }} 人。',
      ].join('\n')
    );

    await page.locator('.md-editor__mode', { hasText: '预览' }).click();
    const preview = page.locator('.md-editor__preview-body');

    await expect(preview.locator('.reactive-preview .md-document')).toBeVisible({
      timeout: 20_000,
    });
    await expect(preview.getByRole('slider', { name: '人数' })).toBeVisible();
    await expect(preview.locator('.reactive-preview__errors')).toHaveCount(0);
    await expect(preview).not.toContainText('{{ n }}');
  });
});
