// ─────────────────────────────────────────────────────────────────────────────
// index.ts — 互动小说组件包（RMD-Market cattca-package 的站点入口）
//
// 清单只含可序列化数据，可进 Worker；React 实现与解释器只由渲染侧导入。
// ─────────────────────────────────────────────────────────────────────────────

export { cattca } from './manifest';
export { CattcaView, cattcaPackage } from './view';
export {
  CATTCA_LIMITS,
  chooseCattca,
  compileCattca,
  evaluateCattcaExpression,
  restartCattca,
  startCattca,
  submitCattcaText,
} from './cattca-engine';
export type {
  CattcaChoice,
  CattcaOutputEntry,
  CattcaPending,
  CattcaProgram,
  CattcaState,
  CattcaValue,
} from './cattca-engine';
