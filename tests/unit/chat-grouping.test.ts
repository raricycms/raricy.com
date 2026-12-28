// @vitest-environment jsdom
// ─────────────────────────────────────────────────────────────────────────────
// chat-grouping.test.ts —— 讨论区「中轴时间胶囊 + 同人连续头像合并」统一判据
//
// 【被测的是什么】
//   · markTimeSeparators：何时在消息前插中轴时间胶囊（首条 / 跨日 / 距上条 > 5 分钟）
//   · markGroupedMessages：何时隐藏头像并紧贴上一条气泡（仅当同人且中间无任何中轴胶囊：
//     时间戳 / 拍一拍 / 以下是新消息）
// ─────────────────────────────────────────────────────────────────────────────

import { describe, expect, it } from 'vitest';
import {
  CHAT_GROUP_WINDOW_MS,
  markGroupedMessages,
  markTimeSeparators,
} from '@/app/chat/ChatMessageItem';
import type { ChatMessageDTO } from '@/lib/chat-shared';

/** 造一条消息：只填判据用得上的字段，其余给空值。 */
function msg(
  id: number,
  author: string,
  at: string | null,
  opts: { pat?: boolean } = {}
): ChatMessageDTO {
  return {
    id,
    channel_id: 'lobby',
    author: { id: author, username: author, avatar_url: '', frame_url: null, bubble_key: null, is_admin: false },
    content: `m${id}`,
    image: null,
    image_missing: false,
    blog: null,
    blog_missing: false,
    pat: opts.pat ? { target_id: 'someone', target_name: '某人' } : null,
    reply: null,
    is_deleted: false,
    created_at: at,
  };
}

/** 同一天里的钟面时刻串。 */
const t = (h: number, m: number) =>
  `2026-09-22T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;

/** 断言等长（渲染层按下标取用 groupedFlags[i]，长度错了会静默错位）。 */
function expectFlags(messages: ChatMessageDTO[], expected: boolean[]) {
  const flags = markGroupedMessages(messages);
  expect(flags).toHaveLength(messages.length);
  expect(flags).toEqual(expected);
}

describe('markGroupedMessages', () => {
  it('空列表 → 空数组；单条 → 首条照常画表头', () => {
    expect(markGroupedMessages([])).toEqual([]);
    expectFlags([msg(1, 'A', t(10, 0))], [false]);
  });

  it('同人接连发言 → 串首画表头，后续省略', () => {
    expectFlags(
      [msg(1, 'A', t(10, 0)), msg(2, 'A', t(10, 1)), msg(3, 'A', t(10, 2))],
      [false, true, true]
    );
  });

  it('仅在中间插入时间胶囊（相邻间隔 > 5 分钟）时才重新发起新头像', () => {
    // 0 / 4 / 8 分钟：相邻仅隔 4 分钟，中间无时间胶囊 → 保持同一头像簇
    const continuous = [msg(1, 'A', t(10, 0)), msg(2, 'A', t(10, 4)), msg(3, 'A', t(10, 8))];
    expect(markTimeSeparators(continuous)).toEqual([true, false, false]);
    expectFlags(continuous, [false, true, true]);

    // 0 / 4 / 10 分钟：第 3 条距上条 6 分钟 > 5 分钟，插时间胶囊 → 重新发起新头像；其后紧跟的再并入
    const gapped = [
      msg(1, 'A', t(10, 0)),
      msg(2, 'A', t(10, 4)),
      msg(3, 'A', t(10, 10)),
      msg(4, 'A', t(10, 11)),
    ];
    expect(markTimeSeparators(gapped)).toEqual([true, false, true, false]);
    expectFlags(gapped, [false, true, false, true]);

    // 窗口恰好是 5 分钟（含端点），6 分钟则插时间胶囊并断开
    expectFlags([msg(1, 'A', t(10, 0)), msg(2, 'A', t(10, 5))], [false, true]);
    expectFlags([msg(1, 'A', t(10, 0)), msg(2, 'A', t(10, 6))], [false, false]);
    expect(CHAT_GROUP_WINDOW_MS).toBe(5 * 60_000);
  });

  it('中间隔了「以下是新消息」胶囊 → 即使同人且 1 分钟内也重新发起新头像', () => {
    const list = [msg(1, 'A', t(10, 0)), msg(2, 'A', t(10, 1)), msg(3, 'A', t(10, 2))];
    expect(markGroupedMessages(list, { unreadAnchor: 1 })).toEqual([false, false, true]);
  });

  it('换人插话 → 两边都断开（插话者与回到发言的人都画表头）', () => {
    expectFlags(
      [msg(1, 'A', t(10, 0)), msg(2, 'B', t(10, 1)), msg(3, 'A', t(10, 2))],
      [false, false, false]
    );
    // B 接着又说一句 → B 自己的串照样合并
    expectFlags(
      [msg(1, 'A', t(10, 0)), msg(2, 'B', t(10, 1)), msg(3, 'B', t(10, 2))],
      [false, false, true]
    );
  });

  it('拍一拍：自己不做后继，也不做串首（前后两条都画表头）', () => {
    const pat = msg(2, 'A', t(10, 1), { pat: true });
    expectFlags([msg(1, 'A', t(10, 0)), pat, msg(3, 'A', t(10, 2))], [false, false, false]);
    // 拍一拍后面那条是新串首：再往后又并起来
    expectFlags(
      [msg(1, 'A', t(10, 0)), pat, msg(3, 'A', t(10, 2)), msg(4, 'A', t(10, 3))],
      [false, false, false, true]
    );
  });

  it('跨自然日 → 断开（日期分隔线插在两条之间，表头必须跟着出现）', () => {
    expectFlags(
      [
        msg(1, 'A', '2026-09-22T23:59:00.000Z'),
        msg(2, 'A', '2026-09-23T00:01:00.000Z'),
      ],
      [false, false]
    );
  });

  it('时间戳缺失 / 不可解析 → 不并（读不出间隔就不合并），且从它起另起一串', () => {
    // 前一条没有时间戳：后一条的无从判断，照常画表头
    expectFlags([msg(1, 'A', null), msg(2, 'A', t(10, 0))], [false, false]);
    // 中间一条坏掉：它自己画表头，其后那条也不能跨过它去并
    expectFlags(
      [msg(1, 'A', t(10, 0)), msg(2, 'A', '不是时间'), msg(3, 'A', t(10, 1))],
      [false, false, false]
    );
    // 再往后恢复：坏掉的那条之后，新的串从 10:01 起算
    expectFlags(
      [
        msg(1, 'A', t(10, 0)),
        msg(2, 'A', '不是时间'),
        msg(3, 'A', t(10, 1)),
        msg(4, 'A', t(10, 2)),
      ],
      [false, false, false, true]
    );
  });

  it('已删除的消息照常参与合并（占位泡也是这一串里的一条）', () => {
    const deleted = { ...msg(2, 'A', t(10, 1)), is_deleted: true, content: '[该消息已删除]' };
    expectFlags([msg(1, 'A', t(10, 0)), deleted], [false, true]);
  });
});
