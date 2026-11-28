// ─────────────────────────────────────────────────────────────────────────────
// admin-blog-service.ts — 文章管理业务逻辑
//
// 与用户端 blog-service 不同：管理端列出**所有**文章（含 ignore=true 软删除）。
// 提供精选切换、软删除/恢复（ignore 字段）、改栏目，以及批量下载原文的取数
// （listBlogsForExport，格式化与打包在 admin-blog-export.ts）。管理端的写路径按「三件套」分档：
//   • 精选切换 / 改栏目 —— 排版操作，无理由、无审计；
//   • 软删除 —— deleteBlogForAdmin：reason 必填 + 审计 delete_blog + 通知作者；
//   • 恢复 —— restoreBlog：审计 restore_blog（reason 可选）。
// 网页 PATCH/DELETE /api/admin/blogs/:id 与 `npm run cli -- blog delete/restore`
// 都转调上面两个函数；setBlogIgnore 只是它们共用的写库动作，不是管理端入口。
// ─────────────────────────────────────────────────────────────────────────────

import { prisma } from './db';
import { refreshPublicBlogSearch } from './public-blog-search';
import type { Prisma } from '@prisma/client';
import type { ServiceResult } from './admin-category-service';
import { logAdminAction, type AdminResult } from './admin-user-service';
import { sendNotification } from './notification-service';
import { parsePage, parsePerPage } from './pagination';

export interface AdminListParams {
  page?: number;
  perPage?: number;
  categoryId?: number | null; // -1 表示未分类；null/undefined 表示不筛选
  search?: string | null;
  status?: 'all' | 'active' | 'deleted'; // active=未软删, deleted=已软删
  /**
   * 精选筛选：true=只看精选，false=只看非精选，undefined=不筛。
   * 网页上的复选框只传 true；保留 false 分支与 listBlogs 同语义。
   */
  featured?: boolean;
  /**
   * 搜索范围。**默认 'title'** —— 内部 GET /api/admin/blogs 保持既有行为。
   * 'all' 才加上描述、正文（BlogContent）、作者用户名与精确 id；
   * 文章管理页面与运维 CLI 都用这个（两边都要「记得正文里写过某个词」的场景）。
   * ★ 做成 opt-in 而不是直接放宽：那会悄悄改变内部接口的搜索结果集。
   */
  searchScope?: 'title' | 'all';
}

const DEFAULT_PER_PAGE = 20;

export async function listAdminBlogs(params: AdminListParams) {
  const page = parsePage(params.page);
  const perPage = parsePerPage(params.perPage, DEFAULT_PER_PAGE, 100);

  const where: Prisma.BlogWhereInput = {};

  if (params.status === 'active') where.ignore = false;
  else if (params.status === 'deleted') where.ignore = true;
  // status='all' 或未指定：不过滤 ignore

  if (params.categoryId === -1) where.categoryId = null;
  else if (params.categoryId != null) where.categoryId = params.categoryId;

  // false 也是有效筛选（只看非精选），不能写成 `if (params.featured)`。
  if (params.featured !== undefined) where.isFeatured = params.featured;

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    if (params.searchScope === 'all') {
      where.OR = [
        { title: { contains: q } },
        { description: { contains: q } },
        { id: q }, // 直接粘一个 UUID 精确命中
        { author: { is: { username: { contains: q } } } },
        // 正文在 1:1 的 BlogContent 表里，要跨表过滤
        { content: { is: { content: { contains: q } } } },
      ];
    } else {
      where.title = { contains: q };
    }
  }

  const [total, blogs] = await Promise.all([
    prisma.blog.count({ where }),
    prisma.blog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * perPage,
      take: perPage,
      select: {
        id: true,
        title: true,
        description: true,
        createdAt: true,
        ignore: true,
        isFeatured: true,
        likesCount: true,
        commentsCount: true,
        fishCount: true,
        categoryId: true,
        authorId: true,
        author: { select: { username: true } },
        category: {
          select: { id: true, name: true, parentId: true, parent: { select: { name: true } } },
        },
      },
    }),
  ]);

  const pages = Math.max(1, Math.ceil(total / perPage));
  return { blogs, total, page, perPage, pages, hasPrev: page > 1, hasNext: page < pages };
}

/**
 * 批量下载原文的取数：按传入 id 顺序返回（含已软删文章 —— 管理员选中什么就导出什么）。
 *
 * 只读、不筛 `ignore`：删文与下载是两件事，下载入口不该因为「刚好在两步之间被删」
 * 而静默少一篇。格式化 / 文件名 / 打包都在 admin-blog-export.ts，本函数只管取数。
 * 找不到的 id 直接跳过（路由按剩余条数决定给 .md 还是 .zip）。
 */
export async function listBlogsForExport(ids: string[]) {
  const rows = await prisma.blog.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      title: true,
      description: true,
      createdAt: true,
      visibility: true,
      isFeatured: true,
      likesCount: true,
      commentsCount: true,
      author: { select: { username: true } },
      category: {
        select: { name: true, parentId: true, parent: { select: { name: true } } },
      },
      content: { select: { content: true, updatedAt: true } },
    },
  });

  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is NonNullable<typeof row> => row !== undefined);
}

/** 设置精选状态。 */
export async function setBlogFeatured(
  blogId: string,
  isFeatured: boolean
): Promise<ServiceResult<{ id: string; isFeatured: boolean }>> {
  const blog = await prisma.blog.findUnique({ where: { id: blogId }, select: { id: true } });
  if (!blog) return { ok: false, message: '文章不存在' };
  await prisma.blog.update({ where: { id: blogId }, data: { isFeatured } });
  return { ok: true, data: { id: blogId, isFeatured } };
}

/**
 * 软删除 / 恢复（ignore 字段）的写库动作 —— **无 reason、无审计、无通知**。
 *
 * ⚠️ 这不是管理端入口：管理员删文走 deleteBlogForAdmin（reason 必填 + 审计 + 通知），
 * 恢复走 restoreBlog（写 restore_blog 审计）。除 deleteBlogForAdmin 内部的软删调用
 * 之外，唯一的直接调用点是作者自删（/api/blogs/:id 的 DELETE：不强制理由、不写
 * 日志、不通知）。
 * 管理端 PATCH {ignore} 也**不**直接调它 —— 那会让「必填理由 / 记日志 / 通知作者」
 * 出现第二份残缺实现：同一路由的 DELETE 三件套齐全，PATCH 却无理由、无审计、
 * 不通知作者，/audit 上查无此事。
 */
export async function setBlogIgnore(
  blogId: string,
  ignore: boolean
): Promise<ServiceResult<{ id: string; ignore: boolean }>> {
  const blog = await prisma.blog.findUnique({ where: { id: blogId }, select: { id: true } });
  if (!blog) return { ok: false, message: '文章不存在' };
  await prisma.blog.update({ where: { id: blogId }, data: { ignore } });
  await refreshPublicBlogSearch(blogId);
  return { ok: true, data: { id: blogId, ignore } };
}

/**
 * 管理员删他人文章：软删 + 审计日志 + 通知作者。**reason 必填**。
 *
 * 网页端 DELETE 与 PATCH {ignore:true}、以及 `npm run cli -- blog delete` 都走这条
 * 路径 —— 否则「必填理由 / 记日志 / 通知作者」这三件事会有第二份实现，而漏掉任何
 * 一件都是静默的（作者不知道自己文章被删了，或者 /audit 上查无此事）。
 *
 * 作者本人删自己的文章走另一条路（/api/blogs/:id：不强制理由、不写日志、不通知）。
 */
export async function deleteBlogForAdmin(
  blogId: string,
  actor: { id: string; role: string },
  reason: string
): Promise<AdminResult<{ id: string; ignore: boolean }>> {
  const trimmed = (reason ?? '').trim();
  if (!trimmed) return { ok: false, code: 400, message: '请填写删除原因' };

  const blog = await prisma.blog.findFirst({
    where: { id: blogId, ignore: false },
    select: { id: true, authorId: true, title: true },
  });
  if (!blog) return { ok: false, code: 404, message: '文章不存在' };

  const result = await setBlogIgnore(blogId, true);
  if (!result.ok) return { ok: false, code: 404, message: result.message };

  // 审计日志（对齐 comment-service：审计失败不影响删除结果）
  try {
    await logAdminAction({
      action: 'delete_blog',
      adminId: actor.id,
      targetUserId: blog.authorId,
      objectType: 'blog',
      objectId: blogId,
      reason: trimmed,
    });
  } catch {
    /* 审计写入失败吞掉：日志失败不该让删除本身回滚 */
  }

  // 通知作者（管理员删自己的文章不通知自己 —— 自己删自己没什么可通知的；
  // 审计日志仍然照写）
  if (blog.authorId !== actor.id) {
    try {
      await sendNotification({
        recipientId: blog.authorId,
        action: '文章删除',
        actorId: actor.id,
        objectType: 'blog',
        objectId: blogId,
        detail: `你的文章《${blog.title}》已被管理员删除。理由：${trimmed}`,
      });
    } catch {
      /* 通知失败不影响删除结果 */
    }
  }

  return { ok: true, message: '文章已删除', id: blogId, ignore: true };
}

/**
 * 恢复软删的文章（ignore=false）+ 审计日志。
 *
 * 网页 PATCH {ignore:false} 与 `npm run cli -- blog restore` 都走这里，两处都留
 * restore_blog 审计 —— 恢复不是「无害操作」：没有那一笔，网页端恢复一场误删、
 * 或运维删了再恢复，在 /audit（网页公示面）与 CLI audit log（内部面）上都不可见。
 * 不要直接调 setBlogIgnore(id,false) 做管理端恢复，那会漏掉这条审计。
 *
 * 注：恢复文章**不需要**连带恢复评论 —— 删文章从来没动过评论（BlogComment 的
 * isDeleted 一直是 false，只是随文章一起从列表里消失了）。
 */
export async function restoreBlog(
  blogId: string,
  actor: { id: string; role: string },
  reason?: string
): Promise<AdminResult<{ id: string }>> {
  const blog = await prisma.blog.findUnique({
    where: { id: blogId },
    select: { id: true, authorId: true, ignore: true },
  });
  if (!blog) return { ok: false, code: 404, message: '文章不存在' };
  if (!blog.ignore) return { ok: false, code: 400, message: '该文章未被删除' };

  await prisma.blog.update({ where: { id: blogId }, data: { ignore: false } });
  await refreshPublicBlogSearch(blogId);

  try {
    await logAdminAction({
      action: 'restore_blog',
      adminId: actor.id,
      targetUserId: blog.authorId,
      objectType: 'blog',
      objectId: blogId,
      reason: (reason ?? '').trim() || null,
    });
  } catch {
    /* 审计写入失败不影响恢复结果 */
  }

  return { ok: true, message: '已恢复文章', id: blogId };
}

/** 改栏目。categoryId=null → 未分类。 */
export async function setBlogCategory(
  blogId: string,
  categoryId: number | null
): Promise<ServiceResult<{ id: string; categoryId: number | null; categoryName: string }>> {
  const blog = await prisma.blog.findUnique({ where: { id: blogId }, select: { id: true } });
  if (!blog) return { ok: false, message: '文章不存在' };

  if (categoryId != null) {
    const cat = await prisma.category.findFirst({
      where: { id: categoryId, isActive: true },
      select: { id: true },
    });
    if (!cat) return { ok: false, message: '选择的栏目不存在' };
  }

  await prisma.blog.update({ where: { id: blogId }, data: { categoryId } });
  const name = categoryId != null
    ? (await prisma.category.findUnique({ where: { id: categoryId }, select: { name: true } }))?.name ?? '未分类'
    : '未分类';
  return { ok: true, data: { id: blogId, categoryId, categoryName: name } };
}
