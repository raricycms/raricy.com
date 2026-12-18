// 迁移 49 的内部入口。只接收 migrate.mjs 已解析的数据库文件和 SQL 校验值。
import { readFileSync } from 'node:fs';
import { upgradeRmdSources } from './upgrade-rmd-sources';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const [file, checksum] = process.argv.slice(2);
if (!file || !checksum) throw new Error('请使用 npm run migrate -- up');
const sql = readFileSync('prisma/migrations/49_rmd_source/migration.sql', 'utf8');
const db = new DatabaseSync(file);
try {
  await upgradeRmdSources(db, sql, checksum);
} finally {
  db.close();
}
