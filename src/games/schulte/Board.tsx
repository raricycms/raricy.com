'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import {
  TILE_SCALE,
  applyRotation,
  blockAt,
  planRotation,
  tileCenter,
  turnDuration,
  type RotationPlan,
  type SpeedId,
  type Tile,
} from './engine';

interface BoardProps {
  size: number;
  /** 按 id 索引的牌面。 */
  tiles: readonly Tile[];
  /** 应点击顺序；DOM 也按它排，Tab 顺序就是玩法顺序。 */
  sequence: readonly number[];
  /** 本局起始座次；动态模式之后由 Board 自己按段推进，不再经过 React。 */
  layout: readonly (number | null)[];
  /** 是否开启方形轨道旋转。 */
  motion: boolean;
  /** 计时已开始：动态模式从这一拍起连续旋转。 */
  running: boolean;
  speedId: SpeedId;
  found: ReadonlySet<number>;
  wrong: { id: number; nonce: number } | null;
  cleared: boolean;
  paused: boolean;
  duo: boolean;
  reduceMotion: boolean;
  onTilePress: (tileId: number) => void;
  /** 每段的编排换好后通知外面（侧栏图与状态行用），不在旋转的每一帧触发。 */
  onPlanChange: (plan: RotationPlan | null) => void;
}

interface FieldVars extends CSSProperties {
  '--sh-cell'?: string;
  '--sh-scale'?: number;
  '--sh-columns'?: number;
  '--sh-wave'?: number;
}

interface MotionState {
  /** 上一份本局初始座次，用来判断是不是换了新一局。 */
  seed: readonly (number | null)[];
  /** 当前座次：每转完四分之一圈才换成下一份。 */
  layout: readonly (number | null)[];
  plan: RotationPlan | null;
  startedAt: number;
  duration: number;
  /** 切到后台累计的时间，按段清零。 */
  offset: number;
  hiddenAt: number | null;
}

function BoardBase({
  size,
  tiles,
  sequence,
  layout,
  motion,
  running,
  speedId,
  found,
  wrong,
  cleared,
  paused,
  duo,
  reduceMotion,
  onTilePress,
  onPlanChange,
}: BoardProps) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const tileEls = useRef<Array<HTMLButtonElement | null>>([]);
  const [cell, setCell] = useState(0);
  // 牌一直在动，按下与松开之间可能已经滑到别处；按下时把这次指针捕获到当前格子，
  // 松开时若手指/鼠标基本没动就把这次按下算作点了这一格，拖动（滚动页面）则取消。
  // 这里记下最近一次结算的格子，用来吞掉随后跟来的那次 click。
  const pressMark = useRef<{ id: number; at: number }>({ id: -1, at: 0 });
  const pendingPress = useRef<{ id: number; x: number; y: number } | null>(null);

  // 旋转循环要读最新值，但不该因为这些值变化而重启整段动画。
  const planRef = useRef(onPlanChange);
  planRef.current = onPlanChange;
  const speedRef = useRef(speedId);
  speedRef.current = speedId;
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;

  const motionRef = useRef<MotionState>({
    seed: layout,
    layout,
    plan: null,
    startedAt: 0,
    duration: 0,
    offset: 0,
    hiddenAt: null,
  });

  // 方格是正方形的；cell 只依赖宽度，缩放窗口时重新测量。
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const measure = () => {
      const width = field.clientWidth;
      if (width > 0) setCell(width / size);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(field);
    return () => observer.disconnect();
  }, [size]);

  // 动态模式一条循环转到底：每转回整格就在同一拍里结算并接上下一段，
  // 不回到静止、也不重建 React 树 —— 换段时位置和速度都是连续的。
  // 进度与时间成正比，匀速；减少动态效果时整段停在原座次，结束时直接换位。
  useLayoutEffect(() => {
    if (cell <= 0) return;
    const state = motionRef.current;
    if (state.seed !== layout) {
      state.seed = layout;
      state.layout = layout;
      state.plan = null;
      state.startedAt = 0;
      state.duration = 0;
      state.offset = 0;
      state.hiddenAt = null;
    }

    const place = (progress: number) => {
      const blocks = state.plan?.blocks ?? null;
      state.layout.forEach((tileId, seat) => {
        if (tileId === null) return;
        const el = tileEls.current[tileId];
        if (!el) return;
        const block = blocks ? blockAt(blocks, size, seat) : null;
        const point = tileCenter(size, seat, block, progress);
        const x = (point.x - TILE_SCALE / 2) * cell;
        const y = (point.y - TILE_SCALE / 2) * cell;
        el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      });
    };

    const progressNow = () => {
      const elapsed = performance.now() - state.startedAt - state.offset;
      return Math.min(1, Math.max(0, elapsed / Math.max(1, state.duration)));
    };

    if (!motion || !running) {
      state.plan = null;
      state.startedAt = 0;
      place(0);
      planRef.current(null);
      return;
    }

    if (!state.plan) {
      // 第一次点对后立刻起步。
      const now = performance.now();
      const plan = planRotation(size, null);
      state.plan = plan;
      state.startedAt = now;
      state.duration = turnDuration(plan.kind, size, speedRef.current);
      state.offset = 0;
      state.hiddenAt = document.hidden ? now : null;
      place(0);
      planRef.current(plan);
    } else {
      // 窗口尺寸变化会重跑本 effect，接着当前这一段走，别从 0 开始。
      const raw = progressNow();
      place(reduceRef.current ? (raw >= 1 ? 1 : 0) : raw);
    }

    // 切走页面时把这一段的时钟一并停住，回来接着走（别让牌在后台偷偷转完）。
    const onVisibility = () => {
      if (document.hidden) {
        state.hiddenAt = performance.now();
        return;
      }
      if (state.hiddenAt !== null) {
        state.offset += performance.now() - state.hiddenAt;
        state.hiddenAt = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let frame = 0;
    const tick = () => {
      if (document.hidden) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const raw = progressNow();
      if (!reduceRef.current) place(raw);
      if (raw >= 1 && state.plan) {
        // 结算这一圈，并立刻开始下一圈；不经过 React，交界处不会停顿。
        state.layout = applyRotation(state.layout, size, state.plan.blocks);
        const plan = planRotation(size, state.plan);
        state.plan = plan;
        state.startedAt = performance.now();
        state.duration = turnDuration(plan.kind, size, speedRef.current);
        state.offset = 0;
        state.hiddenAt = null;
        place(0);
        planRef.current(plan);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cell, size, layout, motion, running]);

  // 点错的格子抖一下：用类名触发的 CSS 动画，结束后就把类摘掉，下一次还能再播。
  useEffect(() => {
    if (!wrong) return;
    const el = tileEls.current[wrong.id];
    if (!el) return;
    el.classList.remove('is-wrong');
    // 强制回流，让同一格连续点错也能重新播放动画。
    void el.offsetWidth;
    el.classList.add('is-wrong');
    const timer = window.setTimeout(() => el.classList.remove('is-wrong'), 420);
    return () => {
      window.clearTimeout(timer);
      el.classList.remove('is-wrong');
    };
  }, [wrong]);

  const fieldStyle: FieldVars = {
    '--sh-cell': `${cell}px`,
    '--sh-scale': TILE_SCALE,
    '--sh-columns': size,
  };

  // 经典模式后半段的牌还没换上场时不在 DOM 里；在场与否以当前座次为准。
  const onBoard = new Set<number>();
  layout.forEach((tileId) => {
    if (tileId !== null) onBoard.add(tileId);
  });

  return (
    <div className="sh-board">
      <div
        ref={fieldRef}
        className="sh-field"
        style={fieldStyle}
        role="group"
        aria-label={`${size} 乘 ${size} 的舒尔特方格`}
        data-cleared={cleared ? 'true' : undefined}
        data-spinning={motion && running ? 'true' : undefined}
        data-duo={duo ? 'true' : undefined}
      >
        <div className="sh-slots" aria-hidden="true">
          {Array.from({ length: size * size }, (_, seat) => {
            const wave = Math.floor(seat / size) + (seat % size);
            return <span key={seat} className="sh-slot" style={{ '--sh-wave': wave } as FieldVars} />;
          })}
        </div>

        {sequence.map((tileId) => {
          if (!onBoard.has(tileId)) return null;
          const tile = tiles[tileId];
          const isFound = found.has(tileId);
          return (
            <button
              key={tile.id}
              ref={(el) => {
                tileEls.current[tile.id] = el;
              }}
              type="button"
              className="sh-tile"
              // 旋转时牌会互相压住；数字小的压在上面，交界处点到的就是小的那个。
              style={motion ? { zIndex: size * size + 1 - tile.label } : undefined}
              data-tile-id={tile.id}
              data-series={tile.series}
              data-found={isFound ? 'true' : undefined}
              // 经典模式后半段的牌是换场进来的；挂上入场动画，换位时不会硬生生跳出来。
              data-spawn={tile.id >= size * size ? 'true' : undefined}
              disabled={isFound}
              aria-label={`${duo ? (tile.series === 0 ? '蓝色' : '琥珀色') : '数字'} ${tile.label}${isFound ? '，已点过' : ''}`}
              // 点中的是按下时看到的那一格：指针捕获后，牌滑走也不会把 click 丢给公共祖先。
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                pendingPress.current = { id: tile.id, x: event.clientX, y: event.clientY };
                try {
                  event.currentTarget.setPointerCapture(event.pointerId);
                } catch {
                  // 合成事件或老浏览器没有可捕获的指针时，仍按普通点击处理。
                }
              }}
              onPointerUp={(event) => {
                const press = pendingPress.current;
                if (!press || press.id !== tile.id) return;
                pendingPress.current = null;
                if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) return;
                pressMark.current = { id: tile.id, at: performance.now() };
                onTilePress(tile.id);
              }}
              onPointerCancel={() => {
                pendingPress.current = null;
              }}
              // 键盘（Enter / 空格）与读屏软件的 click 没有指针事件；detail === 0 用来区分。
              onClick={(event) => {
                if (event.detail !== 0) return;
                const mark = pressMark.current;
                if (mark.id === tile.id && performance.now() - mark.at < 700) return;
                onTilePress(tile.id);
              }}
            >
              <span className="sh-tile__face">
                <span className="sh-tile__label">{tile.label}</span>
              </span>
            </button>
          );
        })}

        {paused && (
          <div className="sh-pause" role="status">
            <span>已暂停</span>
            <small>回到页面后继续</small>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(BoardBase);
