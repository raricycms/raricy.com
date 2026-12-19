'use client';

// ─────────────────────────────────────────────────────────────────────────────
// CattcaReader —— 纯展示层：分页页面、翻页控件、选择/输入面板、日志。
//
// 引擎、状态与段落分配在 CattcaPlayer 里；这里不碰解释器。
// 两种阅读样式：
//   · book   —— 书本，宽屏/全屏时左右对开
//   · single —— 简洁，保留原阅读区的观感
//
// 翻页规则：
//   · 简洁：←/→ 一页
//   · 书本：←/→ 一组对开页（2 页）
//   · 页码输入可跳到指定页；书本模式落到包含该页的对开页
// ─────────────────────────────────────────────────────────────────────────────

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MouseEvent,
} from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Maximize2,
  Minimize2,
  RotateCcw,
  ScrollText,
} from 'lucide-react';
import Typewriter from './Typewriter';
import { useChoiceLayout } from './useChoiceLayout';
import {
  clampPage,
  movePage,
  spreadStart,
  visiblePageIndexes,
} from './paginate';
import type { ReaderPage, ReaderProps } from './types';

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export default function CattcaReader({
  variant,
  status,
  pages,
  pageIndex,
  mode,
  fullscreen,
  pending,
  error,
  logs,
  revealed,
  onModeChange,
  onToggleFullscreen,
  onPageChange,
  onPageRevealed,
  onCompleteSegment,
  onJumpToPending,
  onChoose,
  onSubmitInput,
  onRestart,
  onMetricsChange,
  onSpreadChange,
  onRelayout,
}: ReaderProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const jumpToPendingRef = useRef(false);
  const restoreChoiceFocusRef = useRef<HTMLButtonElement>(null);
  const choiceListRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pageInputRef = useRef<HTMLInputElement>(null);
  const shiftHeldRef = useRef(false);
  const ctrlComboRef = useRef(false);
  const ctrlHeldRef = useRef(false);
  const ctrlDirtyRef = useRef(false);
  const ctrlDownAtRef = useRef(0);
  const lastMetricsRef = useRef('');

  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [viewportWidth, setViewportWidth] = useState(0);
  const [pageText, setPageText] = useState('1');
  const [logsOpen, setLogsOpen] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [collapsedChoice, setCollapsedChoice] = useState<ReaderProps['pending']>(null);
  const [inputDraft, setInputDraft] = useState('');

  const total = pages.length;
  // 对开必须由**当前实际可用宽度**决定，不能只看 fullscreen：手机全屏只有
  // 390px，强行双页会把两页压成各 ~145px，正文根本没法读。
  const spread = mode === 'book' && stageSize.width >= 900;
  const canSpread = (fullscreen ? stageSize.width : viewportWidth) >= 900;
  const visibleIndexes = visiblePageIndexes(pageIndex, total, spread);
  const visiblePages = visibleIndexes
    .map((index) => pages[index])
    .filter((page): page is ReaderPage => Boolean(page));
  const lastVisibleIndex = visibleIndexes.length > 0 ? visibleIndexes[visibleIndexes.length - 1] : -1;
  const lastPageIndex = total - 1;
  const onLastPage = visibleIndexes.includes(lastPageIndex);
  const visibleAllRevealed =
    visiblePages.length > 0 && visiblePages.every((page) => revealed.has(page.key));
  const showChoices = Boolean(pending) && onLastPage && visibleAllRevealed;
  const choiceRegionId = useId();
  const choiceCollapsed = !!pending && collapsedChoice === pending;
  const choice = showChoices && pending?.kind === 'choice' && !choiceCollapsed ? pending : null;
  const { regionRef, placement, open: choiceOpen, showNow } = useChoiceLayout(
    stageRef, choice, visiblePages.at(-1), spread && visiblePages.length === 1,
  );
  const inputOpen = showChoices && pending?.kind === 'input';
  // 对开页按「左页先打、右页后打」顺序显示；第一个还没显示完的可见页拿到 active。
  const activePageKey = visiblePages.find((page) => !revealed.has(page.key))?.key ?? null;

  // 阶段尺寸 → 对开页判定（工具页半栏不强行双页；宽屏才双页；手机全屏同样
  // 只有 390px 宽，不能因为 fullscreen 就双页）。
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      setStageSize({
        width: rect?.width ?? stage.getBoundingClientRect().width,
        height: rect?.height ?? stage.getBoundingClientRect().height,
      });
    });
    observer.observe(stage);
    const rect = stage.getBoundingClientRect();
    setStageSize({ width: rect.width, height: rect.height });
    return () => observer.disconnect();
  }, []);

  // 视口宽度只用于“全屏按钮该不该写双页 / 是否提示可对开”，
  // 不参与 spread 本身（spread 看的是当前舞台实际宽度）。
  useEffect(() => {
    const sync = () => setViewportWidth(window.innerWidth);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  useEffect(() => {
    onSpreadChange(spread);
  }, [spread, onSpreadChange]);

  // 量正文可用尺寸；分页和最终页面共用同一套排版，所以这里的宽高就是分页依据。
  // clientWidth 已扣除稳定滚动条槽，但取整时可能把 239.8px 报成 240px，
  // 正好跨过一行多排一个汉字的边界。宽高各留 1px 余量，不把半行挤出纸页。
  const reportMetrics = useCallback(() => {
    // 软键盘弹出时先保住正在输入的页和焦点，失焦/提交后再按新尺寸分页。
    if (inputRef.current && inputRef.current === document.activeElement) return;
    const stage = stageRef.current;
    if (!stage) return;
    const el = stage.querySelector<HTMLElement>('.cattca-reader__probe .cattca-reader__page-content');
    if (!el?.parentElement) return;
    const width = el.clientWidth - 1;
    const height = el.clientHeight - 1;
    if (width < 80 || height < 80) return;
    const style = window.getComputedStyle(el);
    const fontSize = style.fontSize;
    const lineHeight = style.lineHeight;
    const fontFamily = style.fontFamily;
    const gap = style.rowGap;
    const textAlign = style.textAlign;
    const key = `${width}x${height}|${fontSize}|${lineHeight}|${fontFamily}|${gap}|${textAlign}`;
    if (key === lastMetricsRef.current) return;
    lastMetricsRef.current = key;
    onMetricsChange({
      width,
      height,
      measureHost: el.parentElement,
      fontSize,
      lineHeight,
      fontFamily,
      gap: gap === 'normal' ? undefined : gap,
      textAlign,
    });
  }, [onMetricsChange]);

  useLayoutEffect(() => {
    reportMetrics();
  }, [reportMetrics, pageIndex, pages.length, mode, fullscreen, stageSize.width, stageSize.height, inputOpen]);

  // 图片在分页时还没解码完的话，高度会被低估；等它们真正占据布局后重新分页。
  // 即使 image.complete 为真也排一次检查：分页时量的是隐藏 measure 里的副本，
  // 它可能比当前渲染页更早/更晚知道真实高度。
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let timer: number | null = null;
    const schedule = () => {
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        onRelayout();
      }, 200);
    };
    const images = Array.from(stage.querySelectorAll<HTMLImageElement>('img'));
    for (const image of images) {
      if (!image.complete) {
        image.addEventListener('load', schedule);
        image.addEventListener('error', schedule);
      }
    }
    if (images.length > 0) schedule();
    return () => {
      if (timer != null) window.clearTimeout(timer);
      for (const image of images) {
        image.removeEventListener('load', schedule);
        image.removeEventListener('error', schedule);
      }
    };
  }, [pages, pageIndex, onRelayout]);

  // 字体（尤其书页的衬线字体）加载完成后行高会变；字体集一旦可用就重排一次。
  // fonts.ready 只代表「当前这一批」结束，之后新增的字体不会再触发，所以同时听
  // loadingdone。
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    let cancelled = false;
    const relayout = () => {
      if (!cancelled) onRelayout();
    };
    document.fonts.ready.then(relayout).catch(() => {
      // 字体加载失败不阻塞阅读。
    });
    document.fonts.addEventListener('loadingdone', relayout);
    return () => {
      cancelled = true;
      document.fonts.removeEventListener('loadingdone', relayout);
    };
  }, [onRelayout]);

  // 选项出现后仍要响应旋转、退出全屏与切换阅读模式。
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => reportMetrics(), 180);
    };
    window.addEventListener('resize', onResize);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [reportMetrics]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // 大图会按原始尺寸撑高整页；分页只量一次，图片在量完之后加载就会让页面巨大滚动。
  // 给可见页图片一个基于正文可用高度的 max-height，让图按比例缩到页内。
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const apply = () => {
      stage.querySelectorAll<HTMLImageElement>('.cattca-reader__page-content img').forEach((img) => {
        const content = img.closest<HTMLElement>('.cattca-reader__page-content');
        if (!content) return;
        const max = Math.max(120, Math.floor(content.clientHeight * 0.8));
        img.style.maxHeight = `${max}px`;
        img.style.width = 'auto';
        img.style.height = 'auto';
      });
    };
    apply();
    const images = Array.from(stage.querySelectorAll<HTMLImageElement>('img'));
    images.forEach((img) => {
      if (!img.complete) img.addEventListener('load', apply, { once: true });
    });
    return () => {
      images.forEach((img) => img.removeEventListener('load', apply));
    };
  }, [pages, pageIndex, fullscreen, mode, showChoices]);

  useEffect(() => {
    setPageText(String(pageIndex + 1));
  }, [pageIndex]);

  useEffect(() => {
    setInputDraft('');
  }, [pending]);

  useEffect(() => {
    if (status === 'error') setLogsOpen(true);
  }, [status]);

  // 选项/输入出现时把焦点放到可操作控件上。
  useEffect(() => {
    if (choiceOpen) {
      const first = choiceListRef.current?.querySelector<HTMLButtonElement>('button');
      first?.focus({ preventScroll: !jumpToPendingRef.current });
    } else if (inputOpen) {
      inputRef.current?.focus({ preventScroll: !jumpToPendingRef.current });
    } else return;
    jumpToPendingRef.current = false;
  }, [choiceOpen, inputOpen, pending]);

  useEffect(() => {
    if (choiceCollapsed) restoreChoiceFocusRef.current?.focus({ preventScroll: true });
  }, [choiceCollapsed]);

  const chooseAndRead = useCallback((option: string) => {
    onChoose(option);
    // 读者明确选中分支后，回到新正文；选项被动出现时不会走这里。
    const stage = stageRef.current;
    if (!stage) return;
    stage.focus({ preventScroll: true });
    const root = rootRef.current;
    const top = fullscreen && root
      ? root.getBoundingClientRect().top
      : Number.parseFloat(getComputedStyle(stage).scrollMarginTop) || 0;
    if (stage.getBoundingClientRect().bottom <= top) {
      if (fullscreen && root) root.scrollTop = 0;
      else stage.scrollIntoView?.({ block: 'start' });
    }
  }, [fullscreen, onChoose]);

  const goPrev = useCallback(() => {
    onPageChange(movePage(pageIndex, -1, total, spread));
  }, [onPageChange, pageIndex, total, spread]);

  const goNext = useCallback(() => {
    onPageChange(movePage(pageIndex, 1, total, spread));
  }, [onPageChange, pageIndex, total, spread]);

  const goLatest = useCallback(() => {
    if (total === 0) return;
    onPageChange(spread ? spreadStart(total - 1, true) : total - 1);
  }, [onPageChange, total, spread]);

  /**
   * 嵌入式阅读器点击正文时把焦点交给本块，键盘翻页才有落点。
   * 输入框、按钮和链接上的点击不抢焦点（否则输入框会失焦）。
   */
  const focusReader = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target || isTypingTarget(target)) return;
    if (target.closest('button, a, input, textarea, select')) return;
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  // 键盘：←/→ 翻页；选项里 1–9 选择；Shift 加速；Ctrl 单独按一下补完本段。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        if (!isTypingTarget(e.target)) shiftHeldRef.current = true;
        return;
      }
      if (e.key === 'Control') {
        ctrlHeldRef.current = true;
        ctrlComboRef.current = false;
        ctrlDirtyRef.current = false;
        ctrlDownAtRef.current = performance.now();
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        ctrlComboRef.current = true;
        ctrlDirtyRef.current = true;
        return;
      }
      if (e.isComposing) return;
      if (e.key === 'Escape' && choiceOpen && !isTypingTarget(e.target)) {
        e.preventDefault();
        setCollapsedChoice(pending);
        return;
      }
      if (e.key === 'Escape' && fullscreen) {
        e.preventDefault();
        onToggleFullscreen();
        return;
      }
      if (isTypingTarget(e.target)) return;

      if (choiceOpen && pending?.kind === 'choice') {
        const n = Number(e.key);
        if (Number.isInteger(n) && n >= 1 && n <= pending.options.length) {
          e.preventDefault();
          chooseAndRead(pending.options[n - 1]);
        }
        return;
      }
      if (inputOpen) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'F11' && variant === 'tool') {
        // 旧工具页的 F11 切换全屏保留；故事页仍用浏览器自己的 F11。
        e.preventDefault();
        onToggleFullscreen();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        shiftHeldRef.current = false;
        return;
      }
      if (e.key === 'Control') {
        const combo = ctrlComboRef.current;
        const dirty = ctrlDirtyRef.current;
        const wasHeld = ctrlHeldRef.current;
        const held = performance.now() - ctrlDownAtRef.current;
        ctrlHeldRef.current = false;
        ctrlComboRef.current = false;
        ctrlDirtyRef.current = false;
        // Ctrl+滚轮缩放、Ctrl+点击、Ctrl+L/Tab 这类「Ctrl 只是组合键的一部分」不算
        // 跳过：只有单独、稳定按下一小会儿才补完。否则任何一次误按都会把整段文字
        // 直接显示出来，甚至把选项面板弹出来。
        if (
          wasHeld &&
          !combo &&
          !dirty &&
          held >= 80 &&
          !isTypingTarget(e.target)
        ) {
          e.preventDefault();
          onCompleteSegment();
        }
      }
    };

    const markCtrlDirty = () => {
      if (ctrlHeldRef.current) ctrlDirtyRef.current = true;
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || ctrlHeldRef.current) ctrlDirtyRef.current = true;
    };

    const onBlur = () => {
      shiftHeldRef.current = false;
      ctrlComboRef.current = false;
      ctrlHeldRef.current = false;
      ctrlDirtyRef.current = false;
    };

    // story / tool 仍挂在 window 上（整页只有这一个阅读器）；embed 挂在根节点上，
    // 避免一篇文章里的互动块抢走全页的 ←/→，也避免多个块同时翻页。
    const eventTarget: EventTarget = variant === 'embed' && rootRef.current ? rootRef.current : window;
    eventTarget.addEventListener('keydown', onKeyDown as EventListener);
    eventTarget.addEventListener('keyup', onKeyUp as EventListener);
    eventTarget.addEventListener('pointerdown', markCtrlDirty, true);
    eventTarget.addEventListener('wheel', onWheel as EventListener, { passive: true });
    window.addEventListener('blur', onBlur);
    return () => {
      eventTarget.removeEventListener('keydown', onKeyDown as EventListener);
      eventTarget.removeEventListener('keyup', onKeyUp as EventListener);
      eventTarget.removeEventListener('pointerdown', markCtrlDirty, true);
      eventTarget.removeEventListener('wheel', onWheel as EventListener);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    chooseAndRead,
    choiceOpen,
    inputOpen,
    pending,
    fullscreen,
    variant,
    goPrev,
    goNext,
    onChoose,
    onToggleFullscreen,
    onCompleteSegment,
  ]);

  const submitPage = (event: FormEvent) => {
    event.preventDefault();
    const n = Number(pageText);
    if (!Number.isFinite(n)) return;
    const index = clampPage(Math.trunc(n) - 1, total);
    onPageChange(spread ? spreadStart(index, true) : index);
    // 跳页后把焦点还给页面，否则 ←/→ 会被数字输入框吃掉，翻页键盘直接失效。
    setPageText(String(index + 1));
    pageInputRef.current?.blur();
  };

  const pageLabel =
    total === 0
      ? '0 / 0'
      : spread && visibleIndexes.length > 1
        ? `${visibleIndexes[0] + 1}–${lastVisibleIndex + 1} / ${total}`
        : `${pageIndex + 1} / ${total}`;

  const rootClass = [
    'cattca-reader',
    `cattca-reader--${mode}`,
    fullscreen ? 'cattca-reader--fullscreen' : '',
    spread ? 'cattca-reader--spread' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={rootRef}
      className={rootClass}
      // 嵌在文章里时键盘事件只挂在本块上：不给整页抢 ←/→，多个块也不会一起翻页。
      tabIndex={variant === 'embed' ? 0 : undefined}
      onMouseDown={variant === 'embed' ? focusReader : undefined}
    >
      <span className="cattca-reader__sr-only" aria-live="polite">
        {total > 0 ? `第 ${pageIndex + 1} 页，共 ${total} 页` : ''}
      </span>
      <div className="cattca-reader__frame">
      {variant === 'tool' && !fullscreen && (
        <div className="cattca-reader__panel-header">
          <h2 className="story-cattca__panel-title">游戏运行区</h2>
          <button
            type="button"
            className="story-cattca__btn story-cattca__btn--secondary"
            onClick={onToggleFullscreen}
          >
            全屏
          </button>
        </div>
      )}

      {fullscreen && (
        <div className="cattca-reader__panel-header cattca-reader__panel-header--fullscreen">
          <h2 className="cattca-reader__title">
            <BookOpen aria-hidden="true" /> 阅读
          </h2>
          <button
            type="button"
            className="story-cattca__btn story-cattca__btn--secondary"
            onClick={onToggleFullscreen}
          >
            <Minimize2 aria-hidden="true" /> 退出全屏
          </button>
        </div>
      )}

      <div className="cattca-reader__toolbar">
        <div
          className="segmented cattca-reader__mode"
          role="group"
          aria-label="阅读样式"
          style={{ '--seg-n': 2, '--seg-i': mode === 'book' ? 0 : 1 } as CSSProperties}
        >
          <span className="segmented__thumb" aria-hidden="true" />
          <button
            type="button"
            className={'segmented__btn' + (mode === 'book' ? ' is-active' : '')}
            aria-pressed={mode === 'book'}
            onClick={() => onModeChange('book')}
          >
            <BookOpen aria-hidden="true" /> 书本
          </button>
          <button
            type="button"
            className={'segmented__btn' + (mode === 'single' ? ' is-active' : '')}
            aria-pressed={mode === 'single'}
            onClick={() => onModeChange('single')}
          >
            <FileText aria-hidden="true" /> 简洁
          </button>
        </div>
        {mode === 'book' && !spread && canSpread && (
          <span className="cattca-reader__mode-note">全屏可左右对开</span>
        )}

        <div className="cattca-reader__toolbar-group">
          {variant !== 'tool' && !fullscreen && (
            <button
              type="button"
              className="cattca-reader__text-btn"
              onClick={onToggleFullscreen}
              title={mode === 'book' && canSpread ? '全屏显示左右两页' : '全屏阅读'}
            >
              <Maximize2 aria-hidden="true" />
              {mode === 'book' && canSpread ? '全屏双页' : '全屏'}
            </button>
          )}
          {(logs.length > 0 || status === 'error') && (
            <button
              type="button"
              className="cattca-reader__icon-btn"
              onClick={() => setLogsOpen((open) => !open)}
              aria-label="运行日志"
              aria-expanded={logsOpen}
              title="运行日志"
            >
              <ScrollText aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="cattca-reader__error" role="alert">
          <span>{error}</span>
          {logs.length > 0 && (
            <button
              type="button"
              className="cattca-reader__hint-btn"
              onClick={() => setLogsOpen(true)}
            >
              查看日志
            </button>
          )}
        </div>
      )}

      <div className="cattca-reader__stage" ref={stageRef} tabIndex={-1}>
        {/* 隐藏探针：即使还没有任何页面，也能先量出正文可用尺寸，避免首段先用
            兜底尺寸分页、随后再重排导致文字闪一下。 */}
        <div className="cattca-reader__probe" aria-hidden="true">
          <div className="cattca-reader__page">
            <div className="cattca-reader__page-content" />
            <div className="cattca-reader__page-footer" />
          </div>
        </div>

        {pages.length === 0 ? (
          <div className="cattca-reader__placeholder">
            {status === 'ended' ? (
              <>
                <span>故事已经结束。</span>
                <button
                  type="button"
                  className="cattca-reader__hint-btn"
                  onClick={onRestart}
                >
                  <RotateCcw aria-hidden="true" /> 重新开始
                </button>
              </>
            ) : variant === 'tool' ? (
              '点击左侧「运行脚本」开始。'
            ) : (
              '正在准备…'
            )}
          </div>
        ) : (
          <div className={`cattca-reader__spread ${spread ? 'is-spread' : 'is-single'}`}>
            {visiblePages.map((page, pagePosition) => {
              const side = spread ? (pagePosition === 0 ? 'is-left' : 'is-right') : '';
              return (
                <section
                  className={`cattca-reader__page ${side}`}
                  key={page.key}
                  aria-label={`第 ${page.globalIndex + 1} 页`}
                >
                  <Typewriter
                    key={page.key}
                    html={page.html}
                    pageKey={page.key}
                    initiallyDone={revealed.has(page.key)}
                    active={page.key === activePageKey}
                    shiftHeld={shiftHeldRef}
                    reducedMotion={reducedMotion}
                    onDone={onPageRevealed}
                  />
                  <div className="cattca-reader__page-footer">
                    <span className="cattca-reader__page-number numeric">
                      {page.globalIndex + 1}
                    </span>
                  </div>
                </section>
              );
            })}
            {spread && visiblePages.length === 1 && (
              <section
                className="cattca-reader__page is-right cattca-reader__page--blank"
                aria-hidden="true"
              >
                <div className="cattca-reader__blank-mark">·</div>
                <div className="cattca-reader__page-footer">
                  <span className="cattca-reader__page-number numeric" />
                </div>
              </section>
            )}
          </div>
        )}
        <div
          id={choiceRegionId}
          ref={regionRef}
          className="cattca-reader__choice-region"
          data-placement={placement}
          hidden={!choice}
          inert={!choiceOpen}
        >
          {choice && (
            <div className="cattca-reader__choice-sheet" role="group" aria-label="选择">
              <div className="cattca-reader__choice-head">
                <div className="cattca-reader__choice-title">你要怎么做？</div>
                <button
                  type="button"
                  className="cattca-reader__choice-collapse"
                  disabled={!choiceOpen}
                  aria-expanded={true}
                  aria-controls={choiceRegionId}
                  onClick={() => setCollapsedChoice(choice)}
                >
                  收起
                </button>
              </div>
              <div className="cattca-reader__choice-list" ref={choiceListRef}>
                {choice.options.map((option, index) => (
                  <button
                    type="button"
                    className="cattca-reader__choice-btn"
                    disabled={!choiceOpen}
                    key={`${index}-${option}`}
                    onClick={() => chooseAndRead(option)}
                  >
                    <span className="cattca-reader__choice-index numeric">{index + 1}</span>
                    <span className="cattca-reader__choice-text">{option}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

        <div className="cattca-reader__statusbar">
          {inputOpen && pending?.kind === 'input' ? (
            <form
              className="cattca-reader__inline-input"
              onSubmit={(event) => {
                event.preventDefault();
                const value = inputRef.current?.value ?? '';
                onSubmitInput(value);
              }}
            >
              <label className="cattca-reader__inline-input-label" htmlFor="cattca-reader-input">
                请输入
              </label>
              <input
                id="cattca-reader-input"
                ref={inputRef}
                className="cattca-reader__text-field"
                type="text"
                autoComplete="off"
                value={inputDraft}
                onChange={(event) => setInputDraft(event.currentTarget.value)}
                onBlur={reportMetrics}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    const value = inputRef.current?.value ?? '';
                    onSubmitInput(value);
                  }
                }}
              />
              <button type="submit" className="cattca-reader__text-submit">
                确定
              </button>
            </form>
          ) : (
            <>
              {pending && !showChoices ? (
                <span className="cattca-reader__status" aria-live="polite">
                  {onLastPage ? '播放中…' : '本段未读完'}
                  {!onLastPage && (
                    <button
                      type="button"
                      className="cattca-reader__hint-link"
                      onClick={() => {
                        jumpToPendingRef.current = true;
                        if (pending.kind === 'choice') {
                          setCollapsedChoice(null);
                          showNow(pending);
                        }
                        onJumpToPending();
                      }}
                    >
                      {pending.kind === 'choice' ? '跳到选项' : '跳到输入'}
                    </button>
                  )}
                </span>
              ) : pending && showChoices && choiceCollapsed && pending.kind === 'choice' ? (
                <span className="cattca-reader__status">
                  选项已收起
                  <button
                    type="button"
                    className="cattca-reader__hint-link"
                    ref={restoreChoiceFocusRef}
                    aria-expanded={false}
                    aria-controls={choiceRegionId}
                    onClick={() => setCollapsedChoice(null)}
                  >
                    展开选项
                  </button>
                </span>
              ) : null}

              <span className="cattca-reader__status-keys">
                {choiceOpen && choice ? (
                  <span>
                    按 <kbd>{choice.options.length === 1 ? '1' : `1–${Math.min(9, choice.options.length)}`}</kbd> 选择
                  </span>
                ) : (
                  <>
                    <span><kbd>Shift</kbd> 加速</span>
                    <span><kbd>Ctrl</kbd> 跳过</span>
                  </>
                )}
              </span>
              {activePageKey && (
                <button
                  type="button"
                  className="cattca-reader__hint-link"
                  onClick={onCompleteSegment}
                >
                  显示全文
                </button>
              )}
            </>
          )}
        </div>

        {status === 'ended' && pages.length > 0 && (
          <div className="cattca-reader__end">
            <span>—— 完 ——</span>
            <button type="button" className="cattca-reader__hint-btn" onClick={onRestart}>
              <RotateCcw aria-hidden="true" /> 重新开始
            </button>
          </div>
        )}

      <div className="cattca-reader__footer">
        <button
          type="button"
          className="cattca-reader__nav-btn"
          onClick={goPrev}
          disabled={total === 0 || spreadStart(pageIndex, spread) <= 0}
          aria-label="上一页"
          title="上一页"
        >
          <ChevronLeft aria-hidden="true" />
        </button>

        <span className="cattca-reader__page-indicator numeric">{pageLabel}</span>

        <form className="cattca-reader__page-form" onSubmit={submitPage}>
          <label className="cattca-reader__page-label" htmlFor="cattca-reader-page">
            跳至
          </label>
          <input
            id="cattca-reader-page"
            ref={pageInputRef}
            className="cattca-reader__page-input numeric"
            type="number"
            min={1}
            max={Math.max(1, total)}
            value={pageText}
            onChange={(event) => setPageText(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            disabled={total === 0}
            aria-label="跳转到页码"
          />
          <span className="cattca-reader__page-total numeric">/ {total}</span>
        </form>

        <button
          type="button"
          className="cattca-reader__nav-btn"
          onClick={goNext}
          disabled={total === 0 || lastVisibleIndex >= lastPageIndex}
          aria-label="下一页"
          title="下一页"
        >
          <ChevronRight aria-hidden="true" />
        </button>

        <button
          type="button"
          className="cattca-reader__latest-btn"
          onClick={goLatest}
          disabled={total === 0 || pageIndex >= lastPageIndex}
        >
          最新
        </button>
      </div>

      {logsOpen && (
        <div className="cattca-reader__logs" role="log" aria-label="运行日志">
          <pre className="cattca-reader__log">{logs.join('\n') || '（无日志）'}</pre>
        </div>
      )}
      </div>
    </div>
  );
}
