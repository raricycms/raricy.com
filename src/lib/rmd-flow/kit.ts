import { compileLocal, type LocalDocument, type LocalNode } from 'reactive-md';
import { createLocalConfig, defineLocalComponent } from 'reactive-md/sdk';

const component = { version: '0.1.0', protocol: 'reactive-md-component/v1', capabilities: { interactive: true, static: true, ssr: true, offline: false } } as const;
const requiredText = { kind: 'string', required: true } as const;
const optionalText = { kind: 'string' } as const;

export const flowComponent = defineLocalComponent({
  ...component, name: 'flow', id: 'raricy/flow', form: 'container',
  props: { id: requiredText, start: requiredText },
  children: { kind: 'markdown' },
});
export const sceneComponent = defineLocalComponent({
  ...component, name: 'scene', id: 'raricy/scene', form: 'container',
  props: { id: requiredText }, children: { kind: 'markdown' },
});
export const choiceComponent = defineLocalComponent({
  ...component, name: 'choice', id: 'raricy/choice', form: 'leaf',
  props: { to: requiredText, label: requiredText, grant: optionalText, needs: optionalText, unless: optionalText },
  structure: { rule: 'none' },
});

export const flowConfig = createLocalConfig({ components: [flowComponent, sceneComponent, choiceComponent] });
export const noAuthorHtml = { enableCss: false, enableJavaScript: false, enableExtendedHtml: false } as const;
const SOURCE_LIMIT = 24_000;
const SCENE_LIMIT = 40;
const CHOICE_LIMIT = 160;
const slug = /^[a-z][a-z0-9-]{0,39}$/;

export type FlowIssue = Readonly<{ code: string; message: string; line: number }>;
export type FlowChoice = Readonly<{ nodeId: string; to: string; label: string; grant?: string; needs?: string; unless?: string }>;
export type FlowScene = Readonly<{ id: string; nodeId: string; choices: ReadonlyMap<string, FlowChoice> }>;
export type FlowPlan = Readonly<{ id: string; start: string; scenes: ReadonlyMap<string, FlowScene> }>;
export type FlowState = Readonly<{ scene: string; flags: ReadonlySet<string>; moves: number }>;
type FlowResult = { ok: true; document: LocalDocument; plan: FlowPlan } | { ok: false; issues: readonly FlowIssue[] };

function isTag(node: LocalNode, name: string): boolean {
  return node.type === 'hostComponent' && node.name === name;
}

export function compileFlow(source: string): FlowResult {
  if (source.length > SOURCE_LIMIT) {
    return { ok: false, issues: [{ code: 'flow.source-limit', message: '流程源码超过 24,000 字符。', line: 1 }] };
  }
  const compiled = compileLocal(source, {
    config: flowConfig, strict: true, ...noAuthorHtml,
    limits: { maxSyntaxNodes: 3200, maxParseWork: 160_000 },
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
  const nodes = root.children ?? [];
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
    const choices = new Map<string, FlowChoice>();
    const stack = [...(scene.children ?? [])].reverse();
    while (stack.length) {
      const node = stack.pop()!;
      if (isTag(node, 'scene') || isTag(node, 'flow')) {
        issue('flow.scene-placement', '场景里不能嵌套另一组流程或场景。', node);
        continue;
      }
      if (!isTag(node, 'choice')) {
        if (node.children) stack.push(...[...node.children].reverse());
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
      if (to) {
        choices.set(node.id, { nodeId: node.id, to, label, grant, needs, unless });
        sourceNodes.set(node.id, node);
      }
    }
    scenes.set(sceneId, { id: sceneId, nodeId: scene.id, choices });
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
  return { ok: true, document, plan: { id, start, scenes } };
}

export function startFlow(plan: FlowPlan): FlowState {
  return { scene: plan.start, flags: new Set(), moves: 0 };
}

export function choiceAvailability(choice: FlowChoice, flags: ReadonlySet<string>): 'available' | 'needs-flag' | 'already-used' {
  if (choice.unless && flags.has(choice.unless)) return 'already-used';
  if (choice.needs && !flags.has(choice.needs)) return 'needs-flag';
  return 'available';
}

export function followChoice(plan: FlowPlan, state: FlowState, from: string, nodeId: string): FlowState {
  if (from !== state.scene) return state;
  const choice = plan.scenes.get(from)?.choices.get(nodeId);
  if (!choice || choiceAvailability(choice, state.flags) !== 'available' || !plan.scenes.has(choice.to)) return state;
  const flags = choice.grant && !state.flags.has(choice.grant) ? new Set([...state.flags, choice.grant]) : state.flags;
  return { scene: choice.to, flags, moves: state.moves + 1 };
}
