// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { choiceAvailability, compileFlow, flowStatus, followChoice, inspectFlow, restoreFlow, saveFlow, startFlow } from '@/lib/rmd-flow/kit';
import { FlowReader } from '@/lib/rmd-flow/reader';
import { ARCHIVE_SOURCE, CHEMISTRY_SOURCE } from '@/lib/rmd-flow/examples';

const basic = `<flow id="sample" start="hall">
<scene id="hall">

**大厅**

<choice to="lab" label="进实验室">

<choice to="exit" label="开门" needs="key">

</scene>

<scene id="lab">

<choice to="hall" label="取钥匙" grant="key" unless="key">

<choice to="hall" label="返回">

</scene>

<scene id="exit">

走出大门。

</scene>
</flow>`;

function read(source = basic) {
  const result = compileFlow(source);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.plan;
}

function issueCodes(source: string) {
  const result = compileFlow(source);
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

describe('Flow Kit', () => {
  it('compiles both real demos with the same registered flow primitives', () => {
    expect(read(ARCHIVE_SOURCE).scenes.size).toBeGreaterThan(5);
    expect(read(CHEMISTRY_SOURCE).scenes.size).toBeGreaterThan(3);
  });

  it('requires the flag, commits a movement and flag together, and prevents duplicate or stale actions', () => {
    const plan = read();
    const [enter, leave] = [...plan.scenes.get('hall')!.choices.keys()];
    const [take, returnToHall] = [...plan.scenes.get('lab')!.choices.keys()];
    const initial = startFlow(plan);
    expect(followChoice(plan, initial, 'hall', leave)).toBe(initial);
    const lab = followChoice(plan, initial, 'hall', enter);
    expect(lab.scene).toBe('lab');
    expect(followChoice(plan, lab, 'hall', enter)).toBe(lab);
    const hasKey = followChoice(plan, lab, 'lab', take);
    expect(hasKey.scene).toBe('hall');
    expect([...hasKey.flags]).toEqual(['key']);
    const revisit = followChoice(plan, hasKey, 'hall', enter);
    expect(followChoice(plan, revisit, 'lab', take)).toBe(revisit);
    const hall = followChoice(plan, revisit, 'lab', returnToHall);
    expect(hall.flags).toBe(hasKey.flags);
    expect(followChoice(plan, hall, 'hall', leave).scene).toBe('exit');
    expect(startFlow(plan).flags.size).toBe(0);
  });

  it('rejects duplicate scenes, missing targets, and missing entry scenes', () => {
    expect(issueCodes(basic.replace('id="exit"', 'id="lab"'))).toContain('flow.duplicate-scene');
    expect(issueCodes(basic.replace('to="exit"', 'to="missing"'))).toContain('flow.target');
    expect(issueCodes(basic.replace('start="hall"', 'start="missing"'))).toContain('flow.start');
  });

  it('keeps author scripts inert and accepts ordinary RMD controls nested in a scene', () => {
    const annotated = basic.replace('**大厅**', '**大厅**\n\n<toggle bind="noted" label="看过地图">');
    const result = compileFlow(annotated);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.document.usedComponents).toContain('toggle');
    const inert = compileFlow(basic.replace('**大厅**', '<script>window.example = true</script>'));
    expect(inert.ok).toBe(true);
    if (inert.ok) {
      expect(inert.document.capabilities).toBeUndefined();
      expect(inert.document.nodes[0].children?.[0].children?.[0]).toMatchObject({ type: 'fallback' });
    }
    expect(issueCodes('a'.repeat(24_001))).toEqual(['flow.source-limit']);
  });
});

const typed = `<external name="story_card" type="boolean">
<external name="story_count" type="number">

<flow id="ferry" start="pier" revision="2">
<fact name="card" type="bool" initial="false">
<fact name="count" type="int" initial="0" min="0" max="1">
<fact name="route" type="enum" values="shore,deck" initial="shore">

<scene id="pier">

<toggle bind="card" label="笔记">

<if when="{{ story_card }}">

**{{ story_count }}**

</if>

<choice to="pier" label="验票" set="route=deck;card=true;count+=1" grant="stamp">

<choice to="end" label="秘密" when="card=true;route=deck" needs="stamp">

<choice to="end" label="开船" requires="count>=1;card=true" reason="缺票" set="card=false">

</scene>

<scene id="end" ending="true">

船开了。

</scene>
</flow>`;

describe('Flow Kit route state', () => {
  it('shares the same guard for display and transition, rejecting hidden, locked, stale or overflowing operations', () => {
    const plan = read(typed);
    const [take, secret, leave] = [...plan.scenes.get('pier')!.choices.values()];
    const empty = startFlow(plan);
    expect(choiceAvailability(plan, empty, secret)).toBe('hidden');
    expect(choiceAvailability(plan, empty, leave)).toBe('locked');
    for (const id of [secret.nodeId, leave.nodeId, 'missing']) expect(followChoice(plan, empty, 'pier', id)).toBe(empty);
    const first = followChoice(plan, empty, 'pier', take.nodeId);
    expect(first.values).toEqual({ card: true, route: 'deck', count: 1 });
    expect([...first.flags]).toEqual(['stamp']);
    expect(empty.values.card).toBe(false);
    expect(followChoice(plan, first, 'pier', leave.nodeId, 0)).toBe(first);
    expect(choiceAvailability(plan, first, take)).toBe('limit');
    expect(followChoice(plan, first, 'pier', take.nodeId)).toBe(first);
    expect(choiceAvailability(plan, first, secret)).toBe('available');
    const end = followChoice(plan, first, 'pier', leave.nodeId);
    expect(end.values.card).toBe(false);
    expect(flowStatus(plan, end)).toBe('ending');
  });

  it('rejects bad domains, undeclared reads, conflicting names, nested choices and nonliteral effects', () => {
    for (const [before, after, code] of [
      ['initial="0"', 'initial="2"', 'flow.fact'],
      ['initial="false"', 'initial="yes"', 'flow.fact'],
      ['values="shore,deck"', 'values="shore,shore"', 'flow.fact'],
      ['name="route"', 'name="count"', 'flow.fact'],
      ['name="route"', 'name="bad-name"', 'flow.fact'],
      ['type="number"', 'type="string"', 'flow.external'],
      ['bind="card"', 'bind="story_shadow"', 'flow.reserved'],
      ['grant="stamp"', 'grant="card"', 'flow.flag-conflict'],
      ['route=deck;card=true', 'route=other;card=true', 'flow.set'],
      ['count+=1', 'count+=1;count=0', 'flow.set'],
      ['count+=1', 'count=next()', 'flow.set'],
      ['count>=1', 'missing>=1', 'flow.requires'],
      ['card=true;route=deck', 'card>=1;route=deck', 'flow.when'],
      ['**{{ story_count }}**', '<choice to="end" label="隐藏">', 'flow.nested-choice'],
      ['船开了。', '<choice to="pier" label="返回">', 'flow.ending'],
    ]) expect(issueCodes(typed.replace(before, after)), after).toContain(code);
  });

  it('uses stable scene IDs and checked JSON data across prose edits', () => {
    const plan = read(typed);
    const state = followChoice(plan, startFlow(plan), 'pier', [...plan.scenes.get('pier')!.choices.keys()][0]);
    const data = JSON.parse(JSON.stringify(saveFlow(plan, state)));
    const revised = read(typed.replace('<toggle', '清晨。\n\n<toggle'));
    expect(restoreFlow(revised, data)).toEqual(state);
    expect(restoreFlow(read(typed.replace('revision="2"', 'revision="3"')), data)).toBeNull();
    for (const patch of [
      { version: 2 }, { flow: 'other' }, { scene: 'missing' }, { flags: {} }, { flags: ['other'] },
      { flags: ['stamp', 'stamp'] }, { moves: 1.25 }, { moves: -1 }, { values: {} }, { extra: 1 },
      { values: { ...data.values, count: 2 } }, { values: { ...data.values, route: 'port' } },
      { values: { ...data.values, card: 'true' } },
    ]) expect(restoreFlow(plan, { ...data, ...patch })).toBeNull();
  });

  it('replays the shortest witness for a state-dependent trap and distinguishes unfinished scenes and cycles', () => {
    const ferry = `<flow id="ferry" start="post">
<scene id="post">
<choice to="pier" label="面交" grant="met">
<choice to="pier" label="等信">
</scene>
<scene id="pier">
<choice to="deck" label="验票" grant="spent" unless="spent">
<choice to="end" label="告别" needs="met">
<choice to="end" label="留岸" unless="spent">
</scene>
<scene id="deck">
<choice to="pier" label="回岸">
<choice to="end" label="随船">
</scene>
<scene id="end" ending="true">
完。
</scene>
</flow>`;
    const plan = read(ferry);
    const result = inspectFlow(plan);
    if (result.status !== 'blocked') throw new Error(result.status);
    expect(result.path).toHaveLength(3);
    let state = startFlow(plan);
    for (const step of result.path) state = followChoice(plan, state, state.scene, step.nodeId);
    expect(state.scene).toBe('pier');
    expect([...state.flags]).toEqual(['spent']);
    expect(flowStatus(plan, state)).toBe('blocked');
    expect(inspectFlow(read()).status).toBe('unmarked');
    const loop = basic.replace('走出大门。', '<choice to="exit" label="等">');
    expect(inspectFlow(read(loop)).status).toBe('no-ending');
    expect(inspectFlow(read(typed.replace('max="1"', 'max="4096"'))).status).toBe('truncated');
    for (const source of [ARCHIVE_SOURCE, CHEMISTRY_SOURCE]) expect(inspectFlow(read(source)).status).toBe('no-block-found');
  });

  it('projects canonical facts into nested RMD prose but never routes from an editable control', async () => {
    const result = compileFlow(typed);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const options = () => Array.from(host.querySelectorAll<HTMLButtonElement>('section button'));
    try {
      await act(async () => root.render(createElement(FlowReader, { plan: result.plan, document: result.document })));
      expect(options().map((button) => button.disabled)).toEqual([false, true]);
      const counterHidden = () => Boolean(host.querySelector('strong')?.closest('[hidden]'));
      expect(counterHidden()).toBe(true);
      await act(async () => host.querySelector('input')!.click());
      expect(counterHidden()).toBe(true);
      expect(options().map((button) => button.disabled)).toEqual([false, true]);
      await act(async () => options()[0].click());
      expect(counterHidden()).toBe(false);
      expect(host.querySelector('strong')?.textContent).toBe('1');
      expect(options().map((button) => button.disabled)).toEqual([true, false, false]);
      await act(async () => options()[1].click());
      expect(host.querySelector('[data-flow-status]')?.getAttribute('data-flow-status')).toBe('ending');
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });
});
