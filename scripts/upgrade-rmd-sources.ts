// 迁移 49 在删除旧版本列前完成语义检查，失败时只报告记录位置与诊断码。
import type { DatabaseSync } from 'node:sqlite';
import { LOCAL_SYNTAX_VERSION } from 'reactive-md';
import { validateContentForPublish } from '../src/lib/reactive/publish';
import { findLeadingVersionDirective } from '../src/lib/reactive/version-directive';
import {
  findDynamicConstraintActivations,
  findStaleVersionDeclaration,
  migrateLocalSourceWithSiteBudget,
} from '../src/lib/reactive/source-migration';

interface Row {
  id: string;
  content: string;
  syntax_version: string | null;
}

async function upgrade(row: Row): Promise<{ source: string } | { codes: string[] }> {
  const version = row.syntax_version;
  let source = row.content;
  const declaration = findLeadingVersionDirective(source);
  if (!version || (declaration && declaration.version !== version)) {
    return { codes: ['site.migration.version-conflict'] };
  }
  if (version !== LOCAL_SYNTAX_VERSION) {
    if (version !== 'local-draft-2' && version !== 'local-draft-3') {
      return { codes: ['site.migration.unknown-syntax'] };
    }
    if (version === 'local-draft-2') {
      const dynamic = findDynamicConstraintActivations(source);
      if (dynamic.length) return { codes: dynamic.map(d => d.code) };
    }
    const result = migrateLocalSourceWithSiteBudget(source, version);
    if (!result.ok) return { codes: result.diagnostics.map(d => d.code) };
    source = result.source;
  }
  const stale = findStaleVersionDeclaration(source);
  if (stale.length) return { codes: stale.map(d => d.code) };
  const validation = await validateContentForPublish({ content: source });
  return validation.ok ? { source } : { codes: validation.codes };
}

export async function upgradeRmdSources(db: DatabaseSync, sql: string, checksum: string) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const blockers: string[] = [];
    for (const [table, key] of [['blog_contents', 'blog_id'], ['clip_text', 'clip_id']]) {
      const select = db.prepare(`SELECT ${key} AS id, content, syntax_version FROM ${table}
        WHERE syntax_version IS NOT NULL OR instr(content, 'reactive-md:') > 0`);
      const update = db.prepare(`UPDATE ${table} SET content = ? WHERE ${key} = ?`);
      for (const row of select.all() as unknown as Row[]) {
        if (row.syntax_version === null && !findLeadingVersionDirective(row.content)) continue;
        const result = await upgrade(row);
        if ('codes' in result) {
          blockers.push(`${table}/${row.id} ${result.codes.join(',')}`);
        } else if (row.content !== result.source) {
          update.run(result.source, row.id);
        }
      }
    }
    if (blockers.length) throw new Error('RMD 升级阻塞，已取消迁移：\n' + blockers.join('\n'));
    db.exec('CREATE TEMP TABLE rmd_sources_checked (ok INTEGER)');
    db.exec(sql);
    // 迁移台账和 migrate.mjs 一样使用真实 UTC。
    db.prepare(`INSERT INTO _raricy_migrations (name, applied_at, checksum)
      VALUES ('49_rmd_source', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)`).run(checksum);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
