// 舒尔特方格的纯逻辑：牌面与点击序列、座次洗牌、方形轨道旋转、用时格式化。
//
// 【动态模式的几何】一个 k×k 子方阵绕自身中心转 90° 时，每个格子的中心都落在
// 以中心为圆心的「方形环」上；转四分之一圈时它恰好沿环走 2r（r = 切比雪夫半径），
// 而环的周长是 8r —— 所以「沿方形轨道匀速走」与「转到对齐位置」是同一件事：
// t=1 时每个格子都精确落在格心上。整块方阵就是 k=N、圆心在方阵中心的情形，
// 拆成子方阵只是给每一块各自的圆心。整段匀速，转回整格就立刻接下一段，中途不停顿。
//
// 本文件不碰 DOM，也不读随机种子之外的全局状态；随机数由调用方传入，方便复现。
export type ModeId = 'classic' | 'dynamic' | 'duo';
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
  /** 点击顺序。duo 是两组一升一降交替。 */
  order: 'asc' | 'duo';
  /** 是否开启方形轨道旋转。 */
  motion: boolean;
}

const SPECS: Record<ModeId, ModeSpec> = {
  classic: {
    id: 'classic',
    title: '经典',
    summary: '1 到 2N²，点过的格子换新数字',
    rules:
      '按 1 到 N² 的顺序点击；每点一个，原位换上一个 N²+1 到 2N² 的随机数字，再按顺序把这后半段点完。第一次点对时开始计时，点错记一次失误。',
    order: 'asc',
    motion: false,
  },
  dynamic: {
    id: 'dynamic',
    title: '动态',
    summary: '方阵沿方形轨道转动',
    rules:
      '数字仍按 1 到 N² 的顺序点击。方阵会随机拆成整块或几个子方阵，各自绕中心沿方形轨道匀速转动；每段只转四分之一圈，转回整格就立刻接下一段并换一种转法，中途不停。旋转中牌面会互相压住，数字小的压在上面，交界处点到的是较小的那个。',
    order: 'asc',
    motion: true,
  },
  duo: {
    id: 'duo',
    title: '双色',
    summary: '蓝色升序、琥珀降序交替',
    rules:
      '蓝色数字从 1 开始升序，琥珀色数字从该组最大数开始降序，两组交替点击（5×5 时是蓝 1、琥珀 12、蓝 2、琥珀 11……）。琥珀组的数字右上角带一个小圆点，方便在色差之外分辨。',
    order: 'duo',
    motion: false,
  },
};

export const MODES: readonly ModeSpec[] = [SPECS.classic, SPECS.dynamic, SPECS.duo];
export const MODE_IDS: readonly ModeId[] = MODES.map((mode) => mode.id);

export function modeSpec(id: ModeId): ModeSpec {
  return SPECS[id];
}

export interface SpeedSpec {
  id: SpeedId;
  title: string;
  /** 每四分之一圈的时长倍率。 */
  turn: number;
}

const SPEED_SPECS: Record<SpeedId, SpeedSpec> = {
  slow: { id: 'slow', title: '慢速', turn: 1.35 },
  normal: { id: 'normal', title: '标准', turn: 1 },
  fast: { id: 'fast', title: '快速', turn: 0.72 },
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
  /** seat（行优先的下标）→ tile id；经典模式里还没换上的后半段座位为 null。 */
  layout: readonly (number | null)[];
  /** 经典模式后半段牌的上场顺序；其它模式为空。 */
  reserve: readonly number[];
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

function dealLayout(
  sequence: readonly number[],
  total: number,
  random: () => number,
): (number | null)[] {
  const layout = new Array<number | null>(total);
  shuffle(sequence, random).forEach((tileId, seat) => {
    layout[seat] = tileId;
  });
  return layout;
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
    // 蓝色升序、琥珀降序交替：蓝 1、琥珀 N、蓝 2、琥珀 N-1……
    const sequence: number[] = [];
    for (let index = 0; index < first; index += 1) {
      sequence.push(blue[index].id);
      if (index < second) sequence.push(amber[second - 1 - index].id);
    }
    return { tiles, sequence, layout: dealLayout(sequence, total, random), reserve: [], total };
  }

  if (spec.id === 'classic') {
    // 两轮：先摆 1..N²；每点掉一个，就从洗好的后半段里补一张到那个座位。
    const doubled = total * 2;
    const tiles: Tile[] = Array.from({ length: doubled }, (_, index) => ({
      id: index,
      label: index + 1,
      series: 0 as const,
    }));
    const sequence = tiles.map((tile) => tile.id);
    const firstHalf = sequence.slice(0, total);
    const reserve = shuffle(sequence.slice(total), random);
    return {
      tiles,
      sequence,
      layout: shuffle(firstHalf, random),
      reserve,
      total: doubled,
    };
  }

  const tiles: Tile[] = Array.from({ length: total }, (_, index) => ({
    id: index,
    label: index + 1,
    series: 0 as const,
  }));
  const sequence = tiles.map((tile) => tile.id);
  return {
    tiles,
    sequence,
    layout: dealLayout(sequence, total, random),
    reserve: [],
    total,
  };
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

/** 一段编排至少要覆盖这么多牌面，免得只转一小块、大半张方格不动。 */
const SPLIT_COVERAGE = 0.38;

function coverageOf(blocks: readonly RotationBlock[]): number {
  return blocks.reduce((sum, block) => sum + block.size * block.size, 0);
}

/**
 * 往空位里放一块子方阵。第一块只挑 3×3 / 4×4，不出现「7×7 只转一个 2×2」；
 * 后续补块才可以退到 2×2，用来填大块留下的边角。
 */
function addBlock(
  size: number,
  blocks: RotationBlock[],
  random: () => number,
  first: boolean,
): boolean {
  const pool = (first ? [3, 4] : [2, 3, 4]).filter((side) => side <= size);
  if (pool.length === 0) return false;
  // 随机起点再绕回来：先试抽到的边长，放不下再试其余边长。
  const start = Math.floor(random() * pool.length);
  const order = [...pool.slice(start), ...pool.slice(0, start)];

  for (const side of order) {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const row = Math.floor(random() * (size - side + 1));
      const col = Math.floor(random() * (size - side + 1));
      const candidate: RotationBlock = { row, col, size: side, dir: random() < 0.5 ? 1 : -1 };
      if (blocks.every((block) => !overlaps(block, candidate))) {
        blocks.push(candidate);
        return true;
      }
    }
  }
  return false;
}

function buildSplit(size: number, random: () => number): RotationBlock[] {
  const target = Math.ceil(size * size * SPLIT_COVERAGE);
  let best: RotationBlock[] = [];
  let bestCoverage = -1;

  // 只放一次的话，3×3 落在正中间这种位置会让剩下的边条塞不进第二块；
  // 覆盖不够就重摆，留覆盖最大的那份。
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const blocks: RotationBlock[] = [];
    const wanted = random() < 0.45 ? 2 : 3;

    for (let index = 0; index < wanted; index += 1) {
      if (!addBlock(size, blocks, random, index === 0)) break;
    }
    // 覆盖不够就继续补，最多四块。
    while (coverageOf(blocks) < target && blocks.length < 4) {
      if (!addBlock(size, blocks, random, false)) break;
    }

    const coverage = coverageOf(blocks);
    if (coverage > bestCoverage) {
      best = blocks;
      bestCoverage = coverage;
    }
    if (coverage >= target) break;
  }
  return best;
}

/** 同一块地连着转两段，看上去就是接着转半圈或原路转回；换段时避开上一段的地块。 */
function sharesBlock(blocks: readonly RotationBlock[], last: readonly RotationBlock[]): boolean {
  return blocks.some((block) =>
    last.some((prev) => prev.row === block.row && prev.col === block.col && prev.size === block.size),
  );
}

/**
 * 决定下一段旋转的编排。每段只转一个四分之一圈：整块之后不再接整块，
 * 子方阵也避开上一段已经转过的那块地，避免看起来转半圈或一正一反。
 * 拆开时用两三块较大的子方阵，尽量让更多格子参与，少出现孤零零的小块。
 */
export function planRotation(
  size: number,
  last: RotationPlan | null,
  random: () => number = Math.random,
): RotationPlan {
  const canWhole = !last || last.kind !== 'whole';
  if (canWhole && random() < 0.24) return wholePlan(size, random);

  let fallback: RotationPlan | null = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const blocks = buildSplit(size, random);
    if (blocks.length === 0) continue;
    const plan: RotationPlan = { kind: 'split', blocks };
    fallback = plan;
    if (last && sharesBlock(blocks, last.blocks)) continue;
    return plan;
  }
  if (fallback) return fallback;
  return last && last.kind === 'whole'
    ? { kind: 'split', blocks: [{ row: 0, col: 0, size: 3, dir: 1 }] }
    : wholePlan(size, random);
}

/** 顺时针：(i, j) → (j, s-1-i)。与 tileCenter 的方形轨道走法一致。 */
export function applyRotation(
  layout: readonly (number | null)[],
  size: number,
  blocks: readonly RotationBlock[],
): (number | null)[] {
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
