'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import HeroLandscape from './HeroLandscape';

type Props = {
  blogHref: string;
  gamesBlocked: boolean;
};

// 卡片视图在滚动里的位置（相对 sticky 层高度的比例）：点「开始探索」跳到这里，
// 展开的进入/退出阈值按同一把尺子给，触屏吸附的卡片停靠点也取这个数 ——
// 三处用同一个值，停下时才是同一幅画面。
const CARD_VIEW_RATIO = 0.55;

/** 卡片视图那一格的滚动位置；sticky 层还没挂上时返回 null。 */
function cardViewScrollTop(layer: HTMLElement | null): number | null {
  return layer ? Math.round(layer.getBoundingClientRect().height * CARD_VIEW_RATIO) : null;
}

// 首屏是一次「镜头推进」：页面滚过一小段、或点「开始探索」，文字向上退场、
// 山景靠近并居中、暗色蒙层压下来，探索与四张卡随后浮到蒙层之上。
// 卡片视图固定在视口里，后面的滚动继续走山景的竖直视差，滚完这一段才是页脚。
export default function HomeStage({ blogHref, gamesBlocked }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [interacted, setInteracted] = useState(false);
  const [footerVisible, setFooterVisible] = useState(false);
  const [footerAnim, setFooterAnim] = useState(false);
  // 滚动评估、触屏吸附、按钮点击与深链共享同一份状态真相源，彻底杜绝高频打断时的状态脱节。
  const expandedRef = useRef(false);
  const footerRef = useRef(false);
  const interactedRef = useRef(false);
  // inert 只能等挂载后再加：SSR 里没有「展开态」这个概念，若把 inert 写进首屏 HTML，
  // 禁用 JS 的访客会看到卡片却点不动（`html:not(.js)` 只负责版面回退，管不了惰性）。
  // 挂载后客户端接管，收起态卡片与展开态文字层才真正退出焦点序列。
  const [mounted, setMounted] = useState(false);

  const commitStage = useCallback((nextExpanded: boolean, nextFooter: boolean) => {
    document.documentElement.classList.toggle('home-nav-glass', !nextExpanded);
    if (nextExpanded && !interactedRef.current) {
      interactedRef.current = true;
      setInteracted(true);
    }
    if (nextExpanded !== expandedRef.current) {
      expandedRef.current = nextExpanded;
      setExpanded(nextExpanded);
    }
    if (nextFooter !== footerRef.current) {
      footerRef.current = nextFooter;
      if (nextFooter) setFooterAnim(true);
      setFooterVisible(nextFooter);
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    // 首屏开屏动画（1.22s）自然播完后切入可打断 transition 态，保证首次切幕也零跳变。
    const timer = window.setTimeout(() => {
      if (!interactedRef.current) {
        interactedRef.current = true;
        setInteracted(true);
      }
    }, 1300);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const layer = layerRef.current;
    if (!stage || !layer) return;
    const footer = document.querySelector<HTMLElement>('.site-footer');
    let frame = 0;
    let touching = false;
    let touchStartY = 0;
    let touchLastY = 0;
    let touchStartStage: 0 | 1 | 2 = 0;
    let snapLockUntil = 0;
    let lockedTop = 0;

    const getStageTop = (stageIndex: 0 | 1 | 2): number => {
      if (stageIndex === 0) return 0;
      if (stageIndex === 1) return cardViewScrollTop(layer) ?? 0;
      return Math.max(0, stage.getBoundingClientRect().height - layer.getBoundingClientRect().height);
    };

    const applyStageState = (stageIndex: 0 | 1 | 2) => {
      commitStage(stageIndex >= 1, stageIndex === 2);
    };

    const measureFooter = () => {
      const h = footer ? footer.getBoundingClientRect().height : 0;
      stage.style.setProperty('--home-footer-h', `${Math.round(h)}px`);
      stage.style.setProperty('--home-footer-shift', `${Math.round(h * 0.42)}px`);
    };

    // 两个阈值：进入要比退出更难一点，停在交界处来回滚时不至于反复切换。
    // 尺子用 sticky 层的高度（窄屏 lvh、桌面 vh − 顶栏），它不随地址栏收放变化。
    const evaluate = () => {
      frame = 0;
      const now = performance.now();
      if (now < snapLockUntil) {
        if (Math.abs(window.scrollY - lockedTop) > 2) {
          window.scrollTo({ top: lockedTop, behavior: 'auto' });
        }
        return;
      }
      if (touching) return;

      const travelled = -stage.getBoundingClientRect().top;
      const unit = layer.getBoundingClientRect().height;
      const enter = unit * 0.3;
      const exit = unit * 0.18;
      const enterFooter = unit * 0.6;
      const exitFooter = unit * 0.59;
      const nextExpanded = expandedRef.current ? travelled > exit : travelled >= enter;
      const nextFooter = footerRef.current ? travelled > exitFooter : travelled >= enterFooter;
      commitStage(nextExpanded, nextFooter);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(evaluate);
    };

    // 移动端触屏分段吸附：在抬手瞬间按滑动方向与阈值一次性切到目标阶段（0 首屏 / 1 探索 / 2 底栏），
    // 并锁定短暂的惯性尾波，避免浏览器 scroll-snap 在滑动缓慢尾端才触发切页。
    // 矮视口（max-height: 640px）由 .home-stage__viewport 自身 overflow-y: auto 承载内部滚动，不接管触摸。
    const mobileQuery = window.matchMedia('(max-width: 767px) and (min-height: 641px)');
    const onTouchStart = (event: TouchEvent) => {
      if (!mobileQuery.matches || event.touches.length !== 1) return;
      if (layer.scrollHeight - layer.clientHeight > 2) return;
      if (!(event.target instanceof Node) || !stage.contains(event.target)) return;
      touching = true;
      touchStartY = event.touches[0].clientY;
      touchLastY = touchStartY;
      touchStartStage = stage.classList.contains('is-footer-open')
        ? 2
        : stage.classList.contains('is-expanded')
          ? 1
          : 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!touching || event.touches.length !== 1) return;
      touchLastY = event.touches[0].clientY;
      // 阻止移动端原生惯性滚动产生残余动量，确保大力滑动也只切一档、不会直接惯性冲出底栏。
      if (Math.abs(touchStartY - touchLastY) > 6 && event.cancelable) {
        event.preventDefault();
      }
    };
    const onTouchEnd = () => {
      if (!touching) return;
      touching = false;
      const deltaY = touchStartY - touchLastY;
      // 点击或极小抖动（< 12px）交给原生点击处理，不干预滚动。
      if (Math.abs(deltaY) < 12) return;

      let targetStage: 0 | 1 | 2 = touchStartStage;
      if (deltaY >= 36) {
        targetStage = Math.min(2, touchStartStage + 1) as 0 | 1 | 2;
      } else if (deltaY <= -36) {
        targetStage = Math.max(0, touchStartStage - 1) as 0 | 1 | 2;
      }

      lockedTop = getStageTop(targetStage);
      snapLockUntil = performance.now() + 320;
      window.scrollTo({ top: lockedTop, behavior: 'auto' });
      applyStageState(targetStage);
    };

    const resizeObserver = new ResizeObserver(() => {
      measureFooter();
      onScroll();
    });
    if (footer) resizeObserver.observe(footer);
    measureFooter();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    evaluate();
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      if (frame) cancelAnimationFrame(frame);
      document.documentElement.classList.remove('home-nav-glass');
    };
  }, [commitStage]);

  // 深链：地址里带 #features 时直接进展开态。sticky 层里的锚点本身不产生滚动，
  // 所以这里按同样的位置把页面挪到位，分享与刷新都能回到卡片视图。
  useEffect(() => {
    const applyHash = () => {
      if (window.location.hash !== '#features') return;
      const top = cardViewScrollTop(layerRef.current);
      if (top === null) return;
      window.scrollTo({ top, behavior: 'auto' });
      commitStage(true, false);
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, [commitStage]);

  // 点「开始探索」：跳过默认的锚点跳转（sticky 层里锚点滚不动），把页面一次性挪到
  // 展开态该在的位置，地址栏仍留 #features 以便分享/刷新。
  // 这里用瞬时跳转而不是平滑滚动：sticky 层钉在原处，画面上看不出位移，
  // 而平滑滚动会让滚动与镜头推进抢同一条时间线，读起来就是一次抽搐。
  const onExplore = (event: MouseEvent<HTMLAnchorElement>) => {
    // 带修饰键的点击让它按浏览器默认行为走（新标签打开 #features）。
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const top = cardViewScrollTop(layerRef.current);
    if (top === null) return;
    event.preventDefault();
    window.scrollTo({ top, behavior: 'auto' });
    window.history.replaceState(null, '', '#features');
    commitStage(true, false);
    // 焦点跟着视图走：否则键盘用户还停在已经淡出的「开始探索」上。等一帧 ——
    // 卡片区这一帧还带着 inert，立即调用 focus 会被浏览器忽略。
    window.requestAnimationFrame(() => {
      if (expandedRef.current) {
        document.getElementById('features-title')?.focus({ preventScroll: true });
      }
    });
  };

  // 点击探索页空闲区回到首屏主舞台：与 onExplore 对称，瞬时回到顶部并切回收起态，
  // 让 CSS 过渡接管镜头拉回与文案入场，同时清理 #features 锚点。
  const onViewportClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!expandedRef.current) return;
    if (window.getSelection()?.toString()) return;
    const target = event.target as HTMLElement | null;
    if (!target || target.closest('.feature-card, a, button, .home-display, .home-subtitle')) return;

    const active = document.activeElement;
    const shouldRestoreFocus = Boolean(active && document.getElementById('features')?.contains(active));

    window.scrollTo({ top: 0, behavior: 'auto' });
    if (window.location.hash === '#features') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
    commitStage(false, false);

    if (shouldRestoreFocus) {
      window.requestAnimationFrame(() => {
        if (!expandedRef.current) {
          stageRef.current?.querySelector<HTMLElement>('.hero-explore')?.focus({ preventScroll: true });
        }
      });
    }
  };

  return (
    <div
      className={`home-stage${interacted ? ' is-interacted' : ''}${expanded ? ' is-expanded' : ''}${footerVisible ? ' is-footer-open' : ''}${footerAnim ? ' is-footer-anim' : ''}`}
      ref={stageRef}
    >
      <div className="hero-section" id="home">
        <div className="home-stage__viewport" ref={layerRef} onClick={onViewportClick}>
          <HeroLandscape />
          <div className="home-stage__scrim" aria-hidden="true" />

          <div className="home-container home-stage__copy" inert={mounted && expanded}>
            <div className="hero-content">
              <p className="hero-eyebrow">Raricy.com</p>
              <h1 className="hero-title" id="hero-title">聪明山</h1>
              <p className="hero-tagline">我们总将找到答案</p>
              <p className="hero-description">这里是 Raricy.com 的主页面，<br />你可以由此进入站内的大部分页面。</p>
              <a className="hero-explore" href="#features" onClick={onExplore}>开始探索</a>
            </div>
          </div>

          <section className="home-features" id="features" aria-labelledby="features-title" inert={mounted && !expanded}>
            <h2 className="home-display" id="features-title" tabIndex={-1}>探索</h2>
            <p className="home-subtitle">选择你想要前往的区域</p>
            <div
              className="home-grid"
              style={{ '--home-card-count': gamesBlocked ? 3 : 4 } as CSSProperties}
            >
              <div className="home-grid-item">
                <Link className="feature-card card-story" href="/story">
                  <div className="card-body home-text-center">
                    <span className="feature-icon" aria-hidden="true"></span>
                    <h4 className="card-title">故事/小说</h4>
                    <p className="card-text">聪明山故事集，收录站内作者创作的原创小说与互动故事。</p>
                    <span className="home-btn home-btn--outline-primary home-btn--sm">开始阅读</span>
                  </div>
                </Link>
              </div>

              {!gamesBlocked && (
                <div className="home-grid-item">
                  <Link className="feature-card card-game" href="/game">
                    <div className="card-body home-text-center">
                      <span className="feature-icon" aria-hidden="true"></span>
                      <h4 className="card-title">玩具</h4>
                      <p className="card-text">ATÅMAS、卡牌对战、放映厅，还有几处小实验与占卜。</p>
                      <span className="home-btn">打开玩具</span>
                    </div>
                  </Link>
                </div>
              )}

              <div className="home-grid-item">
                <Link className="feature-card card-blog" href={blogHref}>
                  <div className="card-body home-text-center">
                    <span className="feature-icon" aria-hidden="true"></span>
                    <h4 className="card-title">博客/文章</h4>
                    <p className="card-text">这里有一些博客文章和思考分享，涵盖技术、生活、思考等多个方面。</p>
                    <span className="home-btn home-btn--outline-warning home-btn--sm">阅读文章</span>
                  </div>
                </Link>
              </div>

              <div className="home-grid-item">
                <Link className="feature-card card-tool" href="/tool">
                  <div className="card-body home-text-center">
                    <span className="feature-icon" aria-hidden="true"></span>
                    <h4 className="card-title">工具</h4>
                    <p className="card-text">常用小工具合集：Base 编码、Hex 查看等，助你更高效。</p>
                    <span className="home-btn home-btn--outline-info home-btn--sm">打开工具箱</span>
                  </div>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
