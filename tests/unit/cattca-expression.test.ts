// ─────────────────────────────────────────────────────────────────────────────
// cattca-expression.test.ts —— Cattca 表达式求值器的语义 / 边界 / 安全约束。
//
// 求值器替换了旧的 `new Function`：这里按 docs/guide/cattca-syntax.md 的
// 「表达式」一节钉住行为，并证明调用、属性访问、全局对象在解析期就失败。
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CattcaExpressionError,
  compileCattcaExpression,
  evaluateCattcaExpression,
} from '../../public/static/js/cattca-expr.js';

function evaluate(source: string, vars: Record<string, unknown> = {}): unknown {
  return evaluateCattcaExpression(source, vars);
}

describe('Cattca 表达式：字面量与运算符', () => {
  it.each([
    ['42', 42],
    ['-3.5', -3.5],
    ['3.14', 3.14],
    ['1e3', 1000],
    ['"hi"', 'hi'],
    ["'你好'", '你好'],
    ['true', true],
    ['false', false],
    ['null', null],
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['10 % 3', 1],
    ['1 / 0', Infinity],
    ['"a" + 1', 'a1'],
    ['1 + "1"', '11'],
    ['"a" + null', 'anull'],
    ['true + 1', 2],
    ['null + 1', 1],
    ['1 == "1"', true],
    ['1 === "1"', false],
    ['null == false', false],
    ['"" == 0', true],
    ['"10" < "9"', true],
    ['"10" < 9', false],
    ['!""', true],
    ['!0', true],
    ['+"12"', 12],
    ['- -1', 1],
    ['0 || "x"', 'x'],
    ["'a' && 'b'", 'b'],
    ['1 ? "a" : "b"', 'a'],
  ])('%s -> %j', (source, expected) => {
    expect(evaluate(source)).toEqual(expected);
  });

  it('0 / 0 得到 NaN', () => {
    expect(Number.isNaN(evaluate('0 / 0'))).toBe(true);
  });

  it('字符串按 JS 规则处理转义', () => {
    expect(evaluate(String.raw`'a\nb'`)).toBe('a\nb');
    expect(evaluate(String.raw`'a\tb'`)).toBe('a\tb');
    expect(evaluate(String.raw`'a\\b'`)).toBe('a\\b');
    expect(evaluate('"a\\"b"')).toBe('a"b');
    expect(evaluate(String.raw`'\u4f60\u597d'`)).toBe('你好');
  });
});

describe('Cattca 表达式：变量与短路', () => {
  it('从变量表读值，并在求值时读取（AST 可缓存）', () => {
    const compiled = compileCattcaExpression('a + b * 2');
    expect(compiled({ a: 1, b: 3 })).toBe(7);
    expect(compiled({ a: 10, b: 0 })).toBe(10);
  });

  it('未定义的变量报错', () => {
    expect(() => evaluate('missing + 1')).toThrow(CattcaExpressionError);
    expect(() => evaluate('missing + 1')).toThrow(/未定义的变量：missing/);
  });

  it('&& / || / 三元短路，不解析不会走到的分支', () => {
    expect(evaluate('false && missing')).toBe(false);
    expect(evaluate('true || missing')).toBe(true);
    expect(evaluate('true ? 1 : missing')).toBe(1);
  });
});

describe('Cattca 表达式：拒绝动态执行', () => {
  it('调用、属性访问、全局对象、数组/对象字面量都在解析期失败', () => {
    for (const source of [
      'fetch("https://example.com")',
      'Math.round(1.5)',
      'window.location',
      'globalThis',
      'constructor.constructor("return 1")()',
      'a.b',
      'a[0]',
      '[1, 2]',
      '({ a: 1 })',
      '`template`',
      'a = 1',
      'a +* b',
    ]) {
      expect(() => evaluate(source, { a: 1 }), source).toThrow(CattcaExpressionError);
    }
  });

  it('任何表达式都不会调用宿主全局（fetch 哨兵）', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      for (const source of ['fetch("/api/x")', 'globalThis.fetch("/api/x")', 'window.fetch("/api/x")']) {
        expect(() => evaluate(source), source).toThrow(CattcaExpressionError);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('引擎源码不再包含动态代码执行', () => {
    const root = path.resolve(__dirname, '../..');
    for (const file of ['public/static/js/cattca.js', 'public/static/js/cattca-expr.js']) {
      const source = readFileSync(path.join(root, file), 'utf8');
      expect(source, file).not.toMatch(/\bnew\s+Function\s*\(/);
      expect(source, file).not.toMatch(/(?<![.\w])eval\s*\(/);
    }
  });
});

describe('Cattca 表达式：预算', () => {
  it('超长表达式被拒绝', () => {
    expect(() => compileCattcaExpression('1'.repeat(5000))).toThrow(/表达式过长/);
  });

  it('过深嵌套被拒绝', () => {
    expect(() => compileCattcaExpression('('.repeat(70) + '1' + ')'.repeat(70))).toThrow(/嵌套过深/);
  });

  it('空表达式返回空串（与引擎旧行为一致）', () => {
    expect(evaluateCattcaExpression('   ', {})).toBe('');
  });
});
