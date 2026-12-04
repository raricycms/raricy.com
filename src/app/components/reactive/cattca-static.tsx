// ─────────────────────────────────────────────────────────────────────────────
// cattca-static.tsx — `<cattca>` 互动小说块的只读形态（SSR / 静态快照 / 导出 / 预览）
//
// 这里**不读取脚本内容**、不跑引擎：只出标题、说明和一个不可交互的卡片。
// 导出件与无 JS 读者看到的是这张卡；真正的阅读器在客户端点「开始阅读」后才加载。
// 不要在卡片里回显脚本源码 —— 正文是作者输入，读者不需要看到一堆 `</let …/>`。
// ─────────────────────────────────────────────────────────────────────────────

import type { LocalNode } from 'reactive-md';

export interface CattcaBlockSource {
  /** `title` 属性；没写就是 null。 */
  title: string | null;
  /** raw body 原文；缺失（旧快照 / 损坏节点）时为空串。 */
  script: string;
}

export function readCattcaBlock(node: LocalNode): CattcaBlockSource {
  const title = typeof node.attrs?.title === 'string' ? node.attrs.title.trim() : '';
  const rawBody = node.children?.find((child) => child.type === 'rawBody');
  return {
    title: title || null,
    script: typeof rawBody?.value === 'string' ? rawBody.value : '',
  };
}

export interface CattcaStaticCardProps {
  title: string | null;
  note: string;
}

/** 静态卡片。类名与交互态共用 `.reactive-cattca`，样式只维护一套。 */
export function CattcaStaticCard({ title, note }: CattcaStaticCardProps) {
  return (
    <div className="reactive-cattca reactive-cattca--static" data-cattca-static>
      <div className="reactive-cattca__head">
        <span className="reactive-cattca__badge">互动小说</span>
        {title ? <span className="reactive-cattca__title">{title}</span> : null}
      </div>
      <p className="reactive-cattca__note">{note}</p>
    </div>
  );
}

/** 导出 / 静态快照的唯一入口（无 hooks，服务端可调用）。 */
export function renderCattcaStatic(node: LocalNode, note = '互动小说：请在站内文章阅读页打开。') {
  const { title } = readCattcaBlock(node);
  return <CattcaStaticCard title={title} note={note} />;
}
