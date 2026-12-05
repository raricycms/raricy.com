// ─────────────────────────────────────────────────────────────────────────────
// invites.ts —— 邀请码生成、列表、撤销
//
// 【码值绝不进审计日志】12 位邀请码就是注册凭证，不该在库里多抄一份到审计表 ——
// 日志是要被翻、被导出、将来还可能被改成公示的，而码值只需躺在 invite_codes 里。
// 撤销那条路径只记数字 id（见 src/lib/invite-code.ts 的说明）。
// 列表里显示码值是没问题的 —— 那是操作者自己的屏幕。
// ─────────────────────────────────────────────────────────────────────────────

import { ymdhms } from '../../../src/lib/format';
import { renderTable } from '../output';
import { CliError, type CommandSpec } from '../types';

export const inviteCommands: CommandSpec[] = [
  {
    name: 'invite generate',
    summary: '生成邀请码（填了即升 core）',
    group: 'invites',
    order: 0,
    args: [
      {
        name: 'count',
        flags: ['-n', '--count'],
        kind: 'int',
        defaultValue: 1,
        label: '生成几个',
        help: '正整数，默认 1；一次最多 20 个',
        prompt: { type: 'number' as const, integer: true, min: 1 },
        validate: (raw) => {
          const n = Number.parseInt(raw, 10);
          if (!Number.isInteger(n) || n < 1) return '数量必须是正整数';
          return n > 20 ? '一次最多生成 20 个' : null;
        },
      },
    ],
    async run(ctx) {
      const { generateInviteCode } = await import('../../../src/lib/invite-code');
      const count = Number(ctx.args.count ?? 1);
      const codes: string[] = [];
      for (let i = 0; i < count; i++) codes.push(await generateInviteCode());

      return {
        lines: [ctx.io.green(`成功：已生成 ${codes.length} 个邀请码`), '', ...codes.map((c) => `  ${c}`)],
        notes: ['把码交给对方，注册时填在邀请码一栏即可升为 core。'],
        json: { codes },
      };
    },
  },

  {
    name: 'invite list',
    summary: '列出邀请码',
    group: 'invites',
    order: 1,
    readOnly: true,
    args: [
      {
        name: 'filter',
        flags: ['--filter'],
        defaultValue: 'all',
        label: '筛选',
        help: 'all | unused（未使用）| used（已使用）',
        prompt: {
          type: 'select' as const,
          choices: [
            { value: 'all', label: '全部' },
            { value: 'unused', label: '仍可使用', hint: '未使用且有效' },
            { value: 'used', label: '仅已使用' },
          ],
        },
        validate: (raw) => (['all', 'unused', 'used'].includes(raw) ? null : '只能是 all / unused / used'),
      },
      { name: 'page', flags: ['--page'], kind: 'int', label: '页码', help: '默认 1' },
    ],
    async run(ctx) {
      const { INVITE_STATUS_LABELS, listInviteCodes } = await import('../../../src/lib/invite-code');
      const r = await listInviteCodes({
        page: Number(ctx.args.page ?? 1),
        perPage: 20,
        filter: String(ctx.args.filter) as 'all' | 'unused' | 'used',
      });

      const lines = renderTable(
        [
          { key: 'code', title: '邀请码', maxWidth: 14 },
          { key: 'state', title: '状态', maxWidth: 8 },
          { key: 'usedBy', title: '使用者', maxWidth: 18 },
          { key: 'createdAt', title: '生成时间', maxWidth: 19 },
          { key: 'expiresAt', title: '到期时间', maxWidth: 19 },
          { key: 'id', title: 'ID', align: 'right' },
        ],
        r.codes.map((c) => ({
          code: c.code,
          state: INVITE_STATUS_LABELS[c.status],
          usedBy: c.usedByName ?? '—',
          createdAt: ymdhms(c.createdAt) ?? '—',
          expiresAt: ymdhms(c.expiresAt) ?? '—',
          id: c.id,
        })),
        { maxWidth: ctx.io.width(), emptyText: '（没有邀请码）' }
      );

      return { lines, notes: [`共 ${r.total} 个，第 ${r.page}/${r.pages} 页`], json: r };
    },
  },

  {
    name: 'invite revoke',
    summary: '撤销未使用的邀请码（不可逆）',
    group: 'invites',
    order: 2,
    needsActor: true,
    danger: 'irreversible',
    details: [
      '运维签发的码会被永久删除。成员码会标记为已撤回，并保留签发记录。',
      '已使用的邀请码不能撤销。',
    ].join('\n'),
    args: [
      {
        name: 'code',
        flags: [],
        positional: 0,
        required: true,
        label: '邀请码或 ID',
        help: '12 位邀请码，或列表里的数字 ID',
        prompt: { type: 'input' as const },
        validate: (raw) => (raw.trim() ? null : '请填邀请码或 ID'),
      },
    ],
    async describe(ctx) {
      const key = String(ctx.args.code).trim();
      const { findInviteCode, inviteStatus } = await import('../../../src/lib/invite-code');
      const { nowForDb } = await import('../../../src/lib/db-time');

      // 先在库里把它找出来，好在确认屏上把「要删的是哪个」摆清楚。
      // ★ 必须走 findInviteCode（与 revokeInviteCode 同一个函数）：早先这里是拿
      //   listInviteCodes 翻第一页（100 条）去找，第 100 行之后的码会被误报成
      //   「找不到」，而服务层明明能删 —— 确认屏与服务层看到的必须是同一行。
      const row = await findInviteCode(key);

      if (!row) throw new CliError(`错误：找不到邀请码 ${key}`);
      if (row.isUsed) {
        throw new CliError(
          `错误：邀请码已被 ${row.usedByUser?.username ?? '某用户'} 使用，不能撤销（撤销会丢失邀请来源记录）`
        );
      }
      if (inviteStatus(row, nowForDb()) !== 'active') throw new CliError('错误：该邀请码已失效');
      return [
        `邀请码：${row.code}（ID ${row.id}）`,
        `生成时间：${ymdhms(row.createdAt) ?? '—'}`,
        row.issuedBy === null ? '永久删除此运维码。' : '撤回此成员码，当周额度不退回。',
        '持码人将无法继续使用这枚邀请码。',
        '本次操作会写入审计日志（只记数字 ID，**不记码值**）。',
      ];
    },
    async run(ctx) {
      const { revokeInviteCode } = await import('../../../src/lib/invite-code');
      const r = await revokeInviteCode(String(ctx.args.code).trim(), ctx.actor!);
      if (!r.ok) throw new CliError(`错误：${r.message}`);
      return { lines: [ctx.io.green(`成功：${r.message}`)], json: { code: String(ctx.args.code).trim() } };
    },
  },
];
