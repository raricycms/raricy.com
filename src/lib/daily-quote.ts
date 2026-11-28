// 客户端与服务端共用的每日一言词表、长度与展示契约；不引入数据库或 Node 模块。
/** 投稿正文字数上限，按 Unicode 字符计（见 `quoteLength`）；出处另有 100 字上限。 */
export const QUOTE_CONTENT_MAX = 180;
export const QUOTE_RESONANCE_FISH = 1;
export const QUOTE_HISTORY_PAGE_SIZE = 20;
export const QUOTE_SAVED_PAGE_SIZE = 20;
export const QUOTE_CATEGORIES = ['治愈', '搞笑', '扎心', '励志', '哲思'] as const;
export const QUOTE_STATUSES = ['pending', 'approved', 'selected', 'rejected', 'retired', 'builtin'] as const;
export const QUOTE_STATUS_LABELS: Record<string, string> = {
  pending: '待审核', approved: '已通过未选登', selected: '已选登', rejected: '审核未通过', retired: '已下架', builtin: '内置经典',
};
/** 管理端审核列表的筛选档：六个真实状态 + 软删除的「已删除」。 */
export const QUOTE_REVIEW_FILTERS = [...QUOTE_STATUSES, 'deleted'] as const;
export const QUOTE_REVIEW_FILTER_LABELS: Record<string, string> = {
  ...QUOTE_STATUS_LABELS, deleted: '已删除',
};

export function quoteDisplayStatus(quote: { status: string; firstSelectedDay: string | null; kind?: string }) {
  return quote.kind === 'builtin' && quote.status === 'approved' ? 'builtin' :
    quote.status === 'approved' && quote.firstSelectedDay ? 'selected' : quote.status;
}

// 2026-11-07 P02：一言资格不再要求「发布过博客」，QUOTE_BLOG_REQUIRED/QUOTE_INTRO_HREF
// 与 QuoteBlogRequired 组件一并退役（零消费者），别再按「先发文章」设计入口。

export function canEditQuoteSubmission(status: string): boolean {
  return status === 'pending' || status === 'rejected';
}

/** 作者编辑用的表单初值，仅由本人的投稿读口提供。 */
export interface QuoteSubmissionDraft {
  id: string;
  content: string;
  category: string;
  signature: string;
  source_type: string;
  source_name: string | null;
  status: string;
  version: number;
}

/**
 * 一条一言对某个查看者的完整展示状态。
 *
 * 【`resonated` 的语义是「一生一次」，不是「今天」】2026-10 起资格由
 * `daily_quote_resonance_once` 决定：换日、取消收藏、经典再次入选都不会重置。
 * 因此这个字段**不需要日期上下文**，历史列表与今日弹窗拿到的是同一个真值。
 */
export interface DailyQuoteView {
  id: string;
  content: string;
  category: string;
  kind: string;
  author: string;
  source_type: string;
  source_name: string | null;
  source_url: string | null;
  submitter_name: string | null;
  resonance_count: number;
  resonated: boolean;
  favorited: boolean;
  resonance_fish: number;
  can_resonate: boolean;
  can_favorite: boolean;
  resonance_unavailable: string | null;
}

/** 今日入口的四态（P03 发行与阅读分离）：页面 / 弹窗 / API 共用。 */
export type TodayQuoteState = 'published' | 'pending' | 'failed' | 'unavailable';

/**
 * 往期一言的一条 = 某个 UTC+8 日历日实际选用过的一期。
 *
 * `quote` 为 null 表示**这一期确实存在，但内容已不可展示**（下架 / 作者归档）——
 * 日期必须保留，不能把整条从列表里抹掉：那是「那天有过一言」的唯一痕迹。
 */
export interface DailyQuoteHistoryEntry {
  day: string;
  quote: DailyQuoteView | null;
}

/** 私密收藏时间与首次选登日期分开；绝不返回经典最近入选日来暴露今日期次。 */
export interface SavedQuoteEntry {
  id: string;
  saved_at: string;
  first_selected_day: string | null;
  quote: DailyQuoteView | null;
}

/**
 * 共鸣接口的权威响应。
 *
 * 【客户端不许自己 +1】两个标签页都点过共鸣、或服务端因累计资格返回「已共鸣」时，
 * 本地推算的 `resonance_count + 1` 是错的。人数与按钮状态一律以这个响应为准。
 */
export interface DailyQuoteResonanceResult {
  /** 本次请求是否命中「早已共鸣过」（幂等重放）。 */
  already_resonated: boolean;
  charged_fish: number;
  resonated: boolean;
  can_resonate: boolean;
  resonance_count: number;
  resonance_unavailable: string | null;
  /** 本次操作后的余额；命中幂等重放时是当前余额。 */
  balance?: number;
}

export function quoteLength(content: string): number {
  return Array.from(content).length;
}

/** 分页收敛：非正整数退回第一页，超过末页归一到有效末页；空集为 `page=1, pages=0`。 */
export function normalizeQuotePage(requested: number, total: number, pageSize: number) {
  const pages = total > 0 ? Math.ceil(total / pageSize) : 0;
  const wanted = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
  return { page: pages > 0 ? Math.min(wanted, pages) : 1, pages };
}

/**
 * 从社区候选里抽一条：**先按作者权重抽作者，再在该作者名下均匀抽一条**。
 *
 * 作者权重 = `log(n + 2)`，n 是该投稿人当前在候选池里的稿件数。稿件多的人更容易
 * 中选，但增长是对数的：n 从 1 涨到 10，权重只从 log3 涨到 log12，不会一人垄断。
 * 对数底数不影响结果（各权重同乘一个常数，归一化后概率不变）。
 *
 * `random()` 必须返回 `[0,1)` 的均匀值，且一次抽取调用两次（作者、条目）；
 * 它是显式参数而不是内部 `Math.random`，固定随机序列就能在测试里复现同一次抽取。
 */
export function pickWeightedQuote<T extends { submitterId: string | null }>(
  candidates: readonly T[],
  random: () => number,
): T | null {
  if (candidates.length === 0) return null;

  // 按投稿人分组；组序 = 首次出现顺序，保证同一份候选与随机序列得到同一结果。
  const groups = new Map<string, T[]>();
  for (const candidate of candidates) {
    const key = candidate.submitterId ?? '';
    const group = groups.get(key);
    if (group) group.push(candidate); else groups.set(key, [candidate]);
  }
  const weighted = [...groups.values()].map((quotes) => ({ quotes, weight: Math.log(quotes.length + 2) }));
  const total = weighted.reduce((sum, group) => sum + group.weight, 0);

  let point = random() * total;
  let chosen = weighted[weighted.length - 1];
  for (const group of weighted) {
    chosen = group;
    point -= group.weight;
    if (point < 0) break;
  }

  const index = Math.min(Math.floor(random() * chosen.quotes.length), chosen.quotes.length - 1);
  return chosen.quotes[index];
}
