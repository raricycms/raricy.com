// ─────────────────────────────────────────────────────────────────────────────
// admin-blog-download.test.ts —— GET /api/admin/blogs/download 的档位与出口形态
//
// 这里只钉 route 独有的东西：
//   · 档位：page 要求 admin+，接口对未登录 / core 一律 403（否则 curl 得动）；
//   · 单篇回 .md、多篇回 .zip，Content-Disposition 用 RFC 5987 真名且不含 CR/LF；
//   · 不存在的 id → 404，空 ids → 400。
// 文件名清洗、YAML 内容、ZIP 条目这些纯逻辑由 tests/unit/admin-blog-export.test.ts 负责。
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { auth } = vi.hoisted(() => ({
  auth: { user: null as { id: string; role: string; archivedAt: Date | null } | null },
}));

vi.mock('@/lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth')>()),
  getCurrentUser: async () => auth.user,
}));

import { resetDb, makeUser, makeBlog } from '../helpers/db';
import { GET } from '@/app/api/admin/blogs/download/route';
import yaml from 'js-yaml';
import { strFromU8, unzipSync } from 'fflate';

const req = (ids: string[]) =>
  new Request(
    `http://localhost/api/admin/blogs/download?ids=${encodeURIComponent(ids.join(','))}`
  );

/** 从 Content-Disposition 里取回 RFC 5987 真名。 */
function dispositionName(res: Response): string {
  const cd = res.headers.get('content-disposition') ?? '';
  const raw = cd.split("filename*=UTF-8''")[1];
  if (!raw) throw new Error(`缺少 RFC 5987 文件名：${cd}`);
  return decodeURIComponent(raw);
}

beforeEach(async () => {
  await resetDb();
  auth.user = null;
  // 固定成「没配 SITE_URL」：front matter 的原文链接退到本次请求的 origin。
  vi.stubEnv('SITE_URL', '');
  vi.stubEnv('ALLOWED_ORIGINS', '');
  // siteOrigin() 会打一条 warn —— 与本站其它用例同口径地吞掉。
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('档位：页面要求管理员，接口也必须挡', () => {
  it('未登录 → 403；core 用户 → 403', async () => {
    const blog = await makeBlog();
    expect((await GET(req([blog.id]))).status).toBe(403);

    const core = await makeUser({ role: 'core' });
    auth.user = { id: core.id, role: 'core', archivedAt: null };
    expect((await GET(req([blog.id]))).status).toBe(403);
  });
});

describe('参数与不存在', () => {
  it('没有 ids → 400', async () => {
    auth.user = { id: 'admin-1', role: 'admin', archivedAt: null };
    expect((await GET(req([]))).status).toBe(400);
  });

  it('超过上限 → 400', async () => {
    auth.user = { id: 'admin-1', role: 'admin', archivedAt: null };
    const ids = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    expect((await GET(req(ids))).status).toBe(400);
  });

  it('id 全部不存在 → 404', async () => {
    auth.user = { id: 'admin-1', role: 'admin', archivedAt: null };
    expect((await GET(req(['no-such-blog']))).status).toBe(404);
  });
});

describe('导出形态', () => {
  it('单篇 → text/markdown，文件名「作者-标题-日期.md」', async () => {
    const author = await makeUser({ username: '张三', role: 'core' });
    const blog = await makeBlog({
      authorId: author.id,
      title: '你好 世界',
      description: '摘要一行',
      content: '# 原文\n\n第一段\n',
      createdAt: new Date('2026-11-28T10:00:00.000Z'),
    });
    auth.user = { id: 'admin-1', role: 'admin', archivedAt: null };

    const res = await GET(req([blog.id]));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(dispositionName(res)).toBe('张三-你好 世界-2026-11-28.md');
    expect(res.headers.get('cache-control')).toContain('no-store');

    const text = await res.text();
    const match = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(text);
    expect(match, 'front matter 形状不对').not.toBeNull();
    const meta = yaml.load(match![1]) as Record<string, unknown>;
    expect(meta.summary).toBe('摘要一行');
    expect(meta.author).toBe('张三');
    expect(meta.url).toBe(`http://localhost/blog/${blog.id}`);
    expect(match![2]).toBe('# 原文\n\n第一段\n');
  });

  it('多篇 → application/zip，每篇一个 .md 条目', async () => {
    const author = await makeUser({ username: '张三', role: 'core' });
    const a = await makeBlog({ authorId: author.id, title: '甲', content: '甲的正文' });
    const b = await makeBlog({ authorId: author.id, title: '乙', content: '乙的正文' });
    auth.user = { id: 'admin-1', role: 'owner', archivedAt: null };

    const res = await GET(req([a.id, b.id]));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(dispositionName(res)).toMatch(/^文章导出-\d{4}-\d{2}-\d{2}\.zip$/);

    const entries = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(entries);
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/^张三-甲-\d{4}-\d{2}-\d{2}\.md$/);
    expect(names[1]).toMatch(/^张三-乙-\d{4}-\d{2}-\d{2}\.md$/);
    expect(strFromU8(entries[names[1]])).toContain('乙的正文');
  });

  it('标题里的 CR/LF 不会进响应头（filename* 一并百分号化）', async () => {
    const author = await makeUser({ username: '李四', role: 'core' });
    const blog = await makeBlog({
      authorId: author.id,
      title: '坏\r\nContent-Disposition: inline',
    });
    auth.user = { id: 'admin-1', role: 'admin', archivedAt: null };

    const res = await GET(req([blog.id]));
    const cd = res.headers.get('content-disposition') ?? '';
    expect(cd).not.toMatch(/[\r\n]/);
    expect(dispositionName(res)).not.toMatch(/[\r\n]/);
    // 标题里的斜杠 / 换行都被清洗或百分号化，文件名仍是一段连续文本。
    expect(dispositionName(res)).toMatch(/^李四-坏 Content-Disposition inline-\d{4}-\d{2}-\d{2}\.md$/);
  });
});
