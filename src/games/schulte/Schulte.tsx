'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, CircleHelp, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import Board, { type ActiveRotation } from './Board';
import {
  MODES,
  SIZE_OPTIONS,
  SPEEDS,
  applyRotation,
  createGame,
  formatClock,
  modeSpec,
  planRotation,
  restDuration,
  speedSpec,
  turnDuration,
  type Deck,
  type ModeId,
  type ModeSpec,
  type RotationPlan,
  type SpeedId,
} from './engine';
import { SchulteIcon } from './icon';
import { playSchulteSound, setSchulteMuted } from './sound';
import { useReducedMotion } from './use-reduced-motion';
import {
  readRecords,
  readSettings,
  recordKey,
  writeRecords,
  writeSettings,
  type BestMap,
} from './storage';

interface RoundResult {
  time: number;
  errors: number;
  clean: boolean;
  improved: boolean;
  previous: number | null;
}

function targetLabel(deck: Deck, tileId: number, spec: ModeSpec): string {
  const tile = deck.tiles[tileId];
  if (spec.order === 'duo') return `${tile.series === 0 ? '蓝色' : '琥珀色'} ${tile.label}`;
  return `数字 ${tile.label}`;
}

function planName(plan: RotationPlan): string {
  if (plan.kind === 'whole') return '整个方阵';
  return plan.blocks.length === 1 ? '单个子方阵' : `${plan.blocks.length} 个子方阵`;
}

function Dialog({
  title,
  wide,
  onClose,
  children,
}: {
  title: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`sh-dialog${wide ? ' sh-dialog--wide' : ''}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        ) {
          onClose();
        }
      }}
    >
      <div className="sh-dialog__head">
        <h2>{title}</h2>
        <button type="button" className="sh-icon" aria-label="关闭" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

/** 侧栏的小编排图：把正在旋转的区域涂出来，整块时整张都亮。 */
function MiniPlan({ size, plan }: { size: number; plan: RotationPlan | null }) {
  return (
    <svg className="sh-mini" viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <rect x="0" y="0" width={size} height={size} rx={0.6} fill="var(--color-background-content)" />
      {plan?.blocks.map((block, index) => (
        <rect
          key={index}
          x={block.col + 0.12}
          y={block.row + 0.12}
          width={block.size - 0.24}
          height={block.size - 0.24}
          rx={0.3}
          fill="var(--color-brand-primary)"
          fillOpacity={plan.kind === 'whole' ? 0.2 : 0.32}
        />
      ))}
    </svg>
  );
}

export default function Schulte() {
  const [ready, setReady] = useState(false);
  const [modeId, setModeId] = useState<ModeId>('classic');
  const [size, setSize] = useState(5);
  const [speedId, setSpeedId] = useState<SpeedId>('normal');
  const [muted, setMuted] = useState(false);
  const [game, setGame] = useState<Deck | null>(null);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [rotation, setRotation] = useState<ActiveRotation | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [wrong, setWrong] = useState<{ id: number; nonce: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [best, setBest] = useState<BestMap>({});
  const [result, setResult] = useState<RoundResult | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const spec = modeSpec(modeId);
  const speed = speedSpec(speedId);
  const reduceMotion = useReducedMotion();

  // 计时器、点击、旋转三条时间线都靠 ref 读最新值，避免回调闭包里拿到旧状态。
  const clock = useRef({ start: 0, pausedTotal: 0, pauseStart: 0, running: false });
  const stepRef = useRef(0);
  const errorsRef = useRef(0);
  const phaseRef = useRef<'idle' | 'running' | 'done'>('idle');
  const gameRef = useRef<Deck | null>(null);
  const modeRef = useRef<ModeId>(modeId);
  const sizeRef = useRef(size);
  const bestRef = useRef<BestMap>({});
  const turnsRef = useRef(0);
  const planRef = useRef<RotationPlan | null>(null);
  const turnSeq = useRef(0);
  const resultTimer = useRef(0);
  const noticeTimer = useRef(0);

  gameRef.current = game;
  modeRef.current = modeId;
  sizeRef.current = size;

  const total = game?.total ?? size * size;
  const targetId = game && step < game.sequence.length ? game.sequence[step] : null;
  const target = game && targetId !== null ? game.tiles[targetId] : null;
  const displayTime = result ? result.time : elapsed;
  const found = useMemo(
    () => new Set(game ? game.sequence.slice(0, step) : []),
    [game, step],
  );

  function startClock() {
    clock.current = {
      start: performance.now(),
      pausedTotal: 0,
      pauseStart: document.hidden ? performance.now() : 0,
      running: true,
    };
    setElapsed(0);
  }

  function finishGame() {
    const current = gameRef.current;
    const value = clock.current;
    if (!current || !value.running) return;
    if (value.pauseStart) {
      value.pausedTotal += performance.now() - value.pauseStart;
      value.pauseStart = 0;
    }
    const time = Math.max(0, performance.now() - value.start - value.pausedTotal);
    value.running = false;
    phaseRef.current = 'done';
    setPhase('done');
    setElapsed(time);
    setRotation(null);
    setPaused(false);
    playSchulteSound('finish');

    const clean = errorsRef.current === 0;
    const key = recordKey(modeRef.current, sizeRef.current);
    const previous = bestRef.current[key] ?? null;
    const improved = clean && (!previous || time < previous.time);
    if (improved) {
      const nextBest: BestMap = { ...bestRef.current, [key]: { time, at: Date.now() } };
      bestRef.current = nextBest;
      setBest(nextBest);
      writeRecords(nextBest);
    }
    setResult({
      time,
      errors: errorsRef.current,
      clean,
      improved,
      previous: previous ? previous.time : null,
    });
    window.clearTimeout(resultTimer.current);
    resultTimer.current = window.setTimeout(() => setShowResult(true), 1000);
  }

  function handlePress(tileId: number, fromKeyboard: boolean) {
    const current = gameRef.current;
    if (!current || phaseRef.current === 'done') return;
    const expected = current.sequence[stepRef.current];

    if (tileId === expected) {
      if (phaseRef.current === 'idle') {
        phaseRef.current = 'running';
        setPhase('running');
        startClock();
        playSchulteSound('start');
      }
      stepRef.current += 1;
      setStep(stepRef.current);
      setNotice('');
      playSchulteSound(
        'step',
        current.total > 1 ? (stepRef.current - 1) / (current.total - 1) : 1,
      );
      if (fromKeyboard && stepRef.current < current.total) {
        const next = current.sequence[stepRef.current];
        // 等 React 把上一格置为 disabled 之后再交焦点，否则会被浏览器又扔回 body。
        requestAnimationFrame(() => {
          const el = document.querySelector<HTMLButtonElement>(`.sh-tile[data-tile-id="${next}"]`);
          if (!el) return;
          el.focus({ preventScroll: true });
          el.scrollIntoView({ block: 'nearest' });
        });
      }
      if (stepRef.current >= current.total) finishGame();
      return;
    }

    if (current.sequence.slice(0, stepRef.current).includes(tileId)) return;
    errorsRef.current += 1;
    setErrors(errorsRef.current);
    setWrong({ id: tileId, nonce: performance.now() });
    playSchulteSound('wrong');
    setNotice(`点错了，下一个是${targetLabel(current, expected, modeSpec(modeRef.current))}。`);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2600);
  }

  function endTurn() {
    if (!rotation) return;
    if (phaseRef.current !== 'running') {
      setRotation(null);
      return;
    }
    const current = gameRef.current;
    if (!current) {
      setRotation(null);
      return;
    }
    const nextGame: Deck = {
      ...current,
      layout: applyRotation(rotation.layout, sizeRef.current, rotation.plan.blocks),
    };
    gameRef.current = nextGame;
    setGame(nextGame);
    setRotation(null);
  }

  // Board 是 memo 的，两个回调必须保持稳定引用，否则每 80ms 的计时更新都会让它重渲染。
  const pressRef = useRef(handlePress);
  pressRef.current = handlePress;
  const endRef = useRef(endTurn);
  endRef.current = endTurn;
  const onTilePress = useCallback(
    (tileId: number, fromKeyboard: boolean) => pressRef.current(tileId, fromKeyboard),
    [],
  );
  const onTurnEnd = useCallback(() => endRef.current(), []);

  function resetGame(nextSize: number, nextMode: ModeId) {
    window.clearTimeout(resultTimer.current);
    window.clearTimeout(noticeTimer.current);
    const deck = createGame(nextSize, nextMode);
    clock.current = { start: 0, pausedTotal: 0, pauseStart: 0, running: false };
    stepRef.current = 0;
    errorsRef.current = 0;
    phaseRef.current = 'idle';
    turnsRef.current = 0;
    planRef.current = null;
    gameRef.current = deck;
    sizeRef.current = nextSize;
    modeRef.current = nextMode;
    setGame(deck);
    setSize(nextSize);
    setModeId(nextMode);
    setStep(0);
    setErrors(0);
    setPhase('idle');
    setElapsed(0);
    setRotation(null);
    setWrong(null);
    setNotice('');
    setResult(null);
    setShowResult(false);
    setPaused(false);
  }

  // 首次挂载才读存档；服务端与首帧都按默认值渲染，避免水合不一致与随机数对不上。
  useEffect(() => {
    const settings = readSettings();
    const records = readRecords();
    setSchulteMuted(settings.muted);
    setMuted(settings.muted);
    bestRef.current = records;
    setBest(records);
    setModeId(settings.mode);
    setSize(settings.size);
    setSpeedId(settings.speed);
    const deck = createGame(settings.size, settings.mode);
    gameRef.current = deck;
    setGame(deck);
    setReady(true);
  }, []);

  // 计时显示：每 80ms 刷新一次；暂停期间读到的值不变，React 会直接跳过这次更新。
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = window.setInterval(() => {
      const value = clock.current;
      if (!value.running) return;
      setElapsed(Math.max(0, (value.pauseStart || performance.now()) - value.start - value.pausedTotal));
    }, 80);
    return () => window.clearInterval(timer);
  }, [phase]);

  // 切走页面：停表、停旋转编排；回来时接着走（旋转进度在 Board 里同步扣掉后台时间）。
  useEffect(() => {
    const onChange = () => {
      const value = clock.current;
      if (document.hidden) {
        if (phaseRef.current === 'running' && value.running && !value.pauseStart) {
          value.pauseStart = performance.now();
          setPaused(true);
        }
        return;
      }
      if (value.pauseStart) {
        value.pausedTotal += performance.now() - value.pauseStart;
        value.pauseStart = 0;
        setPaused(false);
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(resultTimer.current);
      window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  // 一次只排一段旋转：停稳 -> 选编排 -> 转四分之一圈 -> 落回整格 -> 再停稳。
  useEffect(() => {
    if (!ready || !game || !spec.motion || phase !== 'running' || paused || rotation) return;
    if (document.hidden) return;
    const delay = restDuration(size, speedId, turnsRef.current === 0);
    const timer = window.setTimeout(() => {
      if (document.hidden || phaseRef.current !== 'running') return;
      const current = gameRef.current;
      if (!current) return;
      const plan = planRotation(size, planRef.current);
      planRef.current = plan;
      turnsRef.current += 1;
      turnSeq.current += 1;
      setRotation({
        plan,
        layout: current.layout,
        startedAt: performance.now(),
        duration: turnDuration(plan.kind, size, speedId),
        turn: turnSeq.current,
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [ready, game, spec.motion, phase, paused, rotation, size, speedId]);

  function chooseMode(id: ModeId) {
    if (!ready || id === modeId) return;
    resetGame(size, id);
    writeSettings({ mode: id });
  }

  function chooseSize(next: number) {
    if (!ready || next === size) return;
    resetGame(next, modeId);
    writeSettings({ size: next });
  }

  function chooseSpeed(id: SpeedId) {
    if (!ready || id === speedId) return;
    setSpeedId(id);
    writeSettings({ speed: id });
  }

  function restart() {
    if (!ready) return;
    resetGame(size, modeId);
  }

  function toggleSound() {
    const next = !muted;
    setMuted(next);
    setSchulteMuted(next);
    writeSettings({ muted: next });
    if (!next) playSchulteSound('start');
  }

  const bestForSize = best[recordKey(modeId, size)];

  const idleNote = target && game ? `点${targetLabel(game, target.id, spec)}开始计时。` : '';
  const defaultNote =
    phase === 'done'
      ? result
        ? `全部点完，用时 ${formatClock(result.time)}。`
        : '全部点完。'
      : paused
        ? '已暂停，回到页面后继续。'
        : phase === 'idle'
          ? idleNote
          : '按顺序点击，计时从第一次点对开始。';

  const spinState = rotation
    ? `旋转中 · ${planName(rotation.plan)}`
    : phase === 'idle'
      ? '静止 · 第一次点对后开始旋转'
      : phase === 'running'
        ? '静止 · 等待下一次旋转'
        : '';

  return (
    <div className="container sh-game">
      <header className="sh-header">
        <div className="sh-brand">
          <Link href="/game/collections/test" className="sh-icon" aria-label="返回实验室合集">
            <ArrowLeft size={20} />
          </Link>
          <span className="sh-logo" aria-hidden="true">
            <SchulteIcon />
          </span>
          <h1>舒尔特方格</h1>
        </div>
        <div className="sh-header__actions">
          <button
            type="button"
            className="sh-icon"
            aria-label={muted ? '打开音效' : '关闭音效'}
            aria-pressed={!muted}
            onClick={toggleSound}
          >
            {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
          <button
            type="button"
            className="sh-icon"
            aria-label="玩法说明"
            onClick={() => setHelpOpen(true)}
          >
            <CircleHelp size={21} />
          </button>
        </div>
      </header>

      <section className="sh-toolbar" aria-label="玩法设置">
        <div className="sh-group">
          <span className="sh-group__label" id="sh-mode-label">
            模式
          </span>
          <div className="sh-pills" role="group" aria-labelledby="sh-mode-label">
            {MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`sh-pill${mode.id === modeId ? ' is-active' : ''}`}
                aria-pressed={mode.id === modeId}
                disabled={!ready}
                onClick={() => chooseMode(mode.id)}
              >
                {mode.title}
              </button>
            ))}
          </div>
        </div>

        <div className="sh-group">
          <span className="sh-group__label" id="sh-size-label">
            方格
          </span>
          <div className="sh-pills" role="group" aria-labelledby="sh-size-label">
            {SIZE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={`sh-pill sh-pill--size${option === size ? ' is-active' : ''}`}
                aria-pressed={option === size}
                aria-label={`${option} 乘 ${option}`}
                disabled={!ready}
                onClick={() => chooseSize(option)}
              >
                {option}×{option}
              </button>
            ))}
          </div>
        </div>

        {spec.motion && (
          <div className="sh-group">
            <span className="sh-group__label" id="sh-speed-label">
              速度
            </span>
            <div className="sh-pills" role="group" aria-labelledby="sh-speed-label">
              {SPEEDS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`sh-pill${option.id === speedId ? ' is-active' : ''}`}
                  aria-pressed={option.id === speedId}
                  disabled={!ready}
                  onClick={() => chooseSpeed(option.id)}
                >
                  {option.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <button type="button" className="sh-restart" disabled={!ready} onClick={restart}>
          <RotateCcw size={16} />
          重来
        </button>
      </section>

      <div className="sh-layout">
        <section className="sh-stage" aria-label="舒尔特方格">
          <div className="sh-hud">
            <div className="sh-target">
              <span className="sh-hud__label">{phase === 'done' ? '完成' : '下一个'}</span>
              <span className="sh-target__value" data-series={target ? target.series : 0}>
                {phase === 'done' ? (
                  <span className="sh-target__done">
                    <Check size={26} aria-hidden="true" />
                    <span className="visually-hidden">全部点完</span>
                  </span>
                ) : target ? (
                  <>
                    {spec.order === 'duo' && (
                      <span className="sh-target__series" data-series={target.series}>
                        {target.series === 0 ? '蓝' : '琥珀'}
                      </span>
                    )}
                    <span
                      className="sh-target__number numeric"
                      data-duo={spec.order === 'duo' ? 'true' : undefined}
                      data-series={target.series}
                    >
                      {target.label}
                    </span>
                  </>
                ) : (
                  <span className="sh-target__number numeric">—</span>
                )}
              </span>
            </div>
            <div className="sh-hud__stat">
              <span className="sh-hud__label">用时</span>
              <span className="sh-hud__value numeric">{formatClock(displayTime)}</span>
            </div>
            <div className="sh-hud__stat">
              <span className="sh-hud__label">失误</span>
              <span className="sh-hud__value numeric" data-alert={errors > 0 ? 'true' : undefined}>
                {errors}
              </span>
            </div>
            <div className="sh-hud__stat">
              <span className="sh-hud__label">进度</span>
              <span className="sh-hud__value numeric">
                {step}
                <small> / {total}</small>
              </span>
            </div>
          </div>

          <div
            className="sh-progress"
            role="progressbar"
            aria-label="本局进度"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={step}
          >
            <span
              className="sh-progress__fill"
              style={{ transform: `scaleX(${total > 0 ? step / total : 0})` }}
            />
          </div>

          {spec.motion && phase !== 'done' && (
            <p className="sh-spin" data-active={rotation ? 'true' : undefined}>
              <span className="sh-spin__dot" aria-hidden="true" />
              {spinState}
            </p>
          )}

          {game ? (
            <Board
              size={size}
              tiles={game.tiles}
              sequence={game.sequence}
              layout={game.layout}
              rotation={rotation}
              found={found}
              wrong={wrong}
              cleared={phase === 'done'}
              paused={paused}
              duo={spec.order === 'duo'}
              reduceMotion={reduceMotion}
              onTilePress={onTilePress}
              onTurnEnd={onTurnEnd}
            />
          ) : (
            <div className="sh-board sh-board--loading" aria-hidden="true">
              <span />
            </div>
          )}

          <p className="sh-note" role="status" aria-live="polite">
            {notice || defaultNote}
          </p>
          <p className="visually-hidden" aria-live="polite">
            {phase === 'running' && game && target
              ? `下一个：${targetLabel(game, target.id, spec)}`
              : ''}
          </p>
        </section>

        <aside className="sh-side">
          <section className="sh-panel">
            <div className="sh-panel__head">
              <h2>最好成绩</h2>
              <span>{spec.title}</span>
            </div>
            <ul className="sh-bests">
              {SIZE_OPTIONS.map((option) => {
                const record = best[recordKey(modeId, option)];
                return (
                  <li key={option} className={option === size ? 'is-current' : ''}>
                    <span>
                      {option} × {option}
                    </span>
                    <span className="numeric">{record ? formatClock(record.time) : '—'}</span>
                  </li>
                );
              })}
            </ul>
            <p className="sh-panel__foot">零失误的一局才会计入。</p>
          </section>

          {spec.motion && (
            <section className="sh-panel">
              <div className="sh-panel__head">
                <h2>旋转编排</h2>
                <span>{speed.title}</span>
              </div>
              <div className="sh-plan">
                <MiniPlan size={size} plan={rotation?.plan ?? null} />
                <div className="sh-plan__text">
                  <strong>{rotation ? planName(rotation.plan) : '静止'}</strong>
                  <span>
                    {rotation
                      ? rotation.plan.kind === 'whole'
                        ? '绕方阵中心沿方形轨道转动'
                        : rotation.plan.blocks.length === 1
                          ? '绕自身中心沿方形轨道转动'
                          : '各自绕中心沿方形轨道转动'
                      : '每次停回整格，可能换一种转法。'}
                  </span>
                </div>
              </div>
            </section>
          )}

          <section className="sh-panel">
            <h2>{spec.title}玩法</h2>
            <p>{spec.rules}</p>
            <p className="sh-panel__foot">
              计时从第一次点对开始。成绩保存在当前浏览器，零失误才计入最好成绩。
            </p>
          </section>
        </aside>
      </div>

      {helpOpen && (
        <Dialog title="舒尔特方格怎么玩" wide onClose={() => setHelpOpen(false)}>
          <div className="sh-help">
            <p>
              从打乱的数字里按顺序点击。经典从 1 点到 N²；倒序从 N² 点到 1；双色按「蓝 1、琥珀 1、蓝 2……」
              两组交替。
            </p>
            <p>第一次点对时开始计时，点错记一次失误。零失误完成的一局才会写进最好成绩，成绩保存在当前浏览器。</p>
            <h3>动态模式</h3>
            <p>
              方阵会随机拆成整个方阵或几个互不重叠的子方阵，各自绕中心沿方形轨道缓慢转动。每次停回整格时可能换一种拆法，
              所以同一局里的转法会不断变化。
            </p>
            <p>旋转速度可以在上方切换。开启系统的「减少动态效果」时，方阵改为停稳后直接换位，不再滑动。</p>
            <h3>操作</h3>
            <p>
              鼠标或手指点击数字。键盘用 Tab 在数字之间移动（顺序就是应点击的顺序），Enter 或空格点击。右上角可以开关音效。
            </p>
            <button type="button" className="sh-primary" onClick={() => setHelpOpen(false)}>
              知道了
            </button>
          </div>
        </Dialog>
      )}

      {showResult && result && (
        <Dialog title="本局成绩" onClose={() => setShowResult(false)}>
          <div className="sh-result">
            {result.clean && (
              <span className="sh-result__mark" aria-hidden="true">
                <Check size={24} />
              </span>
            )}
            <p className="sh-result__eyebrow">
              {size} × {size} · {spec.title}
            </p>
            <p className="sh-result__time numeric">{formatClock(result.time)}</p>
            <div className="sh-result__stats">
              <div className="sh-result__stat">
                <span>失误</span>
                <strong className="numeric">{result.errors}</strong>
              </div>
              <div className="sh-result__stat">
                <span>最好</span>
                <strong className="numeric">{bestForSize ? formatClock(bestForSize.time) : '—'}</strong>
              </div>
            </div>
            <p className={`sh-result__badge${result.clean ? ' is-clean' : ''}`}>
              {result.clean
                ? result.improved
                  ? result.previous
                    ? `新纪录，快了 ${((result.previous - result.time) / 1000).toFixed(1)} 秒`
                    : '首次零失误完成'
                  : '零失误完成'
                : '有失误，本局不计入最好成绩'}
            </p>
            <div className="sh-result__actions">
              <button
                type="button"
                className="sh-primary"
                onClick={() => {
                  resetGame(size, modeId);
                  setShowResult(false);
                }}
              >
                再来一局
              </button>
              <button
                type="button"
                className="sh-secondary"
                onClick={() => {
                  const next = size < 8 ? size + 1 : 5;
                  resetGame(next, modeId);
                  writeSettings({ size: next });
                  setShowResult(false);
                }}
              >
                {size < 8 ? `换 ${size + 1} × ${size + 1}` : '换 5 × 5'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
