import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, prisma, resetDb } from '../helpers/db';
import { createBlog, updateBlog } from '@/lib/blog-service';
import { createClip, updateClip } from '@/lib/clipboard-service';
import { getClipSource } from '@/lib/clipboard-query';

beforeEach(async () => { await resetDb(); });

const source = '<radio-group bind="pace" label="节奏" initial="guided">\n<option value="guided">跟随</option>\n<option value="free">自由</option>\n</radio-group>';

describe('仅源码保存与按需渲染', () => {
  it('博客与剪贴板更新后，阅读入口取得最新正文源码', async () => {
    const user = await makeUser();
    const data = { title: '源码文章', description: '', content: source, categoryId: null, visibility: 'internal' as const };
    const blogId = await createBlog(user.id, data);
    const clip = await createClip(user.id, { title: '源码片段', content: source });
    if (!clip.ok) throw new Error(clip.reason);
    const edited = source + '\n\n修改后的正文';
    expect((await updateBlog(blogId, { ...data, content: edited }, user.id)).error).toBeUndefined();
    expect((await updateClip(clip.id, user.id, { title: '源码片段', content: edited, publicity: true })).ok).toBe(true);
    expect(await prisma.blogContent.findUnique({ where: { blogId } })).toMatchObject({ content: edited });
    const result = await getClipSource(clip.id, user.id);
    expect(result).toMatchObject({ ok: true, clip: { content: edited } });
    if (result.ok) expect(result.clip).not.toHaveProperty('format');
  });


  it('不安全旧修订的保存返回语法错误，不抛服务异常', async () => {
    const user = await makeUser();
    const result = await createClip(user.id, { title: '旧约束', content: '<!-- reactive-md: local-draft-2 -->\n<number bind="limit" initial="2">\n<number bind="n" initial="1" min="{{ limit }}">' });
    expect(result).toEqual({ ok: false, reason: 'reactive_invalid' });
  });
});
