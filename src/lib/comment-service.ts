// ─────────────────────────────────────────────────────────────────────────────
// comment-service.ts — 评论业务逻辑
//
// 楼中楼：parentId（直接父级）+ rootId（顶层评论串）。软删除：isDeleted=true。
// 列表时构建树并丢弃「无子评论的已删除叶子」（否则会看到一排 [该评论已删除] 占位）。
// 计数在事务内按「未删除数」重算。
//
// 【正文与附件的存储口径】
//   · content      —— 正文**原文**（Markdown 源）。下发到前端由 comment-markdown.ts
//                     渲染；注意它是用户输入，前端必须走那条净化管线，绝不直接 innerHTML。
//   · contentHtml  —— 服务端转义的纯文本 + <br>。**站内已不再用它渲染**，它保留给
//                     spider API（外部只读接口，不能让它因为站内换了渲染方式而被打碎）
//                     以及「没跑 JS」时的降级形态。
//   · imageId / quoteBlogId —— 附件（图床图片 / 引用博客）。只存引用不存快照，
//                     读时按当前行解析，缺失给占位 —— 与 chat_messages 同策略。
//
// ⚠️ 依赖 Prisma 6 的 findMany/orderBy，不依赖 DOM；Markdown 渲染全在前端
//    （服务端没有 window，DOMPurify 会静默降级 —— 见 rich-text.ts 防线 5）。
// ─────────────────────────────────────────────────────────────────────────────

import { prisma } from './db';
import { COMMENT_TEXT_MAX, COMMENT_CAPTION_MAX } from './comment-shared';
import { nowForDb } from './db-time';
import { hasAdminRights, isCoreUser } from './auth';
import { rateLimit, RULES } from './rate-limit';
import { sendNotification } from './notification-service';
import { extractMentions } from './mention-shared';
import { logAdminAction } from './admin-user-service';
import { avatarUrl } from './avatar-refs';
import { frameUrlFor } from './frame-service';
import { pseudonymAvatarUrl, pseudonymForSeq, resolvePseudonymSeqTx } from './anon-identity';
import type { Prisma } from '@prisma/client';

// ── 序列化输出（snake_case —— 前端直接消费这个形状，别改成 camelCase）────────

/** 评论引用的图床图片（读时解析；图被软删 → null，由 image_missing 说明）。 */
export interface CommentImageDTO {
  id: string;
  url: string;
  mime_type: string;
}

/** 评论引用的博客（读时按当前 Blog 行解析，不存快照 —— 对齐 ChatBlogDTO）。 */
export interface CommentBlogDTO {
  id: string;
  title: string;
  description: string;
  author: string | null; // 作者 username
  updated_at: string | null; // ISO
}

/**
 * 评论序列化的**公共部分** —— 站内评论树（本文件）与爬虫扁平列表
 * （spider-service.ts）共用同一份实现。
 *
 * 【为什么单拆一层】爬虫接口是**对外契约**（使用方是站外机器人；它现在需 core+ 登录，
 * 但契约本身仍不该跟着站内改），它只需要这里列出的这些字段，且**不该**因为站内给评论
 * 加了 content / image / blog 就跟着变形状。此前两边各写一份序列化，逻辑逐字重复 ——
 * 改了一处另一边不会变，而且看代码很难发现。现在：公共部分唯一，各自只加自己的字段。
 */
export interface CommentBaseDTO {
  id: string;
  blog_id: string;
  author: {
    id: string | null;
    username: string | null;
    is_admin: boolean;
    avatar_url: string | null;
    /**
     * 头像框贴图地址；null = 没戴 / 已过期 / 素材缺失 / **匿名评论**（化名头像不戴框）。
     * **判定已在服务层做完**。
     */
    frame_url: string | null;
  };
  parent_id: string | null;
  root_id: string | null;
  /** 服务端转义的纯文本 + <br>：spider API 与无 JS 降级用；站内不用它渲染。 */
  content_html: string;
  status: string | null;
  is_deleted: boolean;
  likes_count: number;
  created_at: string | null;
  updated_at: string | null;
}

/** `serializeCommentBase` 只读这些列 —— 两边各自的行类型都满足它。 */
export interface CommentBaseRow {
  id: string;
  blogId: string;
  parentId: string | null;
  rootId: string | null;
  contentHtml: string | null;
  status: string | null;
  isDeleted: boolean | null;
  likesCount: number | null;
  createdAt: Date | null;
  updatedAt: Date | null;
  /**
   * 化名序号（非空 ⇔ 匿名评论），见 prisma schema 的 anonSeq。
   *
   * ⚠️ **刻意是必填**（同下面 author 里那两列装备列的理由）：漏 select 的调用方
   * 会当场 tsc 报错，而不是静默地把一条匿名评论**按真名下发** —— 那是最坏的一种坏法
   *（页面照常渲染、用户名对得上、没有任何报错，但匿名承诺已经破了）。
   */
  anonSeq: number | null;
  author: {
    id: string;
    username: string;
    role: string;
    archivedAt?: Date | null;
    /**
     * 装备两列 —— 只为下面算 `frame_url`。
     *
     * ⚠️ **刻意是必填**（不是可选的）：漏 select 的调用方会当场 tsc 报错，
     * 而不是静默地永远不显示框 —— 后者是这条链路上最难发现的一种坏法
     *（页面照常渲染，只是那个人没有框，没有日志、没有 500）。
     */
    equippedFrameKey: string | null;
    equippedFrameExpiresAt: Date | null;
  } | null;
}

export interface CommentNode extends CommentBaseDTO {
  /**
   * 正文原文（Markdown 源）。前端必须经 renderCommentMarkdown 净化后渲染 ——
   * 它是用户输入，直接 innerHTML 等于开存储型 XSS。
   */
  content: string;
  /** 引用的图床图片；软删的评论一律为 null（连同 blog 一起抹掉）。 */
  image: CommentImageDTO | null;
  /** imageId 有值但图缺失/已软删 → 前端给 [图片已删除] 占位。 */
  image_missing: boolean;
  blog: CommentBlogDTO | null;
  /** quoteBlogId 有值但博客缺失/已软删 → 前端给 [博客已删除] 占位。 */
  blog_missing: boolean;
  /**
   * 当前**查看者**有没有赞过这条。⚠️ 不在 CommentBaseDTO 里 —— 它是随人而变的，
   * 而公共部分是**与调用者无关的公开 DTO**（爬虫接口的对外契约）。把 liked 加进去
   * 等于凭空改变对外契约（tests/service/spider-comment.test.ts 会挡住）。
   *
   * 别把「爬虫接口现在需 core+ 登录」当成放宽它的理由：**拿得到会话，不代表公开 DTO
   * 要跟着调用者变**。这两件事是正交的。
   * 已删除的评论一律 false（不可点赞）。
   */
  liked: boolean;
  /**
   * 这条评论是不是**自己**发的。⚠️ 与 `liked` 一样是**随查看者而变**的字段，
   * 所以不住在 CommentBaseDTO（那是与调用者无关的对外契约）。
   *
   * 【为什么不能拿 author.id 去比】匿名评论的 author.id 恒为 null（真 id 一旦下发，
   * 读者点开 /u/<id> 就把他认出来了）。于是「这条是我的吗」只能由服务端算好告诉前端 ——
   * 少了它，匿名评论的作者**删不掉自己的评论**（按钮不出现），而且静默。
   */
  is_mine: boolean;
  /** 是否匿名评论（化名由 author.username 给出）。前端据此决定要不要标「匿名」。 */
  anonymous: boolean;
  /** 是否被文章作者置顶（仅未删除的根评论可能为 true；支持多条置顶）。 */
  pinned: boolean;
  children: CommentNode[];
}

const DELETED_PLACEHOLDER = '[该评论已删除]';

// 字数上限是前后端共用的纯数据，定义在 comment-shared.ts（客户端组件 import 本文件
// 会把 prisma / next/headers 打进浏览器包 —— 那个文件头解释了为什么）。这里 re-export
// 只是为了让服务端调用方少一个 import。
export { COMMENT_TEXT_MAX, COMMENT_CAPTION_MAX } from './comment-shared';

export const COMMENT_MENTION_ACTION = '评论提及';

// HTML 转义：& < > " ' → 实体。引号用数字实体（&#34; / &#39;）—— 库里存量的
// contentHtml 就是这个形式，换写法会让新旧两批数据的转义口径不一致。
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&#34;')
    .replace(/'/g, '&#39;');
}

/** 评论内容 → contentHtml：仅转义 + 换行转 <br>（不支持 Markdown）。 */
export function toContentHtml(content: string): string {
  return escapeHtml(content).replace(/\n/g, '<br>');
}

// Prisma 行的最小选择集（含作者用于序列化；附件只取 id，读时批量解析）
const commentSelect = {
  id: true,
  blogId: true,
  authorId: true,
  parentId: true,
  rootId: true,
  content: true,
  contentHtml: true,
  imageId: true,
  quoteBlogId: true,
  status: true,
  isDeleted: true,
  likesCount: true,
  anonSeq: true,
  pinnedAt: true,
  createdAt: true,
  updatedAt: true,
  author: {
    select: {
      id: true,
      username: true,
      role: true,
      archivedAt: true,
      equippedFrameKey: true,
      equippedFrameExpiresAt: true,
    },
  },
} satisfies Prisma.BlogCommentSelect;

type CommentRow = Prisma.BlogCommentGetPayload<{ select: typeof commentSelect }>;

/**
 * 序列化的公共部分（站内树与爬虫扁平列表共用，见 CommentBaseDTO 的说明）。
 *
 * ⚠️ 软删的评论在这里就把 content_html 换成占位文案 —— 这是**唯一**一处，
 * 两个调用方自动都拿到「不泄露原文」的行为。
 */
export function serializeCommentBase(c: CommentBaseRow): CommentBaseDTO {
  const archived = !!c.author?.archivedAt;
  const deleted = !!c.isDeleted || archived;

  // ── 匿名评论：**只在这里**把真实身份换成化名 ──────────────────────────────
  // 站内评论树与 spider 对外接口都走这一个函数，所以这一处换掉，两条路一起生效。
  // 三件必须一起做的事（少一件就是破诺）：
  //   id → null      真 UUID 一落地，读者点开 /u/<id> 就认出人了；而且它还会被前端
  //                  拿去拼头像与资料链接。置 null 之后前端自然走「无账号」那条渲染支路。
  //   username → 化名 由冻在行上的序号纯函数推出（见 anon-identity.ts）。
  //   is_admin → false  真值会把「这条匿名评论是管理员发的」告诉所有人。
  //   avatar_url → 按化名哈希的 identicon；frame_url → null（框也是一种身份指纹）。
  // 注意 deleted 与否不影响这几个分支：软删只抹正文，不换署名。
  if (c.anonSeq !== null && c.anonSeq !== undefined) {
    const pseudonym = pseudonymForSeq(c.anonSeq);
    return {
      id: c.id,
      blog_id: c.blogId,
      author: {
        id: null,
        username: pseudonym,
        is_admin: false,
        avatar_url: pseudonymAvatarUrl(pseudonym),
        frame_url: null,
      },
      parent_id: c.parentId,
      root_id: c.rootId,
      content_html: deleted ? DELETED_PLACEHOLDER : c.contentHtml ?? '',
      status: c.status,
      is_deleted: deleted,
      likes_count: c.likesCount ?? 0,
      created_at: c.createdAt ? c.createdAt.toISOString() : null,
      updated_at: c.updatedAt ? c.updatedAt.toISOString() : null,
    };
  }

  return {
    id: c.id,
    blog_id: c.blogId,
    author: {
      id: archived ? null : c.author?.id ?? null,
      username: archived ? '已删除用户' : c.author?.username ?? null,
      is_admin: !archived && c.author ? hasAdminRights(c.author) : false,
      avatar_url: !archived && c.author ? avatarUrl(c.author.id) : null,
      // 作者已注销 → frameUrlFor(null) → null，组件据此不渲染框
      frame_url: archived ? null : frameUrlFor(c.author),
    },
    parent_id: c.parentId,
    root_id: c.rootId,
    content_html: deleted ? DELETED_PLACEHOLDER : c.contentHtml ?? '',
    status: c.status,
    is_deleted: deleted,
    likes_count: c.likesCount ?? 0,
    created_at: c.createdAt ? c.createdAt.toISOString() : null,
    updated_at: c.updatedAt ? c.updatedAt.toISOString() : null,
  };
}

function serializeRow(c: CommentRow): CommentNode {
  const deleted = !!c.isDeleted || !!c.author?.archivedAt;
  return {
    ...serializeCommentBase(c),
    // ★ 软删即抹掉原文 ★ 与 content_html 同一口径：保留的已删节点（有子评论）只显示
    // 占位文案。若这里下发 content，前端渲染出来等于「删了等于没删」，且与原设计
    // 「不泄露原文」直接冲突（tests/service/comment-service.test.ts 有专门用例）。
    content: deleted ? DELETED_PLACEHOLDER : c.content ?? '',
    // 附件默认空，由 attachAttachments 批量填（软删的一律保持 null，同 content）
    image: null,
    image_missing: false,
    blog: null,
    blog_missing: false,
    // liked / is_mine 都随人而变，由 attachViewerState 按查看者批量填；
    // 未登录时两者恒为 false，软删节点也不参与（没有可点的按钮）
    liked: false,
    is_mine: false,
    anonymous: c.anonSeq !== null && c.anonSeq !== undefined,
    pinned: !deleted && c.parentId === null && c.pinnedAt !== null,
    children: [],
  };
}

/** 深度优先展平成数组（建树之后用它收集整棵树的附件 id）。 */
function flatten(nodes: CommentNode[], out: CommentNode[] = []): CommentNode[] {
  for (const n of nodes) {
    out.push(n);
    flatten(n.children, out);
  }
  return out;
}

/**
 * 批量解析附件（图床图片 / 引用博客）并**就地**写回节点。
 *
 * 【为什么批量】评论区一次要下发整棵树（可能上百条），逐条查图 / 查博客就是 N+1。
 * 这里把整棵树的 imageId / quoteBlogId 去重后各查一次，与 chat-service 的
 * attachImagesAndReplies 同一套做法。
 *
 * 缺失语义：id 有值但行不存在或已软删 → *_missing=true 让前端出占位，而不是静默
 * 当成「没有附件」（否则用户会以为引用丢了）。软删的评论一律不解析附件 —— 与
 * chat-service「软删即抹掉附件」一致，否则删掉的图仍能点开看原图。
 */
async function attachAttachments(nodes: CommentNode[], rows: CommentRow[]): Promise<void> {
  if (!nodes.length) return;
  const byId = new Map(rows.map((r) => [r.id, r]));

  const imageIds = [
    ...new Set(
      rows
        .filter((r) => !(r.isDeleted ?? false))
        .map((r) => r.imageId)
        .filter((v): v is string => !!v)
    ),
  ];
  const quoteIds = [
    ...new Set(
      rows
        .filter((r) => !(r.isDeleted ?? false))
        .map((r) => r.quoteBlogId)
        .filter((v): v is string => !!v)
    ),
  ];

  const imageMap = new Map<string, { id: string; mimeType: string }>();
  if (imageIds.length) {
    const imgs = await prisma.imageHosting.findMany({
      where: { id: { in: imageIds }, ignore: false },
      select: { id: true, mimeType: true },
    });
    for (const i of imgs) imageMap.set(i.id, i);
  }

  const blogMap = new Map<
    string,
    {
      id: string;
      title: string;
      description: string;
      author: { username: string } | null;
      content: { updatedAt: Date | null } | null;
    }
  >();
  if (quoteIds.length) {
    const blogs = await prisma.blog.findMany({
      where: { id: { in: quoteIds }, ignore: false },
      select: {
        id: true,
        title: true,
        description: true,
        author: { select: { username: true } },
        content: { select: { updatedAt: true } },
      },
    });
    for (const b of blogs) blogMap.set(b.id, b);
  }

  for (const node of flatten(nodes)) {
    const row = byId.get(node.id);
    if (!row) continue;
    const deleted = !!row.isDeleted || !!row.author?.archivedAt;
    const img = row.imageId ? imageMap.get(row.imageId) : undefined;
    const blog = row.quoteBlogId ? blogMap.get(row.quoteBlogId) : undefined;
    node.image =
      !deleted && img
        ? { id: img.id, url: `/api/images/${img.id}/raw`, mime_type: img.mimeType }
        : null;
    node.image_missing = !deleted && !!row.imageId && !img;
    node.blog =
      !deleted && blog
        ? {
            id: blog.id,
            title: blog.title,
            description: blog.description,
            author: blog.author?.username ?? null,
            updated_at: blog.content?.updatedAt ? blog.content.updatedAt.toISOString() : null,
          }
        : null;
    node.blog_missing = !deleted && !!row.quoteBlogId && !blog;
  }
}

/** 递归移除「无子评论的已删除评论」（有子评论的保留成占位，见 DELETED_PLACEHOLDER）。 */
function filterDeletedLeaves(nodes: CommentNode[]): CommentNode[] {
  const result: CommentNode[] = [];
  for (const node of nodes) {
    node.children = filterDeletedLeaves(node.children);
    if (node.is_deleted && node.children.length === 0) continue;
    result.push(node);
  }
  return result;
}

/**
 * 按查看者批量填 `liked` 与 `is_mine`（未登录传 null → 全部保持 false）。
 *
 * 与 attachAttachments 同样是「一次查完整棵树」的批量做法 —— 评论树可能上百条，
 * 逐条查 CommentLike 就是 N+1。已删除的评论**不查也不标**：它们不可点赞
 * （toggleCommentLike 对软删一律 notFound），也没有删除按钮，前端不给按钮。
 *
 * 【为什么 is_mine 必须服务端算】匿名评论的 author.id 是 null（真 id 不下发），
 * 前端没法拿它跟 currentUserId 比 —— 见 CommentNode.is_mine 的说明。
 */
async function attachViewerState(
  nodes: CommentNode[],
  rows: CommentRow[],
  viewerId: string | null
): Promise<void> {
  if (!viewerId) return;
  const targets = flatten(nodes).filter((n) => !n.is_deleted);
  if (!targets.length) return;

  // is_mine 走真实 authorId（匿名与否都一样 —— author_id 一直是真身）。
  const authorById = new Map(rows.map((r) => [r.id, r.authorId]));
  for (const n of targets) n.is_mine = authorById.get(n.id) === viewerId;

  const likes = await prisma.commentLike.findMany({
    where: { userId: viewerId, deleted: false, commentId: { in: targets.map((n) => n.id) } },
    select: { commentId: true },
  });
  const likedIds = new Set(likes.map((l) => l.commentId));
  for (const n of targets) n.liked = likedIds.has(n.id);
}

/**
 * 获取某文章的评论树（status='approved'，含已删除节点参与建树，
 * 最后丢弃无子的已删除叶子）。输入已按 createdAt 升序，天然保序。
 *
 * @param viewerId 查看者 id，只影响每条评论的 `liked`。评论内容本身是公开的，对所有
 *                 读者一致（GET 路由需 core+ 登录，但保留 null 分支供内部调用与测试）。
 */
export async function listCommentsForBlog(
  blogId: string,
  viewerId: string | null = null
): Promise<CommentNode[]> {
  const rows = await prisma.blogComment.findMany({
    where: { blogId, status: 'approved' },
    orderBy: { createdAt: 'asc' },
    select: commentSelect,
  });
  if (rows.length === 0) return [];

  const idToNode = new Map<string, CommentNode>();
  for (const r of rows) idToNode.set(r.id, serializeRow(r));

  const roots: CommentNode[] = [];
  for (const r of rows) {
    const node = idToNode.get(r.id)!;
    const parent = r.parentId ? idToNode.get(r.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  await attachAttachments(roots, rows);
  await attachViewerState(roots, rows, viewerId);
  return filterDeletedLeaves(roots);
}

// ── 创建 ─────────────────────────────────────────────────────────────────────

export interface CreateCommentInput {
  blogId: string;
  authorId: string;
  content: string;
  parentId?: string | null;
  /** 引用的图床图片 id（须属于作者本人且未软删）。 */
  imageId?: string | null;
  /** 引用的博客 id（须存在且未软删）。 */
  quoteBlogId?: string | null;
  /**
   * 以化名发表（评论区输入框里的「匿名」勾选项）。
   * 是否允许由**文章作者**决定（Blog.allowAnonymousComments，默认允许）—— 这里只传意图，
   * 校验在下面的事务里做（要读文章那一行）。
   */
  anonymous?: boolean;
}

export type CreateCommentResult =
  | { ok: true; comment: CommentNode }
  | {
      ok: false;
      error:
        | 'rateLimited'
        | 'notFound'
        | 'empty'
        | 'tooLong'
        | 'captionTooLong'
        | 'imageInvalid'
        | 'blogInvalid'
        | 'parentInvalid'
        /** 作者关掉了这篇文章的匿名评论。 */
        | 'anonymousDisabled';
      message: string;
    };

/**
 * 创建评论。
 * 调用方负责登录 / 禁言校验；此处负责频率限制、内容与附件校验、建 root_id、维护冗余计数，
 * 以及匿名评论的**服务端闸门**与化名分配（见 CreateCommentInput.anonymous）。
 */
export async function createComment(input: CreateCommentInput): Promise<CreateCommentResult> {
  const { blogId, authorId, parentId } = input;

  // 每日频率限制（对齐 RULES.commentDaily，按用户键）
  const daily = rateLimit(`comment:d:${authorId}`, RULES.commentDaily);
  if (!daily.allowed) {
    // 条数从常量取，不写死 —— 文案里出现数字就必须与 RULES 同源，否则改配额时
    // 这句会静默地说错（此前就是这么漂的：常量改了、文案还写着旧数）。
    return {
      ok: false,
      error: 'rateLimited',
      message: `今日评论已达上限（${RULES.commentDaily.limit}条），请明日再试`,
    };
  }

  const content = (input.content ?? '').trim();
  const imageId = input.imageId || null;
  const quoteBlogId = input.quoteBlogId || null;
  // 附件消息允许空正文（对齐讨论：引用一张图 / 一篇文章本身就是一条完整表达）
  const isAttach = !!imageId || !!quoteBlogId;

  // 校验一律放在事务外：事务里只做写入，别让额外的读把 SQLite 写锁多占几毫秒
  // （写锁争用是这套单进程 SQLite 的老毛病，见 docs/architecture.md）。
  if (!isAttach) {
    if (!content) return { ok: false, error: 'empty', message: '评论内容不能为空' };
    if (content.length > COMMENT_TEXT_MAX) {
      return { ok: false, error: 'tooLong', message: `评论内容不能超过${COMMENT_TEXT_MAX}字` };
    }
  } else {
    // 带附件时按图注档限长：图片 + 2000 字在一条评论里排版会很难看（与讨论同口径）
    if (content.length > COMMENT_CAPTION_MAX) {
      return {
        ok: false,
        error: 'captionTooLong',
        message: `图片或引用评论不能超过${COMMENT_CAPTION_MAX}字`,
      };
    }
    if (imageId) {
      // 必须是自己传的图：否则可以引用别人的图（乃至猜 id 探测未公开的图）。
      // 与 chat-service.sendMessage 的 imageInvalid 判定逐字对齐。
      const img = await prisma.imageHosting.findUnique({
        where: { id: imageId },
        select: { id: true, authorId: true, ignore: true },
      });
      if (!img || img.ignore || img.authorId !== authorId) {
        return { ok: false, error: 'imageInvalid', message: '图片不存在或不属于你，请重新上传' };
      }
    }
    if (quoteBlogId) {
      const blog = await prisma.blog.findFirst({
        where: { id: quoteBlogId, ignore: false },
        select: { id: true },
      });
      if (!blog) return { ok: false, error: 'blogInvalid', message: '引用的博客不存在或已删除' };
    }
  }

  const contentHtml = toContentHtml(content);
  const now = nowForDb();
  const id = crypto.randomUUID();

  const anonymous = input.anonymous === true;

  try {
    const node = await prisma.$transaction(async (tx) => {
      // 带出 title/authorId 供事务提交后发通知；匿名评论还要这一行判「这篇让不让匿名」
      const blog = await tx.blog.findFirst({
        where: { id: blogId, ignore: false },
        select: { id: true, title: true, authorId: true, allowAnonymousComments: true },
      });
      if (!blog) return { notFound: true as const };

      // 匿名闸门在**服务端**：前端把勾选项藏起来只是体验，接口才是边界
      //（档位/开关类判定的老规矩 —— 页面与接口同档，见 docs/architecture.md §8）。
      if (anonymous && !blog.allowAnonymousComments) {
        return { anonymousDisabled: true as const };
      }

      let resolvedParentId: string | null = null;
      let rootId: string | null = null;
      let parentAuthorId: string | null = null;
      if (parentId) {
        const parent = await tx.blogComment.findUnique({
          where: { id: parentId },
          select: { id: true, blogId: true, rootId: true, isDeleted: true, authorId: true },
        });
        if (!parent || parent.blogId !== blogId || parent.isDeleted) {
          return { parentInvalid: true as const };
        }
        resolvedParentId = parent.id;
        rootId = parent.rootId ?? parent.id;
        parentAuthorId = parent.authorId;
      }

      // 化名序号：首次匿名评论时分配，之后恒定复用（同一篇文章内每人一个号）。
      // 与评论插入**同一个事务** —— 评论写失败时，刚发的号跟着回滚，不留空洞。
      const anonSeq = anonymous ? await resolvePseudonymSeqTx(tx, blogId, authorId) : null;

      const created = await tx.blogComment.create({
        data: {
          id,
          blogId,
          authorId,
          parentId: resolvedParentId,
          rootId,
          content,
          contentHtml,
          imageId,
          quoteBlogId,
          status: 'approved',
          isDeleted: false,
          likesCount: 0,
          anonSeq,
          createdAt: now,
          updatedAt: now,
        },
        select: commentSelect,
      });

      const commentsCount = await tx.blogComment.count({ where: { blogId, isDeleted: false, author: { archivedAt: null } } });
      // lastCommentAt 已停写（2026-11）：列与索引保留历史值，当前没有任何读者。
      await tx.blog.update({ where: { id: blogId }, data: { commentsCount } });

      return {
        row: created,
        notify: {
          blogTitle: blog.title,
          blogAuthorId: blog.authorId,
          parentAuthorId,
        },
      };
    });

    if ('notFound' in node) return { ok: false, error: 'notFound', message: '文章不存在' };
    if ('anonymousDisabled' in node) {
      return { ok: false, error: 'anonymousDisabled', message: '本文作者已关闭匿名评论' };
    }
    if ('parentInvalid' in node) return { ok: false, error: 'parentInvalid', message: '父评论不存在或已删除' };

    // 发送通知：
    //   回复 → 通知被回复者；顶层 → 通知文章作者；两者都排除「自己评自己」。
    // 通知失败不影响主流程（评论已提交成功），故整体 try/catch 吞掉。
    //
    // 【匿名评论绝不把 actorId 传真身】通知行里的 actorId 会被 /notifications 渲染成
    // 「用户名 + /u/<id> 链接」，收件人（文章作者或被回复的人）点一下就认出人来了 ——
    // 评论树那边把 id 抹掉、这边不抹，等于没匿。所以匿名时 actorId 传 null
    // （渲染成「系统」），身份改由 detail 文案里的**化名**交代（化名本来就在评论区公开）。
    // 别改成「把化名塞进 actorId」：那是个外键，指向 users(id)，会直接违例；
    // 也别改成「干脆不发」：那会让文章作者错过自己文章下的互动。
    const { blogTitle, blogAuthorId, parentAuthorId: pAuthor } = node.notify;
    const pseudonym =
      node.row.anonSeq !== null && node.row.anonSeq !== undefined
        ? pseudonymForSeq(node.row.anonSeq)
        : null;
    const actorId = pseudonym ? null : authorId;
    const who = pseudonym ? `匿名读者「${pseudonym}」` : '';
    const notified = new Set<string>([authorId]);
    try {
      if (pAuthor && pAuthor !== authorId) {
        await sendNotification({
          recipientId: pAuthor,
          action: '评论回复',
          actorId,
          objectType: 'blog',
          objectId: blogId,
          detail: pseudonym
            ? `${who}在《${blogTitle}》下回复了你的评论`
            : `你的评论在《${blogTitle}》下收到了回复`,
        });
        notified.add(pAuthor);
      } else if (!pAuthor && blogAuthorId && blogAuthorId !== authorId) {
        await sendNotification({
          recipientId: blogAuthorId,
          action: '文章评论',
          actorId,
          objectType: 'blog',
          objectId: blogId,
          detail: pseudonym
            ? `${who}评论了你的文章《${blogTitle}》`
            : `你的文章《${blogTitle}》收到了新评论`,
        });
        notified.add(blogAuthorId);
      }
    } catch {
      // 通知失败不影响评论本身（评论已落库，不回滚）
    }

    // @ 只在新评论创建时触发；同一人只发一次，并让已有的评论 / 回复通知优先。
    // 评论区本身仅 core+ 可读（即使文章对外公开也一样），所以只通知 core+。
    // 专注模式与禁言不影响阅读博客评论，不能照抄讨论大区的这两道闸门。
    try {
      const names = extractMentions(content);
      if (names.length) {
        const candidates = await prisma.user.findMany({
          where: { username: { in: names } },
          select: { id: true, role: true },
        });
        for (const recipient of candidates) {
          if (notified.has(recipient.id) || !isCoreUser(recipient)) continue;
          try {
            await sendNotification({
              recipientId: recipient.id,
              action: COMMENT_MENTION_ACTION,
              actorId,
              objectType: 'blog',
              objectId: blogId,
              detail: pseudonym
                ? `${who}在《${blogTitle}》的评论中提到了你`
                : `在《${blogTitle}》的评论中提到了你`,
              prefKey: null,
            });
          } catch (error) {
            console.error('[comment-service] @ 通知发送失败:', error);
          }
        }
      }
    } catch (error) {
      console.error('[comment-service] @ 通知取数失败:', error);
    }

    // 刚创建的这一条自带附件（若用户是「引用图 / 引用博客」提交的）—— 解析一次再返回，
    // 否则前端要等到下次整树刷新才看得见自己刚发的图。
    const comment = serializeRow(node.row);
    await attachAttachments([comment], [node.row]);
    // 刚发的这条一定是自己的（列表接口才会按查看者算 is_mine，这里只有一条、
    // 而且作者就是调用者本人）—— 不补这一下，POST 的返回值会说自己删不掉自己刚发的评论。
    comment.is_mine = true;
    return { ok: true, comment };
  } catch (e) {
    // 【不要把所有异常都洗成「文章不存在」】
    // 曾经这里是裸 `catch { return notFound }`：任何 DB 故障（外键冲突、磁盘错误、
    // 锁超时…）都会变成一个误导性的 404，且零日志 —— 真出事时排查会极其痛苦。
    // 实测过：传一个不存在的 authorId 会触发外键违例，却报「文章不存在」。
    //
    // 现在：已知的业务性外键违例（P2003，如 authorId 不存在）仍按 404 处理，
    // 其余一律记日志后上抛，让路由返回 500 并留下真实堆栈。
    if (isForeignKeyViolation(e)) {
      return { ok: false, error: 'notFound', message: '文章不存在' };
    }
    console.error(`[comment-service] createComment 失败（blogId=${blogId}, authorId=${authorId}）:`, e);
    throw e;
  }
}

/** Prisma 外键约束违例（P2003）。 */
function isForeignKeyViolation(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as Prisma.PrismaClientKnownRequestError).code === 'P2003'
  );
}

// ── 软删除 ───────────────────────────────────────────────────────────────────

export type DeleteActor = { id: string; role: string };

export type DeleteCommentResult =
  | { ok: true }
  | {
      ok: false;
      // reasonRequired / reasonTooLong：管理员删他人评论时的原因校验
      error: 'notFound' | 'forbidden' | 'reasonRequired' | 'reasonTooLong';
      message: string;
    };

/**
 * 软删除评论：作者本人或管理员可删。
 * 删除后重算文章未删除评论数（`lastCommentAt` 已停写，列与索引保留历史值）。
 *
 * @param reason 管理员删「他人」评论时必填（1..500）；作者删自己的可省略。
 *               该原因会写入 AdminActionLog —— /audit 公示与用户申诉依赖它。
 */
export async function softDeleteComment(
  commentId: string,
  actor: DeleteActor,
  reason?: string
): Promise<DeleteCommentResult> {
  const outcome = await prisma.$transaction(async (tx) => {
    const comment = await tx.blogComment.findUnique({
      where: { id: commentId },
      select: { id: true, blogId: true, authorId: true, isDeleted: true, anonSeq: true },
    });
    if (!comment || comment.isDeleted) {
      return { ok: false as const, error: 'notFound' as const, message: '评论不存在或已删除' };
    }

    const isAuthor = comment.authorId === actor.id;
    if (!isAuthor && !hasAdminRights(actor)) {
      return { ok: false as const, error: 'forbidden' as const, message: '无权删除该评论' };
    }

    // 管理员删「他人」评论时必须给出原因（1..500），作者删自己的不需要。
    const adminDeletingOthers = !isAuthor && hasAdminRights(actor);
    const trimmedReason = (reason ?? '').trim();
    if (adminDeletingOthers) {
      if (!trimmedReason) {
        return { ok: false as const, error: 'reasonRequired' as const, message: '请提供删除原因' };
      }
      if (trimmedReason.length > 500) {
        return { ok: false as const, error: 'reasonTooLong' as const, message: '删除原因过长（最多500字）' };
      }
    }

    await tx.blogComment.update({ where: { id: commentId }, data: { isDeleted: true, pinnedAt: null } });

    const commentsCount = await tx.blogComment.count({ where: { blogId: comment.blogId, isDeleted: false, author: { archivedAt: null } } });
    // lastCommentAt 停写（列与索引保留，见 createComment 处的说明）。
    await tx.blog.update({
      where: { id: comment.blogId },
      data: { commentsCount },
    });

    return {
      ok: true as const,
      audit: adminDeletingOthers
        ? {
            targetUserId: comment.authorId,
            blogId: comment.blogId,
            reason: trimmedReason,
            // 匿名评论：日志照公示（管理员确实做了这个动作、当事人仍可申诉），
            // 但**当事人身份不公开** —— 否则 /audit 详情页与 GET /api/audit 会把
            // 被删者的真实用户名贴出来，等于删一条匿名的就公开一次身份。
            // 运维 CLI（npm run cli -- audit）不看这个标志，照样显示真身。
            hideTarget: comment.anonSeq !== null && comment.anonSeq !== undefined,
          }
        : null,
    };
  });

  // 记录管理员操作日志（管理员删他人评论才记 —— 作者删自己的不进公示）。
  // 这条日志是 /audit 公示与申诉流程的数据来源 —— 缺了用户就无法申诉。
  //（运维 CLI 走的是同一条路径，只是它写下的日志标 internal：公示页看不到，
  //  那条路径下的用户因此也申诉不了 —— 见 docs/cli.md「审计身份」。）
  // 日志失败不回滚删除本身。
  if (outcome.ok && outcome.audit) {
    try {
      await logAdminAction({
        action: 'delete_comment',
        adminId: actor.id,
        targetUserId: outcome.audit.targetUserId,
        objectType: 'comment',
        objectId: commentId,
        reason: outcome.audit.reason || '违反规则',
        metadata: { blog_id: outcome.audit.blogId },
        hideTarget: outcome.audit.hideTarget,
      });
    } catch {
      /* 审计写入失败不影响删除结果（删除已落库，不回滚） */
    }
  }

  if (outcome.ok) return { ok: true };
  // 剥掉内部用的 audit 字段，只暴露对外契约
  const { ok, error, message } = outcome;
  return { ok, error, message };
}

// ── 恢复到未删除（软删的逆操作）───────────────────────────────────────────────
//
// 【为什么分成两个函数】内核与审计外壳必须分开，否则「申诉裁决通过 → 恢复评论」
// 会凭空多出一条审计日志：decideAppeal 自己写一条 decide_appeal，再调一个带审计的
// 恢复函数就又写一条。**一次操作只许一条日志**：网页路径的日志进 /audit 公示页，
// 多出来的行是用户可见的行为变化；后台运维（npm run cli）写的是内部日志，但这条
// 纪律不跟着可见性走 —— 翻账时「谁做了什么」得一行对一事。所以：
//   restoreCommentRow —— 纯变更，不写日志、不发通知（decideAppeal 用这个）
//   restoreComment    —— 变更 + 审计（运维 CLI 用这个）
//
// 【恢复是无损的】软删只翻 isDeleted 标志位，content / image 等列在库里原样保留
//（「抹掉正文」发生在序列化层，见 docs/architecture.md §8）。所以恢复回来的
// 评论是完整的，不需要备份。

export type RestoreCommentResult =
  | { ok: true }
  | {
      ok: false;
      error: 'notFound' | 'forbidden' | 'reasonRequired' | 'reasonTooLong';
      message: string;
    };

class RestoreCommentDenied extends Error {
  constructor(readonly result: Extract<RestoreCommentResult, { ok: false }>) { super(result.message); }
}

/**
 * 恢复软删评论的**内核**：isDeleted=false + 在同一事务内按「未删除评论数」重算
 * Blog.commentsCount（与 softDeleteComment 的计数口径完全一致；`lastCommentAt`
 * 已停写，列与索引保留历史值）。
 *
 * @returns 成功返回 { blogId, authorId, anonSeq }；评论不存在或本来就没被删 → null（幂等，不报错）
 */
export async function restoreCommentRow(
  commentId: string,
  authorize?: (row: { authorId: string }) => void
): Promise<{ blogId: string; authorId: string; anonSeq: number | null } | null> {
  return prisma.$transaction(async (tx) => {
    const comment = await tx.blogComment.findUnique({
      where: { id: commentId },
      select: { id: true, blogId: true, authorId: true, isDeleted: true, anonSeq: true },
    });
    if (!comment || !comment.isDeleted) return null;

    // CLI 外壳的权限和原因必须在同一事务内、任何写入之前校验；裁决内核已自行鉴权。
    authorize?.(comment);

    await tx.blogComment.update({ where: { id: comment.id }, data: { isDeleted: false } });

    const commentsCount = await tx.blogComment.count({
      where: { blogId: comment.blogId, isDeleted: false, author: { archivedAt: null } },
    });
    // lastCommentAt 停写（列与索引保留，见 createComment 处的说明）。
    await tx.blog.update({
      where: { id: comment.blogId },
      data: { commentsCount },
    });

    return { blogId: comment.blogId, authorId: comment.authorId, anonSeq: comment.anonSeq };
  });
}

/**
 * 管理员恢复评论：restoreCommentRow + 一条 restore_comment 审计日志。
 * 权限与 reason 口径镜像 softDeleteComment：恢复「他人」的评论需 reason 1..500。
 *
 * ⚠️ 只翻 isDeleted，**不动 status**：status ≠ 'approved' 的评论恢复后仍不会出现在
 *    评论区（status 是正交的另一个闸门，见 filterDeletedLeaves 附近的说明）。
 */
export async function restoreComment(
  commentId: string,
  actor: DeleteActor,
  reason?: string
): Promise<RestoreCommentResult> {
  const trimmedReason = (reason ?? '').trim();
  let adminRestoringOthers = false;
  let row;
  try {
    row = await restoreCommentRow(commentId, (comment) => {
      const isAuthor = comment.authorId === actor.id;
      if (!isAuthor && !hasAdminRights(actor)) {
        throw new RestoreCommentDenied({ ok: false, error: 'forbidden', message: '无权恢复该评论' });
      }
      adminRestoringOthers = !isAuthor && hasAdminRights(actor);
      if (adminRestoringOthers && !trimmedReason) {
        throw new RestoreCommentDenied({ ok: false, error: 'reasonRequired', message: '请提供恢复原因' });
      }
      if (adminRestoringOthers && trimmedReason.length > 500) {
        throw new RestoreCommentDenied({ ok: false, error: 'reasonTooLong', message: '恢复原因过长（最多500字）' });
      }
    });
  } catch (e) {
    if (e instanceof RestoreCommentDenied) return e.result;
    throw e;
  }
  if (!row) return { ok: false, error: 'notFound', message: '评论不存在或未被删除' };

  // 与删除路径同一口径：审计写入失败不回滚恢复本身
  if (adminRestoringOthers) {
    try {
      await logAdminAction({
        action: 'restore_comment',
        adminId: actor.id,
        targetUserId: row.authorId,
        objectType: 'comment',
        objectId: commentId,
        reason: trimmedReason,
        metadata: { blog_id: row.blogId },
        // 与删除同口径：匿名评论的恢复日志也照公示、但不公开当事人。
        hideTarget: row.anonSeq !== null,
      });
    } catch {
      /* 审计写入失败不影响恢复结果 */
    }
  }

  return { ok: true };
}

// ── 点赞切换 ─────────────────────────────────────────────────────────────────

export type ToggleLikeResult =
  | { liked: boolean; likesCount: number }
  | { notFound: true }
  | { rateLimited: true };

/**
 * 切换评论点赞（唯一约束 commentId+userId），维护 BlogComment.likesCount。
 *
 * 限频口径对齐 blog-service.toggleLike：先查存在性、再扣配额（刷不存在的 id 不该
 * 烧掉自己的点赞额度），规则值同 RULES.likeHourly / likeDaily。
 *
 * ⚠️ 但**计桶的键与博客点赞分开**（`comment-like:` 前缀）：共用 `like:h:${userId}`
 * 的话，给评论点赞会顶掉文章的额度、反之亦然 —— 那是「新增一个功能」顺带改变了
 * 既有行为，不该发生。
 *
 * 【为什么不发通知】博客点赞会通知作者，评论点赞刻意不发：一篇文章的评论可能被同一
 * 个人连赞多条，每条都推一次会把通知列表刷满。当前产品口径就是「评论点赞是轻互动，
 * 不进通知」。（若将来要改，需先定「同一人对同一篇文章的多条评论只发一条」之类的闸门。）
 */
export async function toggleCommentLike(commentId: string, userId: string): Promise<ToggleLikeResult> {
  const exists = await prisma.blogComment.findFirst({
    where: { id: commentId, isDeleted: false },
    select: { id: true },
  });
  if (!exists) return { notFound: true as const };

  const hourly = rateLimit(`comment-like:h:${userId}`, RULES.likeHourly);
  const daily = rateLimit(`comment-like:d:${userId}`, RULES.likeDaily);
  if (!hourly.allowed || !daily.allowed) return { rateLimited: true as const };

  return prisma.$transaction(async (tx) => {
    // 事务内再确认一次：并发下这条评论可能刚被软删
    if (!(await tx.user.findUnique({ where: { id: userId, archivedAt: null }, select: { id: true } }))) {
      return { notFound: true as const };
    }
    const comment = await tx.blogComment.findFirst({
      where: { id: commentId, isDeleted: false },
      select: { id: true },
    });
    if (!comment) return { notFound: true as const };

    const existing = await tx.commentLike.findUnique({
      where: { uq_comment_like_comment_user: { commentId, userId } },
    });

    let liked: boolean;
    if (existing) {
      liked = existing.deleted;
      await tx.commentLike.update({ where: { id: existing.id }, data: { deleted: !liked, deletedAt: liked ? null : nowForDb() } });
    } else {
      await tx.commentLike.create({ data: { commentId, userId, createdAt: nowForDb() } });
      liked = true;
    }

    const likesCount = await tx.commentLike.count({ where: { commentId, deleted: false } });
    await tx.blogComment.update({ where: { id: commentId }, data: { likesCount } });
    return { liked, likesCount };
  });
}

// ── 作者置顶切换 ─────────────────────────────────────────────────────────────

export type TogglePinResult =
  | { ok: true; pinned: boolean }
  | { ok: false; error: 'notFound' | 'forbidden' | 'notRoot'; message: string };

/**
 * 切换根评论置顶状态：仅文章作者本人可操作，支持同一篇文章置顶多条根评论。
 * 软删除评论与楼中楼回复不可置顶；软删除时会顺带清空 pinnedAt。
 */
export async function toggleCommentPin(commentId: string, actorId: string): Promise<TogglePinResult> {
  return prisma.$transaction(async (tx) => {
    const comment = await tx.blogComment.findUnique({
      where: { id: commentId },
      select: {
        id: true,
        parentId: true,
        isDeleted: true,
        pinnedAt: true,
        author: { select: { archivedAt: true } },
        blog: { select: { authorId: true, ignore: true } },
      },
    });
    if (!comment || comment.isDeleted || comment.author?.archivedAt || comment.blog.ignore) {
      return { ok: false as const, error: 'notFound' as const, message: '评论不存在或已删除' };
    }
    if (comment.blog.authorId !== actorId) {
      return { ok: false as const, error: 'forbidden' as const, message: '只有文章作者可以置顶评论' };
    }
    if (comment.parentId !== null) {
      return { ok: false as const, error: 'notRoot' as const, message: '只能置顶主楼评论' };
    }

    const nextPinned = comment.pinnedAt === null;
    await tx.blogComment.update({
      where: { id: comment.id },
      data: { pinnedAt: nextPinned ? nowForDb() : null },
    });
    return { ok: true as const, pinned: nextPinned };
  });
}
