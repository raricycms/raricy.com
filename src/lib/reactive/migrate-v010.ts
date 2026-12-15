// ─────────────────────────────────────────────────────────────────────────────
// migrate-v010.ts — reactive-md 0.10（local-draft-3 → local-draft-4）正文迁移
//
// 上游 0.10 拒绝显式声明 local-draft-3 的正文；本站 0.7 迁移把该声明写进了
// 生产正文，所以升级前必须先跑这轮迁移。流程与 migrate-v07 相同：
// 全量只读计划（不写正文）→ 全部通过后在同一事务提交 + 一次性标记。
// ─────────────────────────────────────────────────────────────────────────────

import { compileLocal, LOCAL_SYNTAX_VERSION } from 'reactive-md';
import { prisma } from '../db';
import { shouldRejectReactive } from './diagnostics';
import {
  findStaleVersionDeclaration,
  migrateLocalSourceWithSiteBudget,
  REACTIVE_MIGRATION_OPTIONS,
} from './source-migration';
import { isoWithOffset, nowForDb } from '../db-time';
import { runAsBackendOps } from '../audit-context';
import { validateContentForPublish } from './publish';
import { findLeadingVersionDirective } from './version-directive';

type ContentKind = 'blog' | 'clipboard';

const MIGRATION_NAME = 'reactive-md-local-draft-4';
const OLD_SYNTAX = 'local-draft-3';

interface SourceRow {
  kind: ContentKind;
  id: string;
  source: string;
  syntaxVersion: string | null;
}

interface PreparedRow extends SourceRow {
  migratedSource: string;
}

export interface ReactiveV010Plan {
  alreadyApplied: boolean;
  rows: PreparedRow[];
  blockers: { kind: ContentKind; id: string; codes: string[] }[];
}

/** 只读取并编译：不写正文、不输出正文；所有文章通过后才能提交。 */
export async function planReactiveV010Migration(): Promise<ReactiveV010Plan> {
  return runAsBackendOps(async () => {
    const alreadyApplied = !!(await prisma.reactiveSourceMigration.findUnique({ where: { name: MIGRATION_NAME } }));
    const [blogs, clips] = await Promise.all([
      prisma.blogContent.findMany({ where: { syntaxVersion: { not: null } }, select: { blogId: true, content: true, syntaxVersion: true } }),
      prisma.clipText.findMany({ where: { syntaxVersion: { not: null } }, select: { clipId: true, content: true, syntaxVersion: true } }),
    ]);
    const sources: SourceRow[] = [
      ...blogs.map((row) => ({ kind: 'blog' as const, id: row.blogId, source: row.content, syntaxVersion: row.syntaxVersion })),
      ...clips.map((row) => ({ kind: 'clipboard' as const, id: row.clipId, source: row.content, syntaxVersion: row.syntaxVersion })),
    ];
    // 版本列为 NULL 的行按纯 Markdown 处理，不参与迁移；但正文前导区若真的写了
    // 版本声明，就属于「作者以为是增强语法、库却按 Markdown 展示」的不一致，
    // 必须报出来让作者重新保存，不能静默跳过。
    const [nullBlogs, nullClips] = await Promise.all([
      prisma.blogContent.findMany({
        where: { syntaxVersion: null, content: { contains: 'reactive-md:' } },
        select: { blogId: true, content: true },
      }),
      prisma.clipText.findMany({
        where: { syntaxVersion: null, content: { contains: 'reactive-md:' } },
        select: { clipId: true, content: true },
      }),
    ]);
    const rows: PreparedRow[] = [];
    const blockers: ReactiveV010Plan['blockers'] = [];
    for (const item of [...nullBlogs.map((row) => ({ kind: 'blog' as const, id: row.blogId, source: row.content })), ...nullClips.map((row) => ({ kind: 'clipboard' as const, id: row.clipId, source: row.content }))]) {
      if (findLeadingVersionDirective(item.source)) {
        blockers.push({ kind: item.kind, id: item.id, codes: ['site.migration.unmarked-declaration'] });
      }
    }
    for (const item of sources) {
      if (item.syntaxVersion === LOCAL_SYNTAX_VERSION) {
        // 列已是当前版本，正文却仍声明旧版本（含正文深处）：一次性标记不能掩盖它。
        const stale = findStaleVersionDeclaration(item.source);
        if (stale.length > 0) {
          blockers.push({ kind: item.kind, id: item.id, codes: stale.map((d) => d.code) });
          continue;
        }
        const probe = compileLocal(item.source, REACTIVE_MIGRATION_OPTIONS);
        if (!probe.ok || shouldRejectReactive(probe)) {
          blockers.push({
            kind: item.kind,
            id: item.id,
            codes: ['site.migration.current-invalid', ...probe.diagnostics.map((d) => d.code)],
          });
        }
        continue;
      }
      if (alreadyApplied || item.syntaxVersion !== OLD_SYNTAX) {
        blockers.push({
          kind: item.kind,
          id: item.id,
          codes: [alreadyApplied ? 'site.migration.legacy-after-completion' : 'site.migration.unknown-syntax'],
        });
        continue;
      }
      const migrated = migrateLocalSourceWithSiteBudget(item.source, OLD_SYNTAX);
      if (!migrated.ok) {
        blockers.push({ kind: item.kind, id: item.id, codes: migrated.diagnostics.map((d) => d.code) });
        continue;
      }
      // 与 apply 的收尾检查同源：迁移后正文里仍残留旧版本声明时，整批必须停在
      // plan 阶段；否则 apply 会在事务里回滚，重跑结果相同、没有恢复路径。
      const stale = findStaleVersionDeclaration(migrated.source);
      if (stale.length > 0) {
        blockers.push({ kind: item.kind, id: item.id, codes: stale.map((d) => d.code) });
        continue;
      }
      const validation = await validateContentForPublish({ content: migrated.source });
      if (!validation.ok) {
        blockers.push({ kind: item.kind, id: item.id, codes: validation.codes });
        continue;
      }
      rows.push({ ...item, migratedSource: migrated.source });
    }
    return { alreadyApplied, rows, blockers };
  });
}

/** 调用前须停写并备份数据库。正文和一次性标记在同一事务提交。 */
export async function applyReactiveV010Migration(plan: ReactiveV010Plan): Promise<void> {
  if (plan.alreadyApplied || plan.blockers.length) throw new Error('Migration already applied or blocked');
  await runAsBackendOps(() => prisma.$transaction(async (tx) => {
    if (await tx.reactiveSourceMigration.findUnique({ where: { name: MIGRATION_NAME } })) {
      throw new Error('Migration already applied');
    }
    for (const row of plan.rows) {
      const predicate = { syntaxVersion: row.syntaxVersion, content: row.source };
      const updated = row.kind === 'blog'
        ? await tx.blogContent.updateMany({ where: { blogId: row.id, ...predicate }, data: { content: row.migratedSource, syntaxVersion: LOCAL_SYNTAX_VERSION } })
        : await tx.clipText.updateMany({ where: { clipId: row.id, ...predicate }, data: { content: row.migratedSource, syntaxVersion: LOCAL_SYNTAX_VERSION } });
      if (updated.count !== 1) throw new Error(`Source changed during migration: ${row.kind}:${row.id}`);
    }
    // 捕获准备之后新增或被修改成旧版本的正文，避免留下未迁移的行。
    const old = {
      AND: [
        { syntaxVersion: { not: null } },
        { syntaxVersion: { not: LOCAL_SYNTAX_VERSION } },
      ],
    };
    if (await tx.blogContent.findFirst({ where: old, select: { blogId: true } }) ||
        await tx.clipText.findFirst({ where: old, select: { clipId: true } })) {
      throw new Error('Unmigrated reactive source appeared during migration');
    }
    // 列已是当前版本、正文却仍声明旧版本的行同样不能留到标记之后。
    const [currentBlogs, currentClips] = await Promise.all([
      tx.blogContent.findMany({
        where: { syntaxVersion: LOCAL_SYNTAX_VERSION, content: { contains: 'reactive-md:' } },
        select: { blogId: true, content: true },
      }),
      tx.clipText.findMany({
        where: { syntaxVersion: LOCAL_SYNTAX_VERSION, content: { contains: 'reactive-md:' } },
        select: { clipId: true, content: true },
      }),
    ]);
    for (const row of currentBlogs) {
      if (findStaleVersionDeclaration(row.content).length > 0) {
        throw new Error(`Stale reactive source declaration: blog:${row.blogId}`);
      }
    }
    for (const row of currentClips) {
      if (findStaleVersionDeclaration(row.content).length > 0) {
        throw new Error(`Stale reactive source declaration: clipboard:${row.clipId}`);
      }
    }
    await tx.reactiveSourceMigration.create({
      data: { name: MIGRATION_NAME, completedAt: isoWithOffset(nowForDb()) ?? nowForDb().toISOString() },
    });
  }, { timeout: 120_000 }));
}
