// ─────────────────────────────────────────────────────────────────────────────
// cattca-expr.js — Cattca 表达式的安全求值器（不使用 eval / new Function）
//
// 只实现 docs/guide/cattca-syntax.md「表达式」一节列出的语法：
//   字面量（数字 / 字符串 / true / false / null）、变量、+ - * / %、
//   比较（== != === !== < > <= >=）、逻辑（&& || !）、三元、括号。
// 不支持属性访问、函数调用、全局对象、数组 / 对象字面量。
//
// 为什么必须是解释器而不是 new Function：脚本来自作者输入，阅读器会在读者
// 浏览器里跑（博客正文尤其如此）；new Function 等于把同源 JS 执行权交给脚本。
// 这里的所有求值只触碰参数里的变量表，语法外的输入在解析期就报错。
//
// 语义按 JavaScript 基本值对齐（+ 的字符串拼接、== 的抽象相等、&& / || 返回
// 操作数、NaN 传播），因为现有脚本与文档示例都按 JS 行为书写。
// 解析结果可以缓存：AST 只依赖表达式文本，变量表在求值时传入。
// ─────────────────────────────────────────────────────────────────────────────

/** 表达式语法 / 求值错误。调用方按「回退原文」处理，不把错误文本输出给读者。 */
export class CattcaExpressionError extends Error {
  constructor(message, position = 0) {
    super(message);
    this.name = 'CattcaExpressionError';
    this.position = position;
  }
}

const MAX_EXPRESSION_LENGTH = 4096;
const MAX_TOKENS = 512;
const MAX_DEPTH = 64;

// 长运算符必须排在短的前面，否则 `===` 会被拆成 `==` + `=`。
const PUNCTUATORS = [
  '===', '!==', '==', '!=', '<=', '>=', '&&', '||',
  '+', '-', '*', '/', '%', '!', '<', '>', '?', ':', '(', ')',
];

const NUMBER_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*/;

function fail(message, position) {
  throw new CattcaExpressionError(message, position);
}

function tokenize(source) {
  const tokens = [];
  let pos = 0;

  while (pos < source.length) {
    const ch = source[pos];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      pos += 1;
      continue;
    }

    if (tokens.length >= MAX_TOKENS) fail('表达式过于复杂', pos);

    if (ch === '"' || ch === "'") {
      const start = pos;
      const quote = ch;
      let value = '';
      pos += 1;
      let closed = false;
      while (pos < source.length) {
        const cur = source[pos];
        if (cur === quote) {
          pos += 1;
          closed = true;
          break;
        }
        if (cur === '\\') {
          const esc = source[pos + 1];
          if (esc === undefined) break;
          pos += 2;
          switch (esc) {
            case 'n': value += '\n'; break;
            case 'r': value += '\r'; break;
            case 't': value += '\t'; break;
            case 'b': value += '\b'; break;
            case 'f': value += '\f'; break;
            case 'v': value += '\v'; break;
            case '0': value += '\0'; break;
            case '\\': value += '\\'; break;
            case quote: value += quote; break;
            case 'u': {
              const hex = source.slice(pos, pos + 4);
              if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('无效的 Unicode 转义', pos - 2);
              value += String.fromCharCode(parseInt(hex, 16));
              pos += 4;
              break;
            }
            default:
              // JS 对非特殊转义取字符本身（`\'` 已在上面的 quote 分支处理）。
              value += esc;
          }
          continue;
        }
        value += cur;
        pos += 1;
      }
      if (!closed) fail('字符串未结束', start);
      tokens.push({ type: 'string', value, position: start });
      continue;
    }

    if (ch >= '0' && ch <= '9' || (ch === '.' && source[pos + 1] >= '0' && source[pos + 1] <= '9')) {
      const match = NUMBER_PATTERN.exec(source.slice(pos));
      if (!match) fail('无效的数字', pos);
      const raw = match[0];
      tokens.push({ type: 'number', value: Number(raw), position: pos });
      pos += raw.length;
      continue;
    }

    const identifier = IDENTIFIER_PATTERN.exec(source.slice(pos));
    if (identifier) {
      const name = identifier[0];
      if (name === 'true' || name === 'false') {
        tokens.push({ type: 'boolean', value: name === 'true', position: pos });
      } else if (name === 'null') {
        tokens.push({ type: 'null', value: null, position: pos });
      } else {
        tokens.push({ type: 'identifier', value: name, position: pos });
      }
      pos += name.length;
      continue;
    }

    const punct = PUNCTUATORS.find((candidate) => source.startsWith(candidate, pos));
    if (!punct) fail('意外的字符：' + ch, pos);
    tokens.push({ type: 'punct', value: punct, position: pos });
    pos += punct.length;
  }

  return tokens;
}

function parse(tokens) {
  let index = 0;
  let depth = 0;

  function peek() {
    return tokens[index];
  }

  function consumePunct(value) {
    const token = tokens[index];
    if (!token || token.type !== 'punct' || token.value !== value) fail('缺少 ' + value, token ? token.position : 0);
    index += 1;
  }

  function enter() {
    depth += 1;
    if (depth > MAX_DEPTH) fail('表达式嵌套过深', peek() ? peek().position : 0);
  }

  function leave() {
    depth -= 1;
  }

  function parseExpression() {
    return parseTernary();
  }

  function parseTernary() {
    enter();
    const condition = parseOr();
    let node = condition;
    const token = peek();
    if (token && token.type === 'punct' && token.value === '?') {
      index += 1;
      const consequent = parseExpression();
      consumePunct(':');
      const alternate = parseExpression();
      node = { type: 'conditional', condition, consequent, alternate };
    }
    leave();
    return node;
  }

  function parseOr() {
    let left = parseAnd();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'punct' || token.value !== '||') return left;
      index += 1;
      left = { type: 'binary', op: '||', left, right: parseAnd() };
    }
  }

  function parseAnd() {
    let left = parseEquality();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'punct' || token.value !== '&&') return left;
      index += 1;
      left = { type: 'binary', op: '&&', left, right: parseEquality() };
    }
  }

  function parseEquality() {
    let left = parseRelational();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'punct') return left;
      if (!['==', '!=', '===', '!=='].includes(token.value)) return left;
      index += 1;
      left = { type: 'binary', op: token.value, left, right: parseRelational() };
    }
  }

  function parseRelational() {
    let left = parseAdditive();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'punct') return left;
      if (!['<', '>', '<=', '>='].includes(token.value)) return left;
      index += 1;
      left = { type: 'binary', op: token.value, left, right: parseAdditive() };
    }
  }

  function parseAdditive() {
    let left = parseMultiplicative();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'punct') return left;
      if (token.value !== '+' && token.value !== '-') return left;
      index += 1;
      left = { type: 'binary', op: token.value, left, right: parseMultiplicative() };
    }
  }

  function parseMultiplicative() {
    let left = parseUnary();
    for (;;) {
      const token = peek();
      if (!token || token.type !== 'punct') return left;
      if (!['*', '/', '%'].includes(token.value)) return left;
      index += 1;
      left = { type: 'binary', op: token.value, left, right: parseUnary() };
    }
  }

  function parseUnary() {
    const token = peek();
    if (token && token.type === 'punct' && (token.value === '-' || token.value === '+' || token.value === '!')) {
      index += 1;
      enter();
      const argument = parseUnary();
      leave();
      return { type: 'unary', op: token.value, argument };
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const token = peek();
    if (!token) fail('表达式不完整', 0);
    if (token.type === 'number' || token.type === 'string' || token.type === 'boolean' || token.type === 'null') {
      index += 1;
      return { type: 'literal', value: token.value };
    }
    if (token.type === 'identifier') {
      index += 1;
      return { type: 'variable', name: token.value, position: token.position };
    }
    if (token.type === 'punct' && token.value === '(') {
      index += 1;
      const inner = parseExpression();
      consumePunct(')');
      return inner;
    }
    fail('不支持的语法', token.position);
  }

  const ast = parseExpression();
  if (index !== tokens.length) fail('不支持的语法', tokens[index].position);
  return ast;
}

function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value === null) return 0;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text === '') return 0;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return NaN;
    return Number(text);
  }
  return NaN;
}

function truthy(value) {
  if (value === null || value === false) return false;
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  if (typeof value === 'string') return value !== '';
  return true;
}

function strictEquals(left, right) {
  return left === right;
}

function abstractEquals(left, right) {
  if (left === right) return true;
  if (left === null || right === null) return false;
  if (typeof left === 'number' && typeof right === 'number') return false; // NaN
  if (typeof left === 'boolean') return abstractEquals(toNumber(left), right);
  if (typeof right === 'boolean') return abstractEquals(left, toNumber(right));
  if (typeof left === 'number' && typeof right === 'string') return left === toNumber(right);
  if (typeof left === 'string' && typeof right === 'number') return toNumber(left) === right;
  return false;
}

function compare(op, left, right) {
  const bothStrings = typeof left === 'string' && typeof right === 'string';
  if (bothStrings) {
    if (op === '<') return left < right;
    if (op === '>') return left > right;
    if (op === '<=') return left <= right;
    return left >= right;
  }
  const a = toNumber(left);
  const b = toNumber(right);
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  if (op === '<') return a < b;
  if (op === '>') return a > b;
  if (op === '<=') return a <= b;
  return a >= b;
}

function evaluate(node, vars) {
  switch (node.type) {
    case 'literal':
      return node.value;

    case 'variable': {
      if (vars == null || !Object.prototype.hasOwnProperty.call(vars, node.name)) {
        fail('未定义的变量：' + node.name, node.position);
      }
      return vars[node.name];
    }

    case 'conditional':
      return truthy(evaluate(node.condition, vars))
        ? evaluate(node.consequent, vars)
        : evaluate(node.alternate, vars);

    case 'unary': {
      const value = evaluate(node.argument, vars);
      if (node.op === '!') return !truthy(value);
      if (node.op === '+') return toNumber(value);
      return -toNumber(value);
    }

    case 'binary': {
      const op = node.op;
      // && / || 返回操作数本身（与 JS 一致），且必须短路。
      if (op === '&&') {
        const left = evaluate(node.left, vars);
        return truthy(left) ? evaluate(node.right, vars) : left;
      }
      if (op === '||') {
        const left = evaluate(node.left, vars);
        return truthy(left) ? left : evaluate(node.right, vars);
      }

      const left = evaluate(node.left, vars);
      const right = evaluate(node.right, vars);

      switch (op) {
        case '+':
          if (typeof left === 'string' || typeof right === 'string') {
            return String(left) + String(right);
          }
          return toNumber(left) + toNumber(right);
        case '-':
          return toNumber(left) - toNumber(right);
        case '*':
          return toNumber(left) * toNumber(right);
        case '/':
          return toNumber(left) / toNumber(right);
        case '%':
          return toNumber(left) % toNumber(right);
        case '==':
          return abstractEquals(left, right);
        case '!=':
          return !abstractEquals(left, right);
        case '===':
          return strictEquals(left, right);
        case '!==':
          return !strictEquals(left, right);
        case '<':
        case '>':
        case '<=':
        case '>=':
          return compare(op, left, right);
        default:
          fail('不支持的运算符：' + op, 0);
      }
      break;
    }

    default:
      fail('不支持的表达式', 0);
  }
}

/**
 * 把表达式源码编译成 `(vars) => value`。语法错误在编译期抛出。
 * `vars` 是普通对象或 null 原型对象；只读，不修改。
 */
export function compileCattcaExpression(source) {
  const text = String(source ?? '').trim();
  // 与引擎一致：空表达式求值为空串（命令里写 `apply ;` 这类空值不报错）。
  if (text === '') return () => '';
  if (text.length > MAX_EXPRESSION_LENGTH) fail('表达式过长', 0);
  const ast = parse(tokenize(text));
  return (vars) => evaluate(ast, vars);
}

/** 一次性求值（测试 / 工具用；引擎内部走 compile + 缓存）。 */
export function evaluateCattcaExpression(source, vars) {
  return compileCattcaExpression(source)(vars);
}
