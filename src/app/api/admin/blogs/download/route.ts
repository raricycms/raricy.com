// ─────────────────────────────────────────────────────────────────────────────
// GET /api/admin/blogs/download?ids=id1,id2 — 批量下载文章原文
//
//   · 一篇 → text/markdown，文件名 `作者名-标题-时间.md`；
//   · 多篇 → application/zip，每篇一个同名 .md（内含 YAML front matter）。
//
// 档位与 /admin/blogs 页面一致：管理员 / 站长；core 用户页面进不去，接口也必须 403。
// 这是只读导出，不写审计 —— 与 GET /api/admin/blogs 等管理端读接口同口径。
// 「raw text」= 库内正文原文：不渲染、不追加标题，元数据只放在 front matter。
//
// 响应头：文件名走共享的 content-disposition.ts（ASCII 兜底 + RFC 5987），
// 用户输入永远不直接拼进头；响应本身 private + no-store，避免中间缓存留下副本。
// ─────────────────────────────────────────────────────────────────────────────

import { getCurrentUser, hasAdminRights } from '@/lib/auth';
import { apiErr } from '@/lib/format';
import { listBlogsForExport } from '@/lib/admin-blog-service';
import {
  articlesZipName,
  buildArticleFiles,
  buildArticlesZip,
} from '@/lib/admin-blog-export';
import { attachmentDisposition } from '@/lib/content-disposition';
import { siteOrigin } from '@/lib/site-url';
import { todayStr } from '@/lib/db-time';

export const dynamic = 'force-dynamic';

/** 一次最多导出多少篇。页面每页最多 20 篇；100 是给脚本直调留的余量。 */
const MAX_ARTICLES = 100;

const BASE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
};

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!hasAdminRights(user)) return apiErr(403, '需要管理员权限');

  const url = new URL(req.url);
  const raw = url.searchParams.get('ids') ?? '';
  // 去重保序：选择集合里重复 id 不该让同一篇出现两次。
  const ids = Array.from(new Set(raw.split(',').map((id) => id.trim()).filter(Boolean)));

  if (ids.length === 0) return apiErr(400, '请选择要下载的文章');
  if (ids.length > MAX_ARTICLES) {
    return apiErr(400, `一次最多下载 ${MAX_ARTICLES} 篇文章`);
  }

  const rows = await listBlogsForExport(ids);
  if (rows.length === 0) return apiErr(404, '文章不存在');

  // 配了 SITE_URL 就用它；本地开发 / 测试没配时退到本次请求的 origin，
  // 这样 front matter 里的原文链接始终是绝对地址。
  const origin = siteOrigin() || new URL(req.url).origin;
  const files = buildArticleFiles(rows, origin);

  // 以**实际取到的**文件数决定格式：选中多篇但只剩一篇存在时给 .md，不给只装一篇的 zip。
  if (files.length === 1) {
    const file = files[0];
    return new Response(file.markdown, {
      headers: {
        ...BASE_HEADERS,
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': attachmentDisposition(file.fileName, 'article.md'),
      },
    });
  }

  const zip = buildArticlesZip(files);
  return new Response(new Uint8Array(zip), {
    headers: {
      ...BASE_HEADERS,
      'Content-Type': 'application/zip',
      'Content-Disposition': attachmentDisposition(articlesZipName(todayStr()), 'articles.zip'),
    },
  });
}
