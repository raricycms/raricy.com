import { describe, expect, it } from 'vitest';
import { compileFlow, followChoice, startFlow, type FlowPlan, type FlowState } from '@/lib/rmd-flow/kit';

const passage = [
  '墙沿还留着深浅不一的水印。值班员把会议记录平摊在桌上，没有指任何一句，只让你先自己读完。纸角上盖了一个日期，和你手里的副本隔了一天。你把这页重新放平，顺着页边被擦掉的页码继续往下找。',
  '门外有人换了钥匙，一声一声，先是碰到铁栏，再在门锁里停下。旁边那张平面图上画着一条废弃的通道。你不确定它真的通往下一间房，还是只是制图员没有来得及擦掉的旧线。空气里有一股雨停以后还不散的气味。',
  '柜子后面压着一卷磁带。标签说这是第三次口述，实际开头却只提到两个人。你核对过登记表，决定先把听见的话原样抄下，不帮任何人填上名字。走廊尽头的灯亮起来，会议室内的人还不知道你已经返回。',
] as const;

function stop(index: number) {
  const row = [
    `<scene id="desk-${index}">`,
    '',
    `## 第 ${index} 站：复核档案`,
    '',
  ];

  for (let paragraph = 0; paragraph < 3; paragraph += 1) {
    row.push(passage[(index + paragraph) % passage.length], '');
  }

  // Keep realistic RMD structure in the fixture; plain text alone underestimates parser work.
  if (index % 3 === 0) row.push(
    `<toggle bind="side_${index}" label="查看第 ${index} 站的边注">`,
    '',
    `<if when="{{ side_${index} }}">`,
    '**边注：**字迹较淡，仅能辨认出「已移交」三字。',
    '</if>',
    '',
  );

  if (index < 28) {
    row.push(`<choice to="desk-${index + 1}" label="继续" ${index === 8 ? 'grant="sealed"' : ''}>`, '');
  }
  if (index === 1) row.push('<choice to="desk-14" label="直接核对最后一批">', '');
  if (index === 12) row.push('<choice to="desk-4" label="回到资料间重新核对">', '');
  if (index === 28) row.push(
    '<choice to="publish" label="公开复核结果" needs="sealed">',
    '',
    '<choice to="shelve" label="只归档待核">',
    '',
  );
  row.push('</scene>');
  return row.join('\n');
}

function makeStory() {
  return [
    '<flow id="archive-night" start="desk-1">',
    ...Array.from({ length: 28 }, (_, offset) => stop(offset + 1)),
    '<scene id="publish" ending="true">\n\n核对了封签，你递出复核报告。\n\n</scene>',
    '<scene id="shelve" ending="true">\n\n你留下待核记录，把钥匙交回值班员。\n\n</scene>',
    '</flow>',
  ].join('\n\n');
}

function choose(plan: FlowPlan, state: FlowState, label: string) {
  const choice = [...(plan.scenes.get(state.scene)?.choices.values() ?? [])].find((item) => item.label === label);
  if (!choice) throw new Error(`Choice "${label}" missing at ${state.scene}`);
  return followChoice(plan, state, state.scene, choice.nodeId);
}

describe('Flow Kit representative mid-length source', () => {
  it('compiles a 30-scene RMD story and can reach both endings through different routes', () => {
    // No elapsed-time assertion: this pins a useful parser input, not a CPU or reading time.
    const result = compileFlow(makeStory());
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const { plan } = result;
    expect(plan.scenes.size).toBe(30);

    let complete = startFlow(plan);
    for (let index = 1; index < 12; index += 1) complete = choose(plan, complete, '继续');
    expect(complete.scene).toBe('desk-12');
    complete = choose(plan, complete, '回到资料间重新核对');
    expect(complete.scene).toBe('desk-4');
    for (let index = 4; index < 28; index += 1) complete = choose(plan, complete, '继续');
    expect(complete.scene).toBe('desk-28');
    expect(choose(plan, complete, '公开复核结果').scene).toBe('publish');

    let shortcut = choose(plan, startFlow(plan), '直接核对最后一批');
    expect(shortcut.scene).toBe('desk-14');
    for (let index = 14; index < 28; index += 1) shortcut = choose(plan, shortcut, '继续');
    expect(shortcut.scene).toBe('desk-28');
    expect(choose(plan, shortcut, '公开复核结果')).toBe(shortcut);
    expect(choose(plan, shortcut, '只归档待核').scene).toBe('shelve');
  });
});
