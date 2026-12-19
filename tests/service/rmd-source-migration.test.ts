import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { upgradeRmdSources } from '../../scripts/upgrade-rmd-sources';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const sql = readFileSync('prisma/migrations/49_rmd_source/migration.sql', 'utf8');

function fixture(version: string | null, source: string) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE _raricy_migrations (name TEXT PRIMARY KEY, applied_at TEXT, checksum TEXT);
    CREATE TABLE blogs (id TEXT PRIMARY KEY);
    CREATE TABLE public_blog_search (body TEXT);
    CREATE TABLE public_blog_search_state (blog_id TEXT PRIMARY KEY);
    INSERT INTO blogs VALUES ('blog');
    INSERT INTO public_blog_search VALUES ('旧博客');
    INSERT INTO public_blog_search_state VALUES ('blog');
    CREATE TABLE blog_contents (blog_id TEXT PRIMARY KEY, content TEXT, syntax_version TEXT);
    CREATE TABLE clip_text (clip_id TEXT PRIMARY KEY, content TEXT, syntax_version TEXT);
    INSERT INTO blog_contents VALUES ('blog', '旧博客', 'local-draft-3');
  `);
  db.prepare('INSERT INTO clip_text VALUES (?, ?, ?)').run('clip', source, version);
  return db;
}

describe('迁移 49 仅保留源码', () => {
  it.each([
    ['local-draft-2', '<external name="foo" type="number">'],
    ['local-draft-2', '<slider bind="x" min="{{ a }}" />'],
    ['local-draft-3', '<dataset name="x">\n</dataset>'],
    ['local-draft-3', '<if when="{{ 1 }}">\nA\n<else />\nB\n</if>'],
    ['local-draft-4', '<!-- reactive-md: local-draft-3 -->'],
    ['local-draft-4', '{{ 1 + }}'],
    ['local-draft-9', '正文'],
    [null, '<!-- reactive-md: local-draft-3 -->'],
  ])('阻塞 %s %s 时回滚此前写入并保留两列', async (version, source) => {
    const db = fixture(version, source!);
    try {
      await expect(upgradeRmdSources(db, sql, 'test')).rejects.toThrow('clip_text/clip');
      expect(db.prepare('SELECT * FROM blog_contents').get()).toEqual({
        blog_id: 'blog', content: '旧博客', syntax_version: 'local-draft-3',
      });
      expect(db.prepare('SELECT syntax_version FROM clip_text').get()).toEqual({ syntax_version: version });
      expect(db.prepare('SELECT * FROM _raricy_migrations').all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('允许 draft-2 的动态 plot.max，升级博客和剪贴板时保留原表达式', async () => {
    const body = [
      '<slider bind="seats" label="人数" initial="2" min="1" max="5">',
      '',
      '<plot min="0" max="{{ seats }}" label="人数与费用" x-label="人数" y-label="元">',
      '$$',
      'y = x',
      '$$',
      '</plot>',
    ].join('\n');
    const source = '<!-- reactive-md: local-draft-2 -->\n\n' + body;
    const expected = '<!-- reactive-md: local-draft-4 -->\n\n' + body;
    const db = fixture('local-draft-2', source);
    try {
      db.prepare("UPDATE blog_contents SET content = ?, syntax_version = 'local-draft-2'").run(source);
      await upgradeRmdSources(db, sql, 'test');
      expect(db.prepare('SELECT * FROM blog_contents').get()).toEqual({ blog_id: 'blog', content: expected });
      expect(db.prepare('SELECT * FROM clip_text').get()).toEqual({ clip_id: 'clip', content: expected });
      expect(db.prepare('SELECT name FROM _raricy_migrations').get()).toEqual({ name: '49_rmd_source' });
    } finally {
      db.close();
    }
  });

  it.each(['local-draft-2', 'local-draft-3'])('升级 %s 时保留示例和原文', async version => {
    const body = '~~~html\n<dataset>\n<!-- reactive-md: local-draft-2 -->\n~~~\n\n正文';
    const db = fixture(version, '<!-- reactive-md: ' + version + ' -->\n\n' + body);
    try {
      await upgradeRmdSources(db, sql, 'test');
      expect(db.prepare('SELECT * FROM clip_text').get()).toEqual({
        clip_id: 'clip', content: '<!-- reactive-md: local-draft-4 -->\n\n' + body,
      });
      db.exec("UPDATE blog_contents SET content='修改正文'");
      expect(db.prepare('SELECT * FROM public_blog_search').all()).toEqual([]);
      expect(db.prepare('SELECT * FROM public_blog_search_state').all()).toEqual([]);
      expect(db.prepare('SELECT name FROM _raricy_migrations').get()).toEqual({ name: '49_rmd_source' });
    } finally {
      db.close();
    }
  });
});
