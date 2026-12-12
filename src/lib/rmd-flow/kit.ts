import { compileLocal, type LocalDocument, type LocalNode } from 'reactive-md';
import { createLocalConfig, defineLocalComponent } from 'reactive-md/sdk';

const component = { version: '0.2.0', protocol: 'reactive-md-component/v1', capabilities: { interactive: true, static: true, ssr: true, offline: false } } as const;
const requiredText = { kind: 'string', required: true } as const;
const optionalText = { kind: 'string' } as const;

export const flowComponent = defineLocalComponent({
  ...component, name: 'flow', id: 'raricy/flow', form: 'container',
  props: { id: requiredText, start: requiredText, revision: optionalText },
  children: { kind: 'markdown' },
});
export const sceneComponent = defineLocalComponent({
  ...component, name: 'scene', id: 'raricy/scene', form: 'container',
  props: { id: requiredText, ending: optionalText }, children: { kind: 'markdown' },
});
export const factComponent = defineLocalComponent({
  ...component, name: 'fact', id: 'raricy/fact', form: 'leaf',
  props: { name: requiredText, type: requiredText, initial: requiredText, min: optionalText, max: optionalText, values: optionalText },
  structure: { rule: 'none' },
});
export const choiceComponent = defineLocalComponent({
  ...component, name: 'choice', id: 'raricy/choice', form: 'leaf',
  props: {
    to: requiredText, label: requiredText, grant: optionalText, needs: optionalText, unless: optionalText,
    when: optionalText, requires: optionalText, set: optionalText, reason: optionalText,
  },
  structure: { rule: 'none' },
});

export const flowConfig = createLocalConfig({ components: [flowComponent, factComponent, sceneComponent, choiceComponent] });
export const noAuthorHtml = { enableCss: false, enableJavaScript: false, enableExtendedHtml: false } as const;
const SOURCE_LIMIT = 24_000;
const SCENE_LIMIT = 40;
const CHOICE_LIMIT = 160;
const slug = /^[a-z][a-z0-9-]{0,39}$/;

export type FlowIssue = Readonly<{ code: string; message: string; line: number }>;
type Value = boolean | number | string;
type Domain = { type: 'bool' } | { type: 'int'; min: number; max: number } | { type: 'enum'; values: string[] };
type Fact = Domain & { initial: Value };
type Term = Readonly<{ name: string; op: string; value: Value }>;
type Values = Readonly<Record<string, Value>>;

export type FlowChoice = Readonly<{
  nodeId: string; to: string; label: string; grant?: string; needs?: string; unless?: string;
  when: readonly Term[]; requires: readonly Term[]; effects: readonly Term[]; reason?: string;
}>;
export type FlowScene = Readonly<{ id: string; nodeId: string; ending: boolean; choices: ReadonlyMap<string, FlowChoice> }>;
export type FlowPlan = Readonly<{
  id: string; revision: string; start: string; scenes: ReadonlyMap<string, FlowScene>;
  facts: ReadonlyMap<string, Fact>; grants: ReadonlySet<string>; published: readonly string[];
}>;
export type FlowState = Readonly<{ scene: string; flags: ReadonlySet<string>; values: Values; moves: number }>;
type FlowResult = { ok: true; document: LocalDocument; plan: FlowPlan } | { ok: false; issues: readonly FlowIssue[] };

function isTag(node: LocalNode, name: string): boolean {
  return node.type === 'hostComponent' && node.name === name;
}

function integer(input?: string): number | undefined {
  if (!input || !/^-?(0|[1-9]\d{0,5})$/.test(input)) return undefined;
  return Number(input);
}

function accepts(domain: Domain, value: unknown): value is Value {
  switch (domain.type) {
    case 'bool': return typeof value === 'boolean';
    case 'int': return typeof value === 'number' && Number.isInteger(value) && value >= domain.min && value <= domain.max;
    case 'enum': return typeof value === 'string' && domain.values.includes(value);
  }
}

function literal(domain: Domain, raw: string) {
  if (domain.type === 'bool') return raw === 'true' ? true : raw === 'false' ? false : undefined;
  return domain.type === 'int' ? integer(raw) : raw;
}

function parseFact(node: LocalNode): Fact | undefined {
  const attrs = node.attrs!;
  let domain: Domain;
  if (attrs.type === 'int') {
    const min = integer(attrs.min);
    const max = integer(attrs.max);
    if (min === undefined || max === undefined || min > max || attrs.values !== undefined) return;
    domain = { type: 'int', min, max };
  } else {
    if (attrs.min !== undefined || attrs.max !== undefined) return;
    if (attrs.type === 'enum') {
      const values = attrs.values?.split(',').map((value) => value.trim());
      if (!values || values.length < 2 || values.length > 16 || new Set(values).size !== values.length ||
          !values.every((value) => slug.test(value))) return;
      domain = { type: 'enum', values };
    } else if (attrs.type === 'bool' && attrs.values === undefined) {
      domain = { type: 'bool' };
    } else return;
  }
  const initial = literal(domain, attrs.initial);
  if (accepts(domain, initial)) return { ...domain, initial };
}

// No expression evaluator. Each clause compares one named fact to a literal;
// effects may assign a literal or add a signed integer delta, once per fact.
function parseTerms(raw: string | undefined, facts: ReadonlyMap<string, Fact>, writing: boolean): Term[] | undefined {
  if (raw === undefined) return [];
  const clauses = raw.split(';');
  if (clauses.length > 8) return;
  const terms: Term[] = [];
  for (const clause of clauses) {
    const match = /^([a-z][a-z0-9_]{0,31})\s*(\+=|!=|>=|<=|=|<|>)\s*(\S+)$/.exec(clause.trim());
    if (!match) return;
    const [, name, op, rhs] = match;
    const fact = facts.get(name);
    if (!fact || (fact.type !== 'int' && op !== '=' && op !== '!=')) return;
    if (writing ? (op !== '=' && op !== '+=') || terms.some((term) => term.name === name) : op === '+=') return;
    const value = literal(fact, rhs);
    if (value === undefined || (op !== '+=' && !accepts(fact, value))) return;
    terms.push({ name, op, value });
  }
  return terms;
}

export function compileFlow(source: string): FlowResult {
  if (source.length > SOURCE_LIMIT) {
    return { ok: false, issues: [{ code: 'flow.source-limit', message: '流程源码超过 24,000 字符。', line: 1 }] };
  }
  const compiled = compileLocal(source, {
    config: flowConfig, strict: true, ...noAuthorHtml,
    limits: { maxSyntaxNodes: 3200, maxParseWork: 480_000 },
  });
  if (!compiled.ok) {
    return { ok: false, issues: compiled.diagnostics.map(({ code, message, line }) => ({ code, message, line })) };
  }

  const { document } = compiled;
  const issues: FlowIssue[] = [];
  const issue = (code: string, message: string, node: LocalNode) => {
    issues.push({ code, message, line: source.slice(0, node.range.start).split('\n').length });
  };
  const [root] = document.nodes;
  if (document.nodes.length !== 1 || !root || !isTag(root, 'flow')) {
    return { ok: false, issues: [{ code: 'flow.root', message: '一份演示只接受一组 <flow>。', line: 1 }] };
  }

  function readId(node: LocalNode, key: string, optional = false): string | undefined {
    const value = node.attrs?.[key];
    if (value === undefined && optional) return undefined;
    if (!value || !slug.test(value)) {
      issue('flow.id', `${key} 必须是小写字母开头、最多 40 字符的短 ID。`, node);
      return undefined;
    }
    return value;
  }

  const id = readId(root, 'id');
  const start = readId(root, 'start');
  const scenes = new Map<string, FlowScene>();
  const sourceNodes = new Map<string, LocalNode>();
  let choiceCount = 0;
  const revision = root.attrs?.revision ?? '1';
  if (!/^[1-9]\d{0,5}$/.test(revision)) issue('flow.revision', 'revision 须为 1 到 999999 的整数。', root);
  const facts = new Map<string, Fact>();
  const grants = new Set<string>();
  const published: string[] = [];
  const nodes: LocalNode[] = [];
  for (const child of root.children ?? []) {
    if (!isTag(child, 'fact')) { nodes.push(child); continue; }
    const name = child.attrs?.name ?? '';
    const fact = parseFact(child);
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(name) || Object.hasOwn(Object.prototype, name) ||
        facts.has(name) || facts.size >= 32 || !fact) {
      issue('flow.fact', '请检查变量名、类型、初值与取值范围；最多 32 个不重名的变量。', child);
    } else facts.set(name, fact);
  }
  const localNames = [...Object.keys(document.bindings), ...Object.keys(document.computations ?? {})];
  if (localNames.some((name) => name.startsWith('story_'))) {
    issue('flow.reserved', 'story_ 前缀仅用于只读剧情变量。', root);
  }
  for (const external of Object.values(document.externals ?? {})) {
    const name = external.name.slice('story_'.length);
    const fact = facts.get(name);
    if (!external.name.startsWith('story_') || !fact ||
        external.type !== ({ bool: 'boolean', int: 'number', enum: 'string' } as const)[fact.type]) {
      issue('flow.external', 'external 只能读取同类型的 story_ 剧情变量：' + external.name, root);
    } else published.push(name);
  }
  if (nodes.length < 1 || nodes.length > SCENE_LIMIT) {
    issue('flow.scene-count', `需要 1 至 ${SCENE_LIMIT} 个场景。`, root);
  }
  for (const scene of nodes.slice(0, SCENE_LIMIT)) {
    if (!isTag(scene, 'scene')) {
      issue('flow.scene-placement', '场景必须是 <flow> 的直接子项。', scene);
      continue;
    }
    const sceneId = readId(scene, 'id');
    if (!sceneId) continue;
    if (scenes.has(sceneId)) {
      issue('flow.duplicate-scene', `场景 ID 重复：${sceneId}。`, scene);
      continue;
    }
    const ending = scene.attrs?.ending;
    if (ending !== undefined && ending !== 'true' && ending !== 'false') {
      issue('flow.ending', 'ending 须为 true 或 false。', scene);
    }
    const choices = new Map<string, FlowChoice>();
    const stack = [...(scene.children ?? [])].reverse();
    while (stack.length) {
      const node = stack.pop()!;
      if (isTag(node, 'fact') || isTag(node, 'scene') || isTag(node, 'flow')) {
        issue('flow.scene-placement', 'fact 与 scene 必须是 flow 的直接子项，不能嵌套流程。', node);
        continue;
      }
      if (!isTag(node, 'choice')) {
        if (node.children) stack.push(...[...node.children].reverse());
        continue;
      }
      if (!scene.children?.includes(node)) {
        issue('flow.nested-choice', 'choice 必须直接放在 scene 内；用 when 隐藏选项，不要套在 if 或其他组件中。', node);
        continue;
      }
      choiceCount += 1;
      if (choiceCount > CHOICE_LIMIT) {
        issue('flow.choice-count', `一组流程最多 ${CHOICE_LIMIT} 项选择。`, node);
        break;
      }
      const to = readId(node, 'to');
      const label = node.attrs?.label;
      const grant = readId(node, 'grant', true);
      const needs = readId(node, 'needs', true);
      const unless = readId(node, 'unless', true);
      if (!label?.trim() || label.length > 100) {
        issue('flow.label', '选择文案须为 1 至 100 字符。', node);
        continue;
      }
      if ([grant, needs, unless].some((flag) => flag && facts.has(flag))) {
        issue('flow.flag-conflict', '旧式标记不得与 fact 同名，请改用 when、requires 或 set。', node);
      }
      if (grant) grants.add(grant);
      const reason = node.attrs?.reason;
      if (label.includes('{{') || (reason !== undefined && (!reason.trim() || reason.length > 100 || reason.includes('{{')))) {
        issue('flow.copy', 'label 与 reason 需为 1 到 100 字的固定文本。', node);
      }
      const when = parseTerms(node.attrs?.when, facts, false);
      const requires = parseTerms(node.attrs?.requires, facts, false);
      const effects = parseTerms(node.attrs?.set, facts, true);
      if (!when || !requires || !effects) {
        const field = !when ? 'when' : !requires ? 'requires' : 'set';
        issue('flow.' + field, field + ' 的变量、类型或运算有误。最多 8 条，用分号分隔，每次只能写同一变量一次。', node);
        continue;
      }
      if (to) {
        choices.set(node.id, { nodeId: node.id, to, label, grant, needs, unless, when, requires, effects, reason });
        sourceNodes.set(node.id, node);
      }
    }
    if (ending === 'true' && choices.size) issue('flow.ending', '结局场景不能再包含选项。', scene);
    scenes.set(sceneId, { id: sceneId, nodeId: scene.id, ending: ending === 'true', choices });
  }
  if (start && !scenes.has(start)) issue('flow.start', `起始场景不存在：${start}。`, root);
  for (const scene of scenes.values()) {
    for (const choice of scene.choices.values()) {
      if (!scenes.has(choice.to)) {
        issue('flow.target', `选择「${choice.label}」指向不存在的场景：${choice.to}。`, sourceNodes.get(choice.nodeId)!);
      }
    }
  }
  if (issues.length || !id || !start) return { ok: false, issues };
  return { ok: true, document, plan: { id, revision, start, scenes, facts, grants, published } };
}

export function startFlow(plan: FlowPlan): FlowState {
  const values = Object.fromEntries([...plan.facts].map(([name, fact]) => [name, fact.initial]));
  return { scene: plan.start, flags: new Set(), values, moves: 0 };
}

export function storyExternals(plan: FlowPlan, state: FlowState): Values {
  return Object.fromEntries(plan.published.map((name) => ['story_' + name, state.values[name]]));
}

function matches(terms: readonly Term[], values: Values) {
  return terms.every(({ name, op, value }) => {
    const current = values[name];
    switch (op) {
      case '=': return current === value;
      case '!=': return current !== value;
      case '>': return current > value;
      case '>=': return current >= value;
      case '<': return current < value;
      case '<=': return current <= value;
      default: return false;
    }
  });
}

function effectValue(term: Term, values: Values) {
  return term.op === '+=' ? Number(values[term.name]) + Number(term.value) : term.value;
}

// Rendering, replay, analysis and the reducer share this exact guard, including bounds.
export function choiceAvailability(plan: FlowPlan, state: FlowState, choice: FlowChoice) {
  if (!matches(choice.when, state.values)) return 'hidden';
  if ((choice.unless && state.flags.has(choice.unless)) || (choice.needs && !state.flags.has(choice.needs)) ||
      !matches(choice.requires, state.values)) return 'locked';
  if (choice.effects.some((term) => !accepts(plan.facts.get(term.name)!, effectValue(term, state.values)))) return 'limit';
  return 'available';
}

export function followChoice(plan: FlowPlan, state: FlowState, from: string, nodeId: string, expectedMoves = state.moves): FlowState {
  if (from !== state.scene || expectedMoves !== state.moves) return state;
  const choice = plan.scenes.get(from)?.choices.get(nodeId);
  if (!choice || choiceAvailability(plan, state, choice) !== 'available' || !plan.scenes.has(choice.to)) return state;
  const flags = choice.grant && !state.flags.has(choice.grant) ? new Set([...state.flags, choice.grant]) : state.flags;
  const values = { ...state.values };
  for (const term of choice.effects) values[term.name] = effectValue(term, state.values);
  return { scene: choice.to, flags, values, moves: Math.min(Number.MAX_SAFE_INTEGER, state.moves + 1) };
}

export function flowStatus(plan: FlowPlan, state: FlowState) {
  const scene = plan.scenes.get(state.scene)!;
  if (scene.ending) return 'ending';
  if (!scene.choices.size) return 'unmarked';
  for (const choice of scene.choices.values()) {
    if (choiceAvailability(plan, state, choice) === 'available') return 'active';
  }
  return 'blocked';
}

// The first blocked state reached by breadth-first traversal has a shortest witness.
// Neither moves nor RMD inputs affect routing. Cycles alone are not reported as blocks.
export function inspectFlow(plan: FlowPlan) {
  type Step = { state: FlowState; previous: number; via?: FlowChoice };
  const queue: Step[] = [{ state: startFlow(plan), previous: -1 }];
  const key = (s: FlowState) => JSON.stringify([s.scene, [...s.flags].sort(), s.values]);
  const seen = new Map([[key(queue[0].state), 0]]);
  const incoming: number[][] = [[]];
  const reachesEnd = new Set<number>();
  function witness(index: number) {
    const path: FlowChoice[] = [];
    for (let i = index; queue[i].previous !== -1; i = queue[i].previous) path.push(queue[i].via!);
    return { scene: queue[index].state.scene, path: path.reverse() };
  }
  let transitions = 0;
  for (let index = 0; index < queue.length; index++) {
    const { state } = queue[index];
    const status = flowStatus(plan, state);
    if (status === 'blocked' || status === 'unmarked') {
      return { status, ...witness(index) } as const;
    }
    if (status === 'ending') reachesEnd.add(index);
    for (const choice of plan.scenes.get(state.scene)!.choices.values()) {
      if (++transitions > 8192) return { status: 'truncated' } as const;
      const next = followChoice(plan, state, state.scene, choice.nodeId);
      if (next === state) continue;
      const id = key(next);
      let target = seen.get(id);
      if (target === undefined) {
        if (seen.size >= 2048) return { status: 'truncated' } as const;
        target = queue.length;
        seen.set(id, target);
        incoming.push([]);
        queue.push({ state: next, previous: index, via: choice });
      }
      incoming[target].push(index);
    }
  }
  // Only a complete graph can establish that no path to any ending exists.
  // Set iteration visits newly added predecessors, including through cycles.
  for (const index of reachesEnd) {
    for (const parent of incoming[index]) reachesEnd.add(parent);
  }
  const trapped = queue.findIndex((_, index) => !reachesEnd.has(index));
  if (trapped >= 0) return { status: 'no-ending', ...witness(trapped) } as const;
  return { status: 'no-block-found' } as const;
}

// revision is author-controlled for incompatible route changes. Text, source
// offsets and RMD node IDs are deliberately absent. Saves are not proof of play.
export function saveFlow(plan: FlowPlan, state: FlowState) {
  return {
    version: 1, flow: plan.id, revision: plan.revision, scene: state.scene,
    flags: [...state.flags], values: { ...state.values }, moves: state.moves,
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export function restoreFlow(plan: FlowPlan, input: unknown): FlowState | null {
  if (!record(input) || Object.keys(input).length !== 7 ||
      input.version !== 1 || input.flow !== plan.id || input.revision !== plan.revision) return null;
  const { scene, flags, values, moves } = input;
  if (typeof scene !== 'string' || !plan.scenes.has(scene) || !record(values) || Object.keys(values).length !== plan.facts.size ||
      typeof moves !== 'number' || !Number.isSafeInteger(moves) || moves < 0 ||
      !Array.isArray(flags) || flags.length > Math.min(moves, plan.grants.size) ||
      !flags.every((flag) => plan.grants.has(flag)) || new Set(flags).size !== flags.length) return null;
  const restored: Record<string, Value> = {};
  for (const [name, fact] of plan.facts) {
    const value = values[name];
    if (!Object.hasOwn(values, name) || !accepts(fact, value)) return null;
    restored[name] = value;
  }
  return { scene, flags: new Set(flags), values: restored, moves };
}
