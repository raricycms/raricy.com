'use client';

// ─────────────────────────────────────────────────────────────────────────────
// VoteEmbed — 投票交互组件
//   • 未投票且未锁定：展示可选项，点击选择 → 提交
//   • 已投票 / 已锁定：展示结果（顶部"共 X 票" + 计数/百分比条），高亮已投项
//
// 同文件另导出两个客户端小组件（复制 ID、创建者管理控制），供 vote/[id]/page.tsx
// 组装成完整的详情页交互。
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy } from 'lucide-react';
import { confirmDialog } from './confirm';
import ButtonSpinner from './ButtonSpinner';
import { showToast } from './toast';
import { useCopyFeedback } from './CopyButton';

interface OptionData {
  id: number;
  label: string;
  count: number;
  percentage: number;
}

interface Props {
  voteId: string;
  isLocked: boolean;
  initialUserVoted: number | null;
  initialTotal: number;
  initialOptions: OptionData[];
}

export default function VoteEmbed({
  voteId,
  isLocked,
  initialUserVoted,
  initialTotal,
  initialOptions,
}: Props) {
  const router = useRouter();
  const [options, setOptions] = useState<OptionData[]>(initialOptions);
  const [total, setTotal] = useState(initialTotal);
  const [userVoted, setUserVoted] = useState<number | null>(initialUserVoted);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  /** 投票已提交、但重新拉取服务端结果失败时的提示（与「投票失败」区分，R3-123）。 */
  const [resultError, setResultError] = useState<string | null>(null);

  const showResults = userVoted !== null || isLocked;

  async function submit() {
    if (selected == null) return;
    setLoading(true);
    setResultError(null);
    try {
      const res = await fetch(`/api/votes/${voteId}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ optionId: selected }),
      });
      const data = await res.json();
      if (data.code === 200) {
        // 口径与正文里的嵌入投票（SiteEmbedView.InteractiveVote）一致：**以服务端为准**
        // 重新拉一次结果，不做本地乐观累加（本地累加会与并发投票的真实票数漂开）。
        setUserVoted(selected);
        setSelected(null);
        try {
          const refreshed = await fetch(`/api/votes/${voteId}`, { credentials: 'same-origin' });
          const json = (await refreshed.json().catch(() => null)) as {
            code?: number;
            data?: { options?: OptionData[]; total_votes?: number; user_voted?: number | null };
          } | null;
          const next = json?.code === 200 ? json.data : null;
          if (next?.options && typeof next.total_votes === 'number') {
            setOptions(next.options);
            setTotal(next.total_votes);
            setUserVoted(next.user_voted ?? selected);
          } else {
            // 已提交成功但结果拉不到：保留结果视图（用提交前那份计数）并明确提示，
            // 不吞错、也不把「已提交」说成「投票失败」。
            setResultError('投票已提交，但结果加载失败');
          }
        } catch {
          setResultError('投票已提交，但结果加载失败');
        }
        // 刷新服务端组件，让顶部 meta"已投票"绿色徽章出现
        router.refresh();
      } else {
        showToast('投票失败：' + (data.message || '未知错误'), 'error');
      }
    } catch (err) {
      console.error(err);
      showToast('出错了，请稍后再试', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="vote-embed-widget">
      {/* 这里**不**渲染「已锁定」徽章：详情页的 meta 行（page.tsx）已经有一个，
          两边都写就会并排出现两个一模一样的徽章 —— 徽章属于页面元信息，不属于组件本身。
          （正文里的嵌入由 reactive/site-embed-static.tsx 的 VoteWidget 渲染自己的徽章。） */}
      {showResults && <p className="vote-embed-total numeric">共 {total} 票</p>}
      {resultError && (
        <p className="vote-embed-total" role="alert">
          {resultError}
        </p>
      )}

      {options.map((o) => {
        const isMine = userVoted === o.id;
        const isChosen = selected === o.id;

        if (showResults) {
          return (
            <div
              key={o.id}
              className={`vote-embed-option vote-embed-option--result${
                isMine ? ' vote-embed-option--voted' : ''
              }`}
            >
              <div className="vote-embed-bar" style={{ width: `${o.percentage}%` }} />
              <div className="vote-embed-option-content">
                <span className="vote-embed-option-label">{o.label}</span>
                <span className="vote-embed-option-stats numeric">
                  <span>{o.count} 票</span>
                  <span className="vote-embed-option-pct">{o.percentage}%</span>
                </span>
              </div>
            </div>
          );
        }

        return (
          <button
            key={o.id}
            type="button"
            onClick={() => setSelected(o.id)}
            className={`vote-embed-option${isChosen ? ' vote-embed-option--selected' : ''}`}
          >
            <div className="vote-embed-option-content">
              <span className="vote-embed-option-label">{o.label}</span>
            </div>
          </button>
        );
      })}

      {!showResults && (
        <button
          type="button"
          onClick={submit}
          disabled={loading || selected == null}
          aria-busy={loading || undefined}
          className="vote-embed-submit"
        >
          {loading ? (
            <>
              <ButtonSpinner /> 投票中…
            </>
          ) : (
            '投票'
          )}
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// VoteIdCopy — ID 行 + 复制按钮（就地 Copy → ✓ 1.5s 回退，不刷 Toast）
// ─────────────────────────────────────────────────────────────────────────────
export function VoteIdCopy({ voteId }: { voteId: string }) {
  const { copied, copy } = useCopyFeedback(1500);

  return (
    <div className="vote-item__id" style={{ marginTop: 12 }}>
      <span>ID：</span>
      <code>{voteId}</code>
      <button
        type="button"
        className={`vote-item__copy-btn${copied ? ' is-copied' : ''}`}
        onClick={() => void copy(voteId, '复制失败，请手动复制：' + voteId)}
      >
        {copied ? (
          <Check size={12} strokeWidth={2.2} aria-hidden="true" />
        ) : (
          <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
        )}
        <span>{copied ? '已复制' : '复制'}</span>
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// VoteDetailControls — 底部操作区
//   • 所有人：返回上页
//   • 创建者：锁定/解锁、删除，以及"查看详细投票情况"折叠
// 管理动作走 `/api/votes/:id`（PATCH 锁 / DELETE 删）—— 与站外机器人**同一条路**。
// 此前这三件事是页面自己的 server action，于是成了「人有、机器人没有」：RSC 协议
// （action id 随构建变）站外调不动。**这条接口同时是对外契约**，改文案要同步
// `docs/bot/vote-bot.md`。
// ─────────────────────────────────────────────────────────────────────────────
interface VoterGroup {
  label: string;
  count: number;
  voters: string[];
}

interface ControlsProps {
  voteId: string;
  isCreator: boolean;
  isLocked: boolean;
  voterGroups: VoterGroup[];
}

export function VoteDetailControls({
  voteId,
  isCreator,
  isLocked,
  voterGroups,
}: ControlsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [showVoters, setShowVoters] = useState(false);

  /** 锁定 / 解锁。成功后 refresh —— 「已锁定」徽标与结果视图都是服务端渲染的。 */
  async function setLocked(locked: boolean) {
    const res = await fetch(`/api/votes/${voteId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ locked }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.code !== 200) throw new Error(data.message || '操作失败');
    router.refresh();
  }

  /** 软删除。成功后离开详情页 —— 它已经不存在了（再进来是 404）。 */
  async function remove() {
    const res = await fetch(`/api/votes/${voteId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.code !== 200) throw new Error(data.message || '删除失败');
    router.push('/vote');
  }

  async function run(
    fn: () => Promise<void>,
    confirmOpts: { title: string; message: string; confirmText: string; tone?: 'primary' | 'danger' },
    errPrefix = ''
  ) {
    const ok = await confirmDialog(confirmOpts);
    if (!ok) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      // 失败原因是接口回的那句 message（403 无权 / 404 不存在），原文呈现
      showToast(errPrefix + (e instanceof Error ? e.message : '未知错误'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => history.back()}
          disabled={busy}
        >
          返回上页
        </button>

        {isCreator &&
          (isLocked ? (
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy}
              onClick={() =>
                run(() => setLocked(false), {
                  title: '解锁投票',
                  message: '确定要解锁此投票吗？',
                  confirmText: '解锁',
                  tone: 'primary',
                })
              }
            >
              解锁投票
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy}
              onClick={() =>
                run(() => setLocked(true), {
                  title: '锁定投票',
                  message: '确定要锁定此投票吗？锁定后所有人都不能投票，但可以看到结果。',
                  confirmText: '锁定',
                  tone: 'primary',
                })
              }
            >
              锁定投票
            </button>
          ))}

        {isCreator && (
          <button
            type="button"
            className="btn btn--danger-soft"
            disabled={busy}
            onClick={() =>
              run(
                remove,
                {
                  title: '删除投票',
                  message: '确定要删除此投票吗？此操作不可恢复。',
                  confirmText: '删除',
                  tone: 'danger',
                },
                '删除失败：'
              )
            }
          >
            删除投票
          </button>
        )}
      </div>

      {isCreator && (
        <div style={{ marginTop: '1rem' }}>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => setShowVoters((v) => !v)}
          >
            {showVoters ? '收起详细投票情况' : '查看详细投票情况'}
          </button>
          {showVoters && (
            <div
              style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
            >
              {voterGroups.map((g, i) => (
                <div key={i} style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
                  <strong style={{ color: 'var(--color-text-primary)' }}>{g.label}</strong>（<span className="numeric">{g.count}</span> 票）：
                  {g.voters.length > 0 ? g.voters.join('、') : '暂无投票'}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}