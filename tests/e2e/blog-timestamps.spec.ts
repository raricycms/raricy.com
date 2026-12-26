import { test, expect, type Locator, type Page } from '@playwright/test';
import { registerFreshUser, uniqueTag } from './helpers';

/** 时间节点的语义契约：有 <time datetime>，且时区为 +08:00。 */
async function expectTimestamps(timestamps: Locator) {
  // 列表由 Suspense 流式补上：DOM 计数先成立时，节点可能还在隐藏的待提交片段里。
  await expect(timestamps).toBeVisible();
  await expect(timestamps.locator('time').first()).toHaveAttribute('datetime', /\+08:00$/);
}

async function expectDetail(page: Page, createdAt: string, updatedAt: string) {
  const timestamps = page.locator('.blog-meta .blog-timestamps');
  await expectTimestamps(timestamps);
  const summary = timestamps.locator('summary');
  await expect(summary.locator('time')).toHaveCount(1);
  await expect(summary).toContainText(/编辑/);
  await summary.click();
  const panel = timestamps.locator('.blog-timestamps__panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('time')).toHaveCount(2);
  await expect(panel.locator('time').first()).toHaveText(createdAt.slice(0, 19).replace('T', ' '));
  await expect(panel.locator('time').last()).toHaveText(updatedAt.slice(0, 19).replace('T', ' '));
  await summary.click();
  await expect(panel).toBeHidden();
}

test('实际编辑后的时间贯通详情、两种列表与个人主页，桌面/手机都可展开', async ({ page }) => {
  // 独立作者，避免占用其他 spec 的每日发文配额。
  const author = await registerFreshUser(page, { core: true });
  const data = {
    title: `山间来信：在平凡的日子里，重新学会观察与记录-${uniqueTag().slice(-6)}`,
    description: '发布与更新清楚可见，阅读从容有序。',
    content: '# 阅读与时间\n\n每一次实际修改，都留下一个清晰的时间。',
    visibility: 'public',
  };
  const created = await page.request.post('/api/blogs', { data });
  expect(created.status(), await created.text()).toBe(200);
  const id = (await created.json()).blog_id as string;
  const read = async () => (await (await page.request.get(`/api/blogs/${id}`)).json()).blog;
  const initial = await read();
  expect(initial.updated_at).toBe(initial.created_at);

  await page.goto(`/blog/${id}`);
  await expect(page.locator('.blog-meta summary time')).toHaveCount(1);
  await expect(page.locator('.read-hero__author')).toHaveAttribute('href', `/u/${author.id}`);
  const edit = { ...data, description: `${data.description} 已更新。` };
  expect((await page.request.put(`/api/blogs/${id}`, { data: edit })).status()).toBe(200);
  const changed = await read();
  expect(changed.updated_at > initial.updated_at).toBe(true);
  expect(changed.created_at).toBe(initial.created_at);
  expect((await page.request.put(`/api/blogs/${id}`, { data: edit })).status()).toBe(200);
  expect((await read()).updated_at).toBe(changed.updated_at);

  await page.reload();
  await expectDetail(page, initial.created_at, changed.updated_at);
  await expect(page.locator('.read-card .read-hero')).toBeVisible();
  await expect(page.locator('.read-card #userContentContainer h1')).toBeVisible();

  await page.goto(`/blog?search=${encodeURIComponent(data.title)}`);
  const card = page.locator(`[id="id${id}"]`);
  await expectTimestamps(card.locator('.blog-timestamps'));
  await expect(card.locator('.blog-timestamps time')).toHaveCount(1);
  await expect(card.locator('.blog-timestamps')).toContainText(/发布/);
  await expect(card.locator('.blog-timestamps .blog-timestamps__item--secondary')).toContainText(/编辑/);
  await page.goto(`/blog?search=${encodeURIComponent(data.title)}&sort=updated`);
  await expect(card.locator('.blog-timestamps time')).toHaveAttribute('aria-label', /^更新于/);
  await expect(card.locator('.blog-timestamps')).toContainText(/编辑/);
  await expect(card.locator('.blog-timestamps .blog-timestamps__item--secondary')).toHaveCount(0);
  await expect(card.locator('.blog-timestamps time')).toHaveAttribute('datetime', changed.updated_at.replace(/Z$/, '+08:00'));
  // 新账号的主页默认留空，先由作者放置要检查日期的文章。
  const placed = await page.request.put('/api/profile/blocks', {
    data: { blocks: [{ id: '', kind: 'blog', x: 0, y: 0, w: 2, h: 1, config: { blogId: id } }] },
  });
  expect(placed.status(), await placed.text()).toBe(200);
  await page.goto(`/u/${author.id}`);
  // 个人主页现在是一张「积木墙」：文章以 .bento-card--blog 出现，日期是 <time>。
  const profileCard = page.locator('.bento-card--blog').filter({ hasText: data.title });
  await expect(profileCard).toBeVisible();
  await expect(profileCard.locator('.bento-blog__date')).toHaveCount(1);
  await expect(profileCard.locator('.bento-blog__date')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}$/);

  await page.context().clearCookies();
  await page.goto(`/blog/${id}`);
  await expectDetail(page, initial.created_at, changed.updated_at);
  await expect(page.locator('#comment-section')).toHaveCount(0);
  await page.locator('.read-hero__author').click();
  await expect(page).toHaveURL(new RegExp(`/u/${author.id}$`));
  // 作者放在主页上的公开文章对访客可见。
  await expect(page.locator('.bento-card--blog').filter({ hasText: data.title })).toHaveCount(1);
  await page.goto(`/explore?search=${encodeURIComponent(data.title)}`);
  const publicCard = page.locator('.blog-item').filter({ hasText: data.title });
  await expectTimestamps(publicCard.locator('.blog-timestamps'));
  await expect(publicCard.locator('.blog-timestamps')).toContainText(/发布/);
  await expect(publicCard.locator('.blog-timestamps .blog-timestamps__item--secondary')).toContainText(/编辑/);
  await expect(publicCard.locator('.blog-author-link')).toHaveAttribute('href', `/u/${author.id}`);

  // 键盘也能展开：summary 是可聚焦控件，Enter 打开面板（触屏/键盘可达性）。
  await page.goto(`/blog/${id}`);
  await page.locator('.blog-timestamps__summary').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.blog-timestamps__panel')).toBeVisible();
});
