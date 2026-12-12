'use client';

import 'reactive-md/styles.css';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LocalDocument } from 'reactive-md';
import { ArrowLeft, BookOpen, FlaskConical, FolderArchive } from 'lucide-react';
import { compileFlow, inspectFlow, restoreFlow, saveFlow, type FlowPlan, type FlowState } from '@/lib/rmd-flow/kit';
import { ARCHIVE_SOURCE, CHEMISTRY_SOURCE } from '@/lib/rmd-flow/examples';
import { FlowReader } from '@/lib/rmd-flow/reader';
import styles from './flow-kit.module.scss';

const DEMOS = [
  {
    id: 'archive', title: '041 号档案室', icon: FolderArchive, detail: '调查 · 双结局',
    description: '查两份互相矛盾的记录，带着线索返回监控室。', source: ARCHIVE_SOURCE,
  },
  {
    id: 'chemistry', title: '氯化银开始沉淀了吗？', icon: FlaskConical, detail: '化学 · 分支补课',
    description: '一道离子积题，先找到误区，再回到正确的判据。', source: CHEMISTRY_SOURCE,
  },
] as const;

// Persistence belongs to this lab, not to shared document rendering. Only
// canonical route state is stored; notes and controls restart with the runtime.
function LabSession({ plan, document }: { plan: FlowPlan; document: LocalDocument }) {
  const key = 'raricy.flow-kit:' + plan.id + ':' + plan.revision;
  const [initial, setInitial] = useState<FlowState | null>();
  const [invalid, setInvalid] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const inspection = useMemo(() => inspectFlow(plan), [plan]);
  useEffect(() => {
    let restored: FlowState | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw && raw.length <= 16_384) {
        try { restored = restoreFlow(plan, JSON.parse(raw)); } catch { /* Invalid local JSON. */ }
      }
      setInvalid(raw !== null && !restored);
    } catch { setUnavailable(true); }
    setInitial(restored);
  }, [key, plan]);
  const persist = useCallback((state: FlowState) => {
    if (state.moves === 0 || state === initial) return;
    try {
      localStorage.setItem(key, JSON.stringify(saveFlow(plan, state)));
      setInvalid(false);
    } catch { setUnavailable(true); }
  }, [initial, key, plan]);
  const clear = useCallback(() => {
    try {
      localStorage.removeItem(key);
      setInvalid(false);
    } catch { setUnavailable(true); }
  }, [key]);
  if (initial === undefined) return null;
  return (
    <>
      {invalid && <p role="status">旧进度无法读取。作出选择会覆盖它，重来会清除它。</p>}
      {unavailable && <p role="status">浏览器无法保存进度，本次仅在页面内阅读。</p>}
      {inspection.status === 'truncated' && <p role="status">分支检查达到上限，部分路线未覆盖。</p>}
      {'path' in inspection && (
        <p role="alert">
          {inspection.status === 'blocked' ? '没有可用选项' : inspection.status === 'no-ending' ? '无法抵达结局' : '未标明结局'}：{inspection.scene}
          {inspection.path.length > 0 && '，路径：' + inspection.path.map((step) => step.label).join(' → ')}
        </p>
      )}
      <FlowReader document={document} plan={plan} initial={initial ?? undefined} onProgress={persist} onReset={clear} />
    </>
  );
}

export default function FlowKitLab() {
  const [index, setIndex] = useState(0);
  const demo = DEMOS[index] ?? DEMOS[0];
  const result = useMemo(() => compileFlow(demo.source), [demo.source]);

  return (
    <div className={`container ${styles.lab}`}>
      <Link className={styles.back} href="/tool"><ArrowLeft aria-hidden="true" size={16} />工具箱</Link>
      <header className={styles.header}>
        <h1>Flow Kit 试验台</h1>
        <p>两份演示共用同一套场景与选择语法。切换演示后可在本机续读。</p>
      </header>
      <div className={styles.grid}>
        <aside className={styles.sidebar} aria-label="选择演示">
          {DEMOS.map(({ id, icon: Icon, title, detail, description }, i) => (
            <button key={id} className={styles.demo} type="button" aria-pressed={demo.id === id} onClick={() => setIndex(i)}>
              <span className={styles.icon}><Icon aria-hidden="true" size={20} /></span>
              <span className={styles.demoCopy}><strong>{title}</strong><span>{detail}</span><span>{description}</span></span>
            </button>
          ))}
          <p className={styles.sessionNote}>本机仅记住剧情进度，不保存表单输入。选择「重来」可清除当前进度。</p>
        </aside>
        <div className={styles.main}>
          <section className={styles.stage} aria-label={demo.title}>
            {result.ok ? <LabSession key={demo.id} document={result.document} plan={result.plan} /> : (
              <div role="alert">
                <h2>不能启动这份流程</h2>
                <ul>{result.issues.map((item, i) => <li key={i}>第 {item.line} 行：{item.message}</li>)}</ul>
              </div>
            )}
          </section>
          <details className={styles.source}>
            <summary><BookOpen aria-hidden="true" size={16} />查看演示源码<span>含分支与结局</span></summary>
            <pre><code>{demo.source}</code></pre>
          </details>
        </div>
      </div>
    </div>
  );
}
