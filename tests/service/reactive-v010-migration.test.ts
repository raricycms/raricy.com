import { beforeEach, describe, expect, it } from 'vitest';
import { makeUser, prisma, resetDb } from '../helpers/db';
import { createBlog } from '@/lib/blog-service';
import { createClip } from '@/lib/clipboard-service';
import { applyReactiveV010Migration, planReactiveV010Migration } from '@/lib/reactive/migrate-v010';

beforeEach(async () => {
  await resetDb();
  await prisma.reactiveSourceMigration.deleteMany();
});

async function oldSources() {
  const user = await makeUser();
  const blogId = await createBlog(user.id, { title: '旧博客', content: '初始', description: '', visibility: 'internal', categoryId: null });
  const clip = await createClip(user.id, { title: '旧剪贴板', content: '初始' });
  if (!clip.ok) throw new Error('clip fixture failed');
  await prisma.blogContent.update({
    where: { blogId },
    data: { syntaxVersion: 'local-draft-3', content: '<!-- reactive-md: local-draft-3 -->\n\n旧博客正文' },
  });
  await prisma.clipText.update({
    where: { clipId: clip.id },
    data: { syntaxVersion: 'local-draft-3', content: '旧剪贴板正文' },
  });
  return { user, blogId, clipId: clip.id };
}

describe('ReactiveMD 0.10 正文迁移（draft-3 → draft-4）', () => {
  it('同时迁移显式和隐式旧版本，只执行一次', async () => {
    const { blogId, clipId } = await oldSources();
    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual([]);
    expect(plan.rows).toHaveLength(2);

    await applyReactiveV010Migration(plan);
    const blog = await prisma.blogContent.findUniqueOrThrow({ where: { blogId } });
    const clip = await prisma.clipText.findUniqueOrThrow({ where: { clipId } });
    expect(blog.content).toBe('<!-- reactive-md: local-draft-4 -->\n\n旧博客正文');
    expect(clip.content).toContain('<!-- reactive-md: local-draft-4 -->');
    expect([blog.syntaxVersion, clip.syntaxVersion]).toEqual(['local-draft-4', 'local-draft-4']);

    const current = await planReactiveV010Migration();
    expect(current.alreadyApplied).toBe(true);
    expect(current.blockers).toEqual([]);
    await expect(applyReactiveV010Migration(plan)).rejects.toThrow('already applied');
  });

  it('含新激活标签或未知语法版本时整批停止', async () => {
    const { blogId, clipId } = await oldSources();
    await prisma.clipText.update({
      where: { clipId },
      data: {
        content: '<!-- reactive-md: local-draft-3 -->\n\n<if when="{{ 1 }}">\nA\n<else />\nB\n</if>',
      },
    });
    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: clipId, codes: expect.arrayContaining(['local.upgrade.tag']) }),
    ]));
    await expect(applyReactiveV010Migration(plan)).rejects.toThrow('blocked');
    expect((await prisma.blogContent.findUniqueOrThrow({ where: { blogId } })).syntaxVersion).toBe('local-draft-3');
    expect(await prisma.reactiveSourceMigration.count()).toBe(0);

    // <dataset> 同样是 draft-4 的新激活标签。
    await prisma.clipText.update({
      where: { clipId },
      data: { syntaxVersion: 'local-draft-3', content: '<!-- reactive-md: local-draft-3 -->\n\n<dataset name="x">\n</dataset>' },
    });
    expect((await planReactiveV010Migration()).blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: clipId, codes: expect.arrayContaining(['local.upgrade.tag']) }),
    ]));

    await prisma.clipText.update({ where: { clipId }, data: { syntaxVersion: 'local-draft-2' } });
    expect((await planReactiveV010Migration()).blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: clipId, codes: ['site.migration.unknown-syntax'] }),
    ]));
  });

  it('cattca raw body 里的旧声明字面量不算残留，plan 与 apply 一致', async () => {
    const { blogId } = await oldSources();
    const source = [
      '<!-- reactive-md: local-draft-3 -->',
      '',
      '<cattca title="x">',
      '<!-- reactive-md: local-draft-3 -->',
      '故事正文',
      '</cattca>',
    ].join('\n');
    await prisma.blogContent.update({ where: { blogId }, data: { content: source } });

    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual([]);
    await applyReactiveV010Migration(plan);
    const row = await prisma.blogContent.findUniqueOrThrow({ where: { blogId } });
    expect(row.syntaxVersion).toBe('local-draft-4');
    // 前导声明被替换；raw body 里的字面量原样保留。
    expect(row.content.startsWith('<!-- reactive-md: local-draft-4 -->')).toBe(true);
    expect(row.content).toContain('<!-- reactive-md: local-draft-3 -->');
  });

  it('版本列为 NULL 却带前导版本声明时报告，不静默跳过', async () => {
    const { blogId } = await oldSources();
    await prisma.blogContent.update({
      where: { blogId },
      data: { syntaxVersion: null, content: '<!-- reactive-md: local-draft-3 -->\n\n正文' },
    });
    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: blogId, codes: ['site.migration.unmarked-declaration'] }),
    ]));
  });

  it('已应用后新出现的旧版本行会被拦下', async () => {
    const { blogId, clipId } = await oldSources();
    await applyReactiveV010Migration(await planReactiveV010Migration());
    await prisma.clipText.update({
      where: { clipId },
      data: { syntaxVersion: 'local-draft-3', content: '<!-- reactive-md: local-draft-3 -->\n\n新正文' },
    });
    const plan = await planReactiveV010Migration();
    expect(plan.alreadyApplied).toBe(true);
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: clipId, codes: ['site.migration.legacy-after-completion'] }),
    ]));
    expect((await prisma.blogContent.findUniqueOrThrow({ where: { blogId } })).syntaxVersion).toBe('local-draft-4');
  });

  it('长文：站点预算内、上游默认预算外，仍能完整迁移', async () => {
    const user = await makeUser();
    const blogId = await createBlog(user.id, {
      title: '长文', content: '初始', description: '', visibility: 'internal', categoryId: null,
    });
    const longSource = `<!-- reactive-md: local-draft-3 -->\n\n${Array.from(
      { length: 6000 },
      (_, index) => `第 ${index} 段`
    ).join('\n\n')}`;
    await prisma.blogContent.update({
      where: { blogId },
      data: { syntaxVersion: 'local-draft-3', content: longSource },
    });

    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual([]);
    expect(plan.rows).toHaveLength(1);
    await applyReactiveV010Migration(plan);
    const row = await prisma.blogContent.findUniqueOrThrow({ where: { blogId } });
    expect(row.syntaxVersion).toBe('local-draft-4');
    expect(row.content).toContain('<!-- reactive-md: local-draft-4 -->');
  });

  it('互动小说块在迁移后原样保留', async () => {
    const { blogId } = await oldSources();
    const source = [
      '<!-- reactive-md: local-draft-3 -->',
      '',
      '<cattca title="测试故事">',
      '</let hp = 100;/>',
      '你在房间里。',
      '</cattca>',
    ].join('\n');
    await prisma.blogContent.update({ where: { blogId }, data: { content: source } });

    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual([]);
    await applyReactiveV010Migration(plan);
    const row = await prisma.blogContent.findUniqueOrThrow({ where: { blogId } });
    expect(row.content).toContain('<!-- reactive-md: local-draft-4 -->');
    expect(row.content).toContain('<cattca title="测试故事">');
    expect(row.content).toContain('</let hp = 100;/>');
    expect(row.syntaxVersion).toBe('local-draft-4');
  });

  it('列已是当前版本、正文残留旧声明时阻塞', async () => {
    const { blogId } = await oldSources();
    await prisma.blogContent.update({
      where: { blogId },
      data: { syntaxVersion: 'local-draft-4', content: '<!-- reactive-md: local-draft-3 -->\n\n正文' },
    });
    const plan = await planReactiveV010Migration();
    expect(plan.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: blogId, codes: expect.arrayContaining(['site.migration.stale-declaration']) }),
    ]));
  });

  it('准备完成后正文发生变化时回滚整批写入', async () => {
    const { blogId, clipId } = await oldSources();
    const plan = await planReactiveV010Migration();
    await prisma.clipText.update({ where: { clipId }, data: { content: '并发修改' } });
    await expect(applyReactiveV010Migration(plan)).rejects.toThrow('Source changed');
    expect((await prisma.blogContent.findUniqueOrThrow({ where: { blogId } })).syntaxVersion).toBe('local-draft-3');
    expect(await prisma.reactiveSourceMigration.count()).toBe(0);
  });

  it('空库也能完成一次性标记，重复应用被拒', async () => {
    const plan = await planReactiveV010Migration();
    expect(plan).toMatchObject({ alreadyApplied: false, rows: [], blockers: [] });
    await applyReactiveV010Migration(plan);
    expect(await prisma.reactiveSourceMigration.count()).toBe(1);
    await expect(applyReactiveV010Migration(plan)).rejects.toThrow('already applied');
  });
});
