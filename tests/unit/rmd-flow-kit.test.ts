import { describe, expect, it } from 'vitest';
import { compileFlow, followChoice, startFlow } from '@/lib/rmd-flow/kit';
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
