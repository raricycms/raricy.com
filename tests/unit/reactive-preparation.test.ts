// 图片加载策略、语料输入与报告隐私边界。
import { describe, expect, it } from 'vitest';

import { isAllowedReactiveImage } from '@/lib/reactive/url-policy';
import {
  scanCorpusDocuments,
  validateCorpusDocuments,
} from '@/lib/reactive/corpus';

// ═══════════════════════════════════════════════════════════════════════════
// 一、URL 白名单
// ═══════════════════════════════════════════════════════════════════════════

describe('图片加载策略', () => {
  it('图片：站内相对 / 历史路径 / 历史 IP / 外链 http(s) 都放行', () => {
    const allowed = [
      '/api/images/AbCdEf1234/raw',
      '/image/i/AbCdEf1234',
      '/api/avatar/user-1',
      '/static/frames/ring.png',
      'images/a.png',
      'https://cdn.example.com/a.png',
      'http://cdn.example.com/a.png',
      'http://116.62.179.232:22822/image/i/AbCdEf1234',
      '//cdn.example.com/a.png',
    ];
    for (const url of allowed) {
      expect(isAllowedReactiveImage(url), url).toBe(true);
    }
  });

  it('拒绝危险或混淆协议', () => {
    const denied = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'blob:https://example.com/x',
      'about:blank',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      ' javascript:alert(1)',
      'java\\script:alert(1)',
      'https://raricy.com@evil.example/a.png',
      'https://user:pass@evil.example/a.png',
    ];
    for (const url of denied) {
      expect(isAllowedReactiveImage(url), url).toBe(false);
    }
  });

  it('拒绝片段、空串与超长地址', () => {
    expect(isAllowedReactiveImage('#top')).toBe(false);
    expect(isAllowedReactiveImage('')).toBe(false);
    expect(isAllowedReactiveImage(`https://example.com/${'a'.repeat(9000)}`)).toBe(
      false
    );
  });
});

describe('语料输入校验', () => {
  it('非法项逐条报告，不静默丢弃', () => {
    const result = validateCorpusDocuments([
      { id: 'ok', kind: 'blog', content: 'x' },
      { id: '', kind: 'blog', content: 'x' },
      { id: 'x', kind: 'story', content: 'x' },
      { id: 'y', kind: 'clipboard' },
      { id: 'z', kind: 'blog', content: 'x', format: 'legacy' },
      { id: 'ok', kind: 'blog', content: 'y' },
    ]);

    expect(result.documents).toHaveLength(1);
    expect(result.documents[0]).toMatchObject({
      id: 'ok',
      kind: 'blog',
      format: 'markdown',
      formatSource: 'default',
    });
    expect(result.errors.map((error) => error.code)).toEqual([
      'missing_id',
      'invalid_kind',
      'missing_content',
      'invalid_format',
      'duplicate_id',
    ]);
  });

  it('显式 format 会被保留；非数组整体报错', () => {
    const declared = validateCorpusDocuments([
      { id: 'r', kind: 'blog', content: 'x', format: 'reactive' },
    ]);
    expect(declared.documents[0]).toMatchObject({
      format: 'reactive',
      formatSource: 'declared',
    });

    const notArray = validateCorpusDocuments({ documents: [] });
    expect(notArray.documents).toHaveLength(0);
    expect(notArray.errors).toEqual([{ index: -1, code: 'not_array' }]);
  });
});
describe('语料静态风险扫描', () => {
  // R4 收敛：报告的逐字段计数（结构 / HTML / 数学 / 引用分档 / 图片来源 / 汇总）
  // 是迁移期一次性分析工具的输出格式，不是线上行为 —— 改坏了不会报错、不会 500、
  // 不会损坏用户数据，只会让一份内部报告的数字不准，靠跑一次工具复核即可。
  // 这里只保留**隐私边界**：报告与摘要不得夹带正文 / 标题（那是会静默外泄的那类）。
  // 逐篇隔离与失败记账（单篇失败不能记成成功）仍在 reactive-corpus-scan.test.ts。
  function scanOne(body: string, extra: Record<string, unknown> = {}) {
    const { documents, errors } = validateCorpusDocuments([
      { id: 'blog-1', kind: 'blog', content: body, ...extra },
    ]);
    expect(errors).toEqual([]);
    const report = scanCorpusDocuments(documents, {
      scannedAt: '2026-10-26T12:00:00+08:00',
    });
    return { report, scan: report.documents[0] };
  }

  it('报告与摘要不含正文 / 标题（隐私边界）', () => {
    const body = 'SECRET_BODY_TEXT\nSECRET_TITLE';
    const { report, scan } = scanOne(body, { title: 'SECRET_TITLE' });

    expect(scan.id).toBe('blog-1');
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('SECRET_BODY_TEXT');
    expect(serialized).not.toContain('SECRET_TITLE');
    expect(serialized).not.toContain(body);
  });
});
