'use client';

import 'reactive-md/styles.css';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, FlaskConical, FolderArchive } from 'lucide-react';
import { compileFlow } from '@/lib/rmd-flow/kit';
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

export default function FlowKitLab() {
  const [index, setIndex] = useState(0);
  const demo = DEMOS[index] ?? DEMOS[0];
  const result = useMemo(() => compileFlow(demo.source), [demo.source]);

  return (
    <div className={`container ${styles.lab}`}>
      <Link className={styles.back} href="/tool"><ArrowLeft aria-hidden="true" size={16} />工具箱</Link>
      <header className={styles.header}>
        <h1>Flow Kit 试验台</h1>
        <p>两份演示共用同一套场景与选择语法。切换演示会重新开始。</p>
      </header>
      <div className={styles.grid}>
        <aside className={styles.sidebar} aria-label="选择演示">
          {DEMOS.map(({ id, icon: Icon, title, detail, description }, i) => (
            <button key={id} className={styles.demo} type="button" aria-pressed={demo.id === id} onClick={() => setIndex(i)}>
              <span className={styles.icon}><Icon aria-hidden="true" size={20} /></span>
              <span className={styles.demoCopy}><strong>{title}</strong><span>{detail}</span><span>{description}</span></span>
            </button>
          ))}
          <p className={styles.sessionNote}>进度仅在本次页面内保留。</p>
        </aside>
        <div className={styles.main}>
          <section className={styles.stage} aria-label={demo.title}>
            {result.ok ? <FlowReader key={demo.id} document={result.document} plan={result.plan} /> : (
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
