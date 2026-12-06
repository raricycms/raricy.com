'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { TILE_SCALE, blockAt, tileCenter, type RotationPlan, type Tile } from './engine';

export interface ActiveRotation {
  plan: RotationPlan;
  /** 本段开始时的座次；旋转途中一直以它为基准，结束后才换成新座次。 */
  layout: readonly number[];
  startedAt: number;
  duration: number;
  turn: number;
}

interface BoardProps {
  size: number;
  /** 按 id 索引的牌面。 */
  tiles: readonly Tile[];
  /** 应点击顺序；DOM 也按它排，Tab 顺序就是玩法顺序。 */
  sequence: readonly number[];
  layout: readonly number[];
  rotation: ActiveRotation | null;
  found: ReadonlySet<number>;
  wrong: { id: number; nonce: number } | null;
  cleared: boolean;
  paused: boolean;
  duo: boolean;
  reduceMotion: boolean;
  onTilePress: (tileId: number, fromKeyboard: boolean) => void;
  onTurnEnd: () => void;
}

interface FieldVars extends CSSProperties {
  '--sh-cell'?: string;
  '--sh-scale'?: number;
  '--sh-columns'?: number;
  '--sh-wave'?: number;
}

/** 旋转进度用 easeInOutSine：起停都慢，读数字的时间多一点点，也不像突然被推一把。 */
function ease(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function BoardBase({
  size,
  tiles,
  sequence,
  layout,
  rotation,
  found,
  wrong,
  cleared,
  paused,
  duo,
  reduceMotion,
  onTilePress,
  onTurnEnd,
}: BoardProps) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const tileEls = useRef<Array<HTMLButtonElement | null>>([]);
  const endRef = useRef(onTurnEnd);
  endRef.current = onTurnEnd;
  // 后台停留的时间要按「同一段旋转」累计：窗口尺寸变化会重建下面的 rAF 循环，
  // 若把 offset 放在 effect 局部变量里，重跑一次就把之前扣掉的时间又还回去了。
  const clockRef = useRef<{ turn: number; offset: number; hiddenAt: number | null }>({
    turn: -1,
    offset: 0,
    hiddenAt: null,
  });
  const [cell, setCell] = useState(0);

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

  // 静态时摆一次；旋转时逐帧把每块牌推到方形轨道上的当前位置。
  useLayoutEffect(() => {
    if (cell <= 0) return;
    const base = rotation ? rotation.layout : layout;
    const seats = new Map<number, number>();
    base.forEach((tileId, seat) => seats.set(tileId, seat));
    const blocks = rotation ? rotation.plan.blocks : null;

    const place = (progress: number) => {
      for (const [tileId, seat] of seats) {
        const el = tileEls.current[tileId];
        if (!el) continue;
        const block = blocks ? blockAt(blocks, size, seat) : null;
        const point = tileCenter(size, seat, block, progress);
        const x = (point.x - TILE_SCALE / 2) * cell;
        const y = (point.y - TILE_SCALE / 2) * cell;
        el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      }
    };

    place(0);
    if (!rotation) return;

    let frame = 0;
    let finished = false;
    const duration = reduceMotion ? 0 : rotation.duration;
    const clock = clockRef.current;
    if (clock.turn !== rotation.turn) {
      clock.turn = rotation.turn;
      clock.offset = 0;
      clock.hiddenAt = document.hidden ? performance.now() : null;
    }

    // 切走页面时把这一段的时钟一并停住，回来接着走（别让牌在后台偷偷转完）。
    const onVisibility = () => {
      if (document.hidden) {
        clock.hiddenAt = performance.now();
        return;
      }
      if (clock.hiddenAt !== null) {
        clock.offset += performance.now() - clock.hiddenAt;
        clock.hiddenAt = null;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const tick = () => {
      if (document.hidden) {
        frame = requestAnimationFrame(tick);
        return;
      }
      const elapsed = performance.now() - rotation.startedAt - clock.offset;
      const raw = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
      place(ease(raw));
      if (raw >= 1) {
        if (!finished) {
          finished = true;
          endRef.current();
        }
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cell, size, layout, rotation, reduceMotion]);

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

  return (
    <div className="sh-board">
      <div
        ref={fieldRef}
        className="sh-field"
        style={fieldStyle}
        role="group"
        aria-label={`${size} 乘 ${size} 的舒尔特方格`}
        data-cleared={cleared ? 'true' : undefined}
        data-spinning={rotation ? 'true' : undefined}
        data-duo={duo ? 'true' : undefined}
      >
        <div className="sh-slots" aria-hidden="true">
          {Array.from({ length: size * size }, (_, seat) => {
            const wave = Math.floor(seat / size) + (seat % size);
            return <span key={seat} className="sh-slot" style={{ '--sh-wave': wave } as FieldVars} />;
          })}
        </div>

        {rotation && (
          <div className="sh-blocks" aria-hidden="true">
            {rotation.plan.blocks.map((block, index) => (
              <span
                key={`${rotation.turn}-${index}`}
                className="sh-block"
                data-kind={rotation.plan.kind === 'whole' ? 'whole' : 'part'}
                style={{
                  left: `${block.col * cell}px`,
                  top: `${block.row * cell}px`,
                  width: `${block.size * cell}px`,
                  height: `${block.size * cell}px`,
                  animationDelay: `${index * 45}ms`,
                }}
              />
            ))}
          </div>
        )}

        {sequence.map((tileId) => {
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
              data-tile-id={tile.id}
              data-series={tile.series}
              data-found={isFound ? 'true' : undefined}
              disabled={isFound}
              aria-label={`${duo ? (tile.series === 0 ? '蓝色' : '琥珀色') : '数字'} ${tile.label}${isFound ? '，已点过' : ''}`}
              // detail === 0 是键盘触发的 click（Enter / 空格）；用它把焦点交到下一格，
              // 否则点中的按钮一变成 disabled，焦点就掉回文档开头。
              onClick={(event) => onTilePress(tile.id, event.detail === 0)}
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
