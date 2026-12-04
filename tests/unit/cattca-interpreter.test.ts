// ─────────────────────────────────────────────────────────────────────────────
// cattca-interpreter.test.ts —— 解释器命令层与安全求值器的接线。
//
// 重点不是重新测一遍分页 / frontmatter（各有专测），而是：
//   · 命令语义（let / set / apply / if / random / input / goto）在换掉
//     `new Function` 后保持不变；
//   · 求值失败仍按旧规则「回退原文」，`if` 仍按字符串条件报错；
//   · 变量表是 null 原型，`__proto__` 只是普通名字。
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest';
import { CattcaInterpreter } from '../../public/static/js/cattca.js';

interface RunOptions {
  choices?: string[];
  inputs?: string[];
}

async function run(script: string, options: RunOptions = {}) {
  let output = '';
  const logs: string[] = [];
  const choices = [...(options.choices ?? [])];
  const inputs = [...(options.inputs ?? [])];

  const interpreter = new CattcaInterpreter(
    (text: string) => { output += text; },
    (text: string) => { logs.push(text); },
    async () => inputs.shift() ?? '',
    async (available: string[]) => choices.shift() ?? available[0] ?? '',
  );
  interpreter.load(script);
  const result = await interpreter.run();
  return { output, logs, result };
}

describe('Cattca 解释器：命令语义', () => {
  it('let / set / apply 走安全求值器', async () => {
    const { output, result } = await run('</let a = 1; set a = a + 2/>值是 </apply a />');
    expect(result.ok).toBe(true);
    expect(output).toContain('值是 3');
  });

  it('if 条件按数值 / 布尔判断', async () => {
    const { output, result } = await run('</if 2 > 1 -> apply "yes" />');
    expect(result.ok).toBe(true);
    expect(output).toContain('yes');
  });

  it('if 条件得到字符串时报「无法求值」并终止', async () => {
    const { result } = await run('</let name = "x"; if name -> apply "yes" />');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('if 条件无法求值');
  });

  it('未定义变量在 apply 中回退原文，在 if 中报错', async () => {
    const applied = await run('</apply missing />');
    expect(applied.result.ok).toBe(true);
    expect(applied.output).toContain('missing');

    const conditioned = await run('</if missing -> apply "yes" />');
    expect(conditioned.result.ok).toBe(false);
    expect(conditioned.result.error).toContain('if 条件无法求值');
  });

  it('不支持的语法回退原文（不再执行 JS）', async () => {
    const { output, result } = await run('</apply Math.round(1.5) />');
    expect(result.ok).toBe(true);
    expect(output).toContain('Math.round(1.5)');
  });

  it('变量表在求值时读取，缓存不吞后续 set', async () => {
    const { output } = await run('</let a = 1; apply a; set a = 2; apply a />');
    expect(output).toBe('12');
  });

  it('random 使用宿主 Math.random，并在区间内取整', async () => {
    const original = Math.random;
    Math.random = () => 0;
    try {
      const { output, result } = await run('</let d = 0; random d = 1 6; apply d />');
      expect(result.ok).toBe(true);
      expect(output).toBe('1');
    } finally {
      Math.random = original;
    }
  });

  it('input text 写入变量', async () => {
    const { output, result } = await run('</let n = ""; input text n; apply n />', { inputs: ['小明'] });
    expect(result.ok).toBe(true);
    expect(output).toContain('小明');
  });

  it('input case 选择后执行对应命令', async () => {
    const script = [
      '</let c = ""; input case c: "A" -> goto a: "B" -> goto b;/>',
      '</label a/>走了 A</apply c />',
      '</label b/>走了 B</apply c />',
    ].join('\n');
    const { output, result } = await run(script, { choices: ['B'] });
    expect(result.ok).toBe(true);
    expect(output).toContain('走了 B');
  });

  it('__proto__ 只是普通变量名，不碰原型链', async () => {
    const { output, result } = await run('</let __proto__ = 3; let x = 1; apply x; apply __proto__ />');
    expect(result.ok).toBe(true);
    expect(output).toBe('13');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('步数预算截住 goto 死循环', async () => {
    const interpreter = new CattcaInterpreter(
      () => {},
      () => {},
      async () => '',
      async () => '',
    );
    interpreter.maxSteps = 50;
    interpreter.load('</label a; goto a/>');
    const result = await interpreter.run();
    expect(result.ok).toBe(false);
    expect(result.error).toContain('步数超过上限');
  });

  it('输出预算截住超长正文', async () => {
    const interpreter = new CattcaInterpreter(
      () => {},
      () => {},
      async () => '',
      async () => '',
    );
    interpreter.maxOutputChars = 5;
    interpreter.load('一二三四五六七八九十');
    const result = await interpreter.run();
    expect(result.ok).toBe(false);
    expect(result.error).toContain('输出超过上限');
  });
});
