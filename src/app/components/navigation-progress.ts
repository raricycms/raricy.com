'use client';

/**
 * 全站导航加载作用域（严格按变化范围隔离，绝不越界）：
 * - `global`：跨顶层页面跳转，触发全屏毛玻璃舞台（顶栏以下）与全局 PageStage 过渡；
 * - `subshell`：共享固定外壳下的子路由切换（如 /admin/* ↔ /audit、/quotes/* 子标签），
 *   仅在目标子壳的内容区局部呈现加载态，保留外壳（侧栏/标题/标签栏）清晰可交互；
 * - `inline`：同路径查询参数变化（搜索/筛选/排序/翻页），仅触发列表本体 InlinePendingRegion，
 *   绝不触发全屏毛玻璃。
 */
export type NavigationScope = 'global' | 'subshell' | 'inline';

export type SubShellId = 'admin' | 'quotes';

export type NavigationTrigger = 'default' | 'pager';

export type NavigationDirection = 'next' | 'prev' | null;

export interface NavigationEvent {
  active: boolean;
  scope: NavigationScope;
  /** 仅当 `scope === 'subshell'` 时指定命中的子壳标识，避免无关子壳响应。 */
  subShell: SubShellId | null;
  /** 触发来源：分页翻页走定向翻页协调（含滚动归位与方向入场），避免与加载动画叠打。 */
  trigger: NavigationTrigger;
  /** 分页方向：向后翻页 `'next'`，向前翻页 `'prev'`，其余 `null`。 */
  direction: NavigationDirection;
  /** 分页目标页码（用于选页栏 0ms 乐观高亮与打断重选）。 */
  targetPage: number | null;
  /** 递增序号，防止旧导航收尾时误清新一轮跳转状态。 */
  token: number;
}

export interface LoaderExitGhost {
  id: number;
  left: number;
  top: number;
  size: number;
  fromOpacity: number;
  aboveModal: boolean;
}

type Listener = (event: NavigationEvent) => void;
type GhostListener = (ghost: LoaderExitGhost) => void;

const listeners = new Set<Listener>();
const ghostListeners = new Set<GhostListener>();
let current: NavigationEvent = {
  active: false,
  scope: 'global',
  subShell: null,
  trigger: 'default',
  direction: null,
  targetPage: null,
  token: 0,
};
let ghostSeq = 0;
let lastOverlayVisibleAt = 0;

/** 识别路径所属的共享子壳；不属于任何共享子壳则返回 null。 */
export function resolveSubShell(pathname: string): SubShellId | null {
  if (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/audit' ||
    pathname.startsWith('/audit/')
  ) {
    return 'admin';
  }
  if (pathname === '/quotes' || pathname.startsWith('/quotes/')) {
    return 'quotes';
  }
  return null;
}

/** 根据当前地址与目标地址严格判定加载作用域，防止局部切换越界触发全屏加载。 */
export function classifyNavigation(
  curUrl: URL,
  nextUrl: URL,
  explicitMode?: string
): { scope: NavigationScope; subShell: SubShellId | null } | null {
  if (explicitMode === 'none') return null;
  if (explicitMode === 'inline') return { scope: 'inline', subShell: null };
  if (explicitMode === 'global') return { scope: 'global', subShell: null };

  // 1. 同路径仅改查询参数（翻页/筛选/排序/搜索/频道）→ 严格归属 inline，绝不升级到全屏！
  if (nextUrl.pathname === curUrl.pathname) {
    if (nextUrl.search === curUrl.search) return null;
    // 讨论区工作台自带频道切换与局部消息加载，不触发顶部/列表导航遮罩。
    if (curUrl.pathname === '/chat') return null;
    return { scope: 'inline', subShell: null };
  }

  // 2. 同共享子壳内跨子路由切换 → 严格归属该子壳内容区，不动外壳与全屏！
  const curShell = resolveSubShell(curUrl.pathname);
  const nextShell = resolveSubShell(nextUrl.pathname);
  if (curShell && curShell === nextShell) {
    return { scope: 'subshell', subShell: curShell };
  }

  // 3. 跨顶层板块跳转 → 全局全屏毛玻璃舞台。
  return { scope: 'global', subShell: null };
}

/** 标记当前可见加载层，供同心交棒的 Suspense 跳过重复淡入。 */
export function markOverlayVisible() {
  if (typeof performance !== 'undefined') {
    lastOverlayVisibleAt = performance.now();
  }
}

export function wasOverlayVisibleRecently(windowMs = 240): boolean {
  if (typeof performance === 'undefined' || lastOverlayVisibleAt === 0) return false;
  return performance.now() - lastOverlayVisibleAt <= windowMs;
}

function emit() {
  listeners.forEach((fn) => fn(current));
}

/**
 * 主动标记一次站内导航开始：
 * - `'global'`（兼容别名 `'route'`）：跨顶层页面跳转；
 * - `'subshell'`：同共享子壳内子路由切换；
 * - `'inline'`：同页列表筛选/搜索/翻页。
 */
export function beginNavigation(
  scope: NavigationScope | 'route' = 'global',
  subShell: SubShellId | null = null,
  options?: {
    trigger?: NavigationTrigger;
    direction?: NavigationDirection;
    targetPage?: number | null;
  }
): number {
  const normalized: NavigationScope = scope === 'route' ? 'global' : scope;
  const nextToken = current.token + 1;
  current = {
    active: true,
    scope: normalized,
    subShell: normalized === 'subshell' ? subShell : null,
    trigger: options?.trigger ?? 'default',
    direction: options?.direction ?? null,
    targetPage: options?.targetPage ?? null,
    token: nextToken,
  };
  emit();
  return nextToken;
}

export function endNavigation(token?: number) {
  if (!current.active) return;
  if (token !== undefined && token !== current.token) return;
  current = { ...current, active: false };
  emit();
}

export function getNavigationState(): NavigationEvent {
  return current;
}

export function subscribeNavigation(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 当 `<Suspense>` 或弹窗内的 `RaricyLoader` 被 React 直接卸载时，
 * 把它最后一帧的视口坐标与当前透明度交给全局 `RouteProgress` 完成 280ms 原位淡出。
 */
export function emitLoaderExit(payload: Omit<LoaderExitGhost, 'id'>) {
  const ghost: LoaderExitGhost = { ...payload, id: ++ghostSeq };
  ghostListeners.forEach((fn) => fn(ghost));
}

export function subscribeLoaderExit(listener: GhostListener): () => void {
  ghostListeners.add(listener);
  return () => {
    ghostListeners.delete(listener);
  };
}
