// 舒尔特方格的纯逻辑：牌面与点击序列、座次洗牌、方形轨道旋转、用时格式化。
//
// 【动态模式的几何】一个 k×k 子方阵绕自身中心转 90° 时，每个格子的中心都落在
// 以中心为圆心的「方形环」上；转四分之一圈时它恰好沿环走 2r（r = 切比雪夫半径），
// 而环的周长是 8r —— 所以「沿方形轨道匀速走」与「转到对齐位置」是同一件事：
// t=1 时每个格子都精确落在格心上。整块方阵就是 k=N、圆心在方阵中心的情形，
// 拆成子方阵只是给每一块各自的圆心。停稳之后才换编排，中途不变。
//
// 本文件不碰 DOM，也不读随机种子之外的全局状态；随机数由调用方传入，方便复现。
export type ModeId = 'classic' | 'dynamic' | 'reverse' | 'duo';
export type SpeedId = 'slow' | 'normal' | 'fast';
/** 双色模式的两组数字：0 = 蓝，1 = 琥珀。其它模式全部是 0。 */
export type Series = 0 | 1;

export interface ModeSpec {
  id: ModeId;
  /** 工具栏标签。 */
  title: string;
  /** 一句话摘要，给结果弹窗与侧栏用。 */
  summary: string;
  /** 规则说明（侧栏与帮助弹窗共用）。 */
  rules: string;
  /** 点击顺序。duo 是两组交替。 */
  order: 'asc' | 'desc' | 'duo';
  /** 是否开启方形轨道旋转。 */
  motion: boolean;
}

const SPECS: Record<ModeId, ModeSpec> = {
  classic: {
    id: 'classic',
    title: '经典',
    summary: '从 1 点到最后一个数字',
    rules: '按 1 到 N² 的顺序依次点击。第一次点对时开始计时，点错记一次失误。',
    order: 'asc',
    motion: false,
  },
  dynamic: {
    id: 'dynamic',
    title: '动态',
    summary: '方阵沿方形轨道转动',
    rules:
      '数字仍按 1 到 N² 的顺序点击。方阵会随机拆成整块或几个子方阵，各自绕中心沿方形轨道缓慢转动；每次停回整格，可能换一种转法。',
    order: 'asc',
    motion: true,
  },
  reverse: {
    id: 'reverse',
    title: '倒序',
    summary: '从最大的数字倒数到 1',
    rules: '从 N² 开始，按倒序点到 1。顺序与经典相反，计时与失误规则相同。',
    order: 'desc',
    motion: false,
  },
  duo: {
    id: 'duo',
    title: '双色',
    summary: '蓝、琥珀两组交替点击',
    rules:
      '蓝 1、琥珀 1、蓝 2、琥珀 2……两组数字交替点击。琥珀组的数字右上角带一个小圆点，方便在色差之外分辨。',
    order: 'duo',
    motion: false,
  },
};

export const MODES: readonly ModeSpec[] = [SPECS.classic, SPECS.dynamic, SPECS.reverse, SPECS.duo];
export const MODE_IDS: readonly ModeId[] = MODES.map((mode) => mode.id);

export function modeSpec(id: ModeId): ModeSpec {
  return SPECS[id];
}

export interface SpeedSpec {
  id: SpeedId;
  title: string;
  /** 每四分之一圈的时长倍率。 */
  turn: number;
  /** 停稳时长的倍率。 */
  rest: number;
}

const SPEED_SPECS: Record<SpeedId, SpeedSpec> = {
  slow: { id: 'slow', title: '慢速', turn: 1.35, rest: 1.15 },
  normal: { id: 'normal', title: '标准', turn: 1, rest: 1 },
  fast: { id: 'fast', title: '快速', turn: 0.72, rest: 0.85 },
};

export const SPEEDS: readonly SpeedSpec[] = [SPEED_SPECS.slow, SPEED_SPECS.normal, SPEED_SPECS.fast];
export const SPEED_IDS: readonly SpeedId[] = SPEEDS.map((speed) => speed.id);

export function speedSpec(id: SpeedId): SpeedSpec {
  return SPEED_SPECS[id];
}

export const SIZE_OPTIONS = [5, 6, 7, 8] as const;

/**
 * 牌面边长占一格的比例。旋转时相邻格心最近会靠到 0.707 格（方形轨道跨角时）；
 * 0.8 配合 26% 圆角，两块牌圆角之间还留约 0.04 格空隙，不会在四分之一圈的
 * 中段压在一起。再大就会贴着角擦过去（见 Board 的逐帧定位）。
 */
export const TILE_SCALE = 0.8;

export interface Tile {
  /** 全局唯一，等于牌堆下标。 */
  id: number;
  /** 格面显示的数字。 */
  label: number;
  series: Series;
}

export interface Deck {
  /** 按 id 索引；DOM 顺序另由 sequence 决定（Tab 顺序 = 应点击顺序）。 */
  tiles: readonly Tile[];
  /** 应点击的 tile id 序列。 */
  sequence: readonly number[];
  /** seat（行优先的下标）→ tile id。 */
  layout: readonly number[];
  total: number;
}

export interface RotationBlock {
  row: number;
  col: number;
  size: number;
  /** 1 = 顺时针（屏幕坐标），-1 = 逆时针。 */
  dir: 1 | -1;
}

export interface RotationPlan {
  kind: 'whole' | 'split';
  blocks: readonly RotationBlock[];
}

export interface Point {
  x: number;
  y: number;
}

/** Fisher–Yates，不改原数组。 */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const next = items.slice();
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function makeDeck(
  tiles: readonly Tile[],
  sequence: readonly number[],
  total: number,
  random: () => number,
): Deck {
  const layout = new Array<number>(total);
  shuffle(sequence, random).forEach((tileId, seat) => {
    layout[seat] = tileId;
  });
  return { tiles, sequence, layout, total };
}

export function createGame(size: number, modeId: ModeId, random: () => number = Math.random): Deck {
  const spec = SPECS[modeId];
  const total = size * size;

  if (spec.order === 'duo') {
    const first = Math.ceil(total / 2);
    const second = Math.floor(total / 2);
    const tiles: Tile[] = [];
    const blue: Tile[] = [];
    const amber: Tile[] = [];
    for (let label = 1; label <= first; label += 1) {
      const tile: Tile = { id: tiles.length, label, series: 0 };
      tiles.push(tile);
      blue.push(tile);
    }
    for (let label = 1; label <= second; label += 1) {
      const tile: Tile = { id: tiles.length, label, series: 1 };
      tiles.push(tile);
      amber.push(tile);
    }
    const sequence: number[] = [];
    for (let index = 0; index < first; index += 1) {
      sequence.push(blue[index].id);
      if (index < second) sequence.push(amber[index].id);
    }
    return makeDeck(tiles, sequence, total, random);
  }

  const tiles: Tile[] = Array.from({ length: total }, (_, index) => ({
    id: index,
    label: index + 1,
    series: 0 as const,
  }));
  const sequence = (spec.order === 'desc' ? tiles.map((tile) => tile.id).reverse() : tiles.map((tile) => tile.id));
  return makeDeck(tiles, sequence, total, random);
}

function overlaps(a: RotationBlock, b: RotationBlock): boolean {
  return (
    a.col < b.col + b.size &&
    a.col + a.size > b.col &&
    a.row < b.row + b.size &&
    a.row + a.size > b.row
  );
}

function wholePlan(size: number, random: () => number): RotationPlan {
  return {
    kind: 'whole',
    blocks: [{ row: 0, col: 0, size, dir: random() < 0.5 ? 1 : -1 }],
  };
}

function placeBlocks(
  size: number,
  count: number,
  random: () => number,
): RotationBlock[] {
  const blocks: RotationBlock[] = [];
  const maxSide = Math.min(4, size);
  const sides = [2, 3, 4].filter((side) => side <= maxSide);

  for (let index = 0; index < count; index += 1) {
    let placed: RotationBlock | null = null;
    // 每块先随机挑一个边长，再从其余边长里兜底 —— 固定从大到小的话，
    // 第一块 4×4 就会把 5×5 的剩余空间切成放不下第二块的窄条。
    for (const side of shuffle(sides, random)) {
      for (let attempt = 0; attempt < 18 && !placed; attempt += 1) {
        const row = Math.floor(random() * (size - side + 1));
        const col = Math.floor(random() * (size - side + 1));
        const candidate: RotationBlock = { row, col, size: side, dir: random() < 0.5 ? 1 : -1 };
        if (blocks.every((block) => !overlaps(block, candidate))) placed = candidate;
      }
      if (placed) break;
    }
    if (!placed) break;
    blocks.push(placed);
  }
  return blocks;
}

/**
 * 决定下一段旋转的编排。三成概率沿用上一段（同一个编排再转四分之一圈），
 * 否则重抽：整块、单块、两块、三块。子方阵两两不重叠，坐标与内容始终一一对应。
 */
export function planRotation(
  size: number,
  last: RotationPlan | null,
  random: () => number = Math.random,
): RotationPlan {
  if (last && random() < 0.3) {
    return {
      kind: last.kind,
      blocks: last.blocks.map((block) => ({ ...block, dir: random() < 0.5 ? 1 : -1 })),
    };
  }

  const roll = random();
  if (roll < 0.26) return wholePlan(size, random);

  const count = roll < 0.52 ? 1 : roll < 0.8 ? 2 : 3;
  const blocks = placeBlocks(size, count, random);
  if (blocks.length === 0) return wholePlan(size, random);
  if (blocks.length === 1 && blocks[0].size === size) return wholePlan(size, random);
  return { kind: 'split', blocks };
}

/** 顺时针：(i, j) → (j, s-1-i)。与 tileCenter 的方形轨道走法一致。 */
export function applyRotation(layout: readonly number[], size: number, blocks: readonly RotationBlock[]): number[] {
  const next = layout.slice();
  for (const block of blocks) {
    for (let row = 0; row < block.size; row += 1) {
      for (let col = 0; col < block.size; col += 1) {
        const from = (block.row + row) * size + (block.col + col);
        const [targetRow, targetCol] =
          block.dir === 1 ? [col, block.size - 1 - row] : [block.size - 1 - col, row];
        next[(block.row + targetRow) * size + (block.col + targetCol)] = layout[from];
      }
    }
  }
  return next;
}

/** 座位落在哪一块里；不在任何块里返回 null。 */
export function blockAt(
  blocks: readonly RotationBlock[],
  size: number,
  seat: number,
): RotationBlock | null {
  const row = Math.floor(seat / size);
  const col = seat % size;
  for (const block of blocks) {
    if (
      row >= block.row &&
      row < block.row + block.size &&
      col >= block.col &&
      col < block.col + block.size
    ) {
      return block;
    }
  }
  return null;
}

function perimeterPoint(u: number, r: number): Point {
  const perimeter = 8 * r;
  const p = ((u % perimeter) + perimeter) % perimeter;
  if (p <= 2 * r) return { x: -r + p, y: -r };
  if (p <= 4 * r) return { x: r, y: -r + (p - 2 * r) };
  if (p <= 6 * r) return { x: r - (p - 4 * r), y: r };
  return { x: -r, y: r - (p - 6 * r) };
}

/** 从方环左上角起、顺时针走的周长参数。 */
function perimeterParam(point: Point, r: number): number {
  const eps = 1e-6;
  if (point.y <= -r + eps) return point.x + r;
  if (point.x >= r - eps) return 2 * r + (point.y + r);
  if (point.y >= r - eps) return 4 * r + (r - point.x);
  return 6 * r + (r - point.y);
}

/**
 * 某个座位在旋转进度 progress（0..1）时的格子中心，单位是格（左上角为 0）。
 * 不在旋转块里的座位原样返回；progress 为 0 / 1 时都精确落在格心。
 */
export function tileCenter(
  size: number,
  seat: number,
  block: RotationBlock | null,
  progress: number,
): Point {
  const row = Math.floor(seat / size);
  const col = seat % size;
  const baseX = col + 0.5;
  const baseY = row + 0.5;
  if (!block || progress === 0) return { x: baseX, y: baseY };
  // 调用方通常已经用 blockAt 筛过；这里再守一道，免得把块外座位算进某个块的轨道。
  if (
    row < block.row ||
    row >= block.row + block.size ||
    col < block.col ||
    col >= block.col + block.size
  ) {
    return { x: baseX, y: baseY };
  }

  const center = (block.size - 1) / 2;
  const localX = col - block.col - center;
  const localY = row - block.row - center;
  const radius = Math.max(Math.abs(localX), Math.abs(localY));
  if (radius === 0) return { x: baseX, y: baseY };

  const u = perimeterParam({ x: localX, y: localY }, radius) + block.dir * 2 * radius * progress;
  const point = perimeterPoint(u, radius);
  return {
    x: block.col + center + point.x + 0.5,
    y: block.row + center + point.y + 0.5,
  };
}

/** 四分之一圈的基础时长；整块转得慢一些，拆成小块时更快。 */
export function turnDuration(kind: RotationPlan['kind'], size: number, speedId: SpeedId): number {
  const speed = speedSpec(speedId);
  const base = kind === 'whole' ? 2600 + size * 140 : 1750 + size * 95;
  return Math.round(base * speed.turn);
}

/** 停稳时长：第一段给足找数字的时间，之后随格子变多略长；每次再抖一点。 */
export function restDuration(
  size: number,
  speedId: SpeedId,
  first: boolean,
  random: () => number = Math.random,
): number {
  const speed = speedSpec(speedId);
  const base = first ? 1500 : 850 + (size - 5) * 50;
  return Math.round(base * speed.rest * (0.85 + random() * 0.3));
}

/** 00:32.4 —— 计时器、成绩、弹窗共用同一种写法。 */
export function formatClock(ms: number): string {
  const ticks = Math.max(0, Math.round(ms / 100));
  const tenth = ticks % 10;
  const seconds = Math.floor(ticks / 10) % 60;
  const minutes = Math.floor(ticks / 600);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenth}`;
}

export function isModeId(value: unknown): value is ModeId {
  return typeof value === 'string' && (MODE_IDS as readonly string[]).includes(value);
}

export function isSpeedId(value: unknown): value is SpeedId {
  return typeof value === 'string' && (SPEED_IDS as readonly string[]).includes(value);
}

export function isGridSize(value: unknown): value is number {
  return typeof value === 'number' && (SIZE_OPTIONS as readonly number[]).includes(value);
}
