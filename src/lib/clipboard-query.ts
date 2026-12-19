// ─────────────────────────────────────────────────────────────────────────────
// clipboard-query.ts — 云剪贴板的**只读**查询（含公开性判定）
//
// 读取正文引用与写入校验共用这条查询，查询本身只依赖 Prisma 和格式工具。
//
// 规则随查询本身（软删不可见、私有仅本人 / 站长）；写用例仍在 clipboard-service。
// ─────────────────────────────────────────────────────────────────────────────

import { prisma } from './db';
import { sourceMetadata } from './reactive/detect-format';
import type { ContentFormat } from './content-format';
import { createHash } from 'node:crypto';

export type GetClipResult<T = ClipDetail> =
  | { ok: true; clip: T }
  | { ok: false; reason: 'not_found' | 'forbidden' };

interface ClipSource {
  id: string;
  title: string;
  authorId: string;
  authorName: string | null;
  publicity: boolean;
  content: string;
  createdAt: Date | null;
}

export interface ClipDetail extends ClipSource {
  /**
   * 正文格式，由源码派生。
   * 正文行缺失时按纯 Markdown 给 —— 内容为空，交给渲染器只会得到空白。
   */
  format: ContentFormat;
  /** 按源码推导的语法版本，随正文一起通过 API 返回。 */
  syntaxVersion: string | null;
  version: string;
}

/**
 * 取剪贴板详情（含可见性判定）。
 *
 * ignore=true（软删除）→ not_found；私有（publicity=false）且非作者 → forbidden。
 *
 * @param viewerIsOwner 观看者是否为站长。★ 别漏 ★ —— 可见性判定是
 *   「publicity=true 或 本人 或 站长」：站长能看任何人的私有剪贴板
 *   （他本来就有硬删图床、裁决申诉这类权限，看私有内容属于同一档）。
 *   这个例外一度漏掉，站长访问会吃 403，连页面上那个「删除」按钮都够不着
 *   —— 而删除权限是给了他的。
 *   调用方必须显式传，不给默认 true：默认放行的参数一旦漏传就是越权。
 */
export async function getClipSource(
  id: string,
  viewerId?: string,
  viewerIsOwner = false
): Promise<GetClipResult<ClipSource>> {
  const clip = await prisma.clipBoard.findFirst({
    where: { id, ignore: false },
    select: {
      id: true,
      title: true,
      authorId: true,
      publicity: true,
      createdAt: true,
      author: { select: { username: true } },
      content: { select: { content: true } },
    },
  });

  if (!clip) return { ok: false, reason: 'not_found' };

  const isPublic = clip.publicity ?? true;
  if (!isPublic && clip.authorId !== viewerId && !viewerIsOwner) {
    return { ok: false, reason: 'forbidden' };
  }

  return {
    ok: true,
    clip: {
      id: clip.id,
      title: clip.title,
      authorId: clip.authorId,
      authorName: clip.author?.username ?? null,
      publicity: isPublic,
      content: clip.content?.content ?? '',
      createdAt: clip.createdAt ?? null,
    },
  };
}

/** 编辑和兼容 API 才需要从源码推导格式，阅读和内联引用只取已授权的源码。 */
export async function getClip(id: string, viewerId?: string, viewerIsOwner = false): Promise<GetClipResult> {
  const result = await getClipSource(id, viewerId, viewerIsOwner);
  if (!result.ok) return result;
  return { ok: true, clip: withClipMetadata(result.clip) };
}

export function withClipMetadata(clip: ClipSource): ClipDetail {
  const metadata = sourceMetadata(clip.content);
  const version = createHash('sha256').update(JSON.stringify([
    metadata.syntaxVersion, clip.title, clip.content,
  ])).digest('hex');
  return { ...clip, ...metadata, version };
}
