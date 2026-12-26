'use client';

import Link from 'next/link';
import { Suspense, use, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import Avatar from '@/app/components/Avatar';
import { BLOG_SCOPES, type BlogScope } from '@/lib/blog-directory';
import { MOTION_MS } from '@/lib/motion';
import { lockPageScroll } from '@/lib/scroll-lock';

export interface BlogPersonalSummary {
  counts: Record<BlogScope, number>;
  likesReceived: number;
  commentsReceived: number;
  fishReceived: number;
}

export interface BlogPersonalSidebarProps {
  user: { id: string; username: string; frameUrl: string | null } | null;
  /**
   * 侧栏数字的 promise（服务端 getBlogDirectorySummary）。**不 await 它** ——
   * 组件内部用 <Suspense> + use() 只把这组数字挂在边上，外壳与其他内容照常先出。
   *
   * 传 promise 而不是值，是让页面在首帧就能吐出侧栏（外壳、昵称、范围入口），
   * 数字随后流式补上；`null` = 这张卡没有要等的数字（/explore 的访客）。
   *
   * ⚠️ 不要改回「页面 await 后传值」：那会让整页等这组计数（目录页最慢的一段），
   * 首字节被它卡住。
   */
  summary?: Promise<BlogPersonalSummary | null> | null;
  scope?: BlogScope;
  /** 文章范围的链接指向哪个目录页；默认站内目录 `/blog`。 */
  basePath?: string;
  /** 是否显示「我发布的」等文章范围（只有写路径在 /blog 的 core+ 需要）。 */
  showRanges?: boolean;
  /** 是否显示「创建」入口（指向 /blog/upload，core+ 才能用）。 */
  showCreate?: boolean;
}

/**
 * 目录页左侧的信息侧栏。两个列表共用这一副外壳，内容按登录状态分两种：
 *   · 登录用户 —— 头像、昵称、获得统计、五个文章范围、创建入口
 *   · 访客（`user` 为 null）—— 头像位换成通用图标，身份写「未登录」，
 *     正文一句登录后可见的范围说明；统计、个人范围与创建入口都没有，
 *     卡片里也不放按钮（登录入口在顶栏）
 * 几何与交互（桌面 280px 卡片、窄屏悬浮胶囊）两种状态同一套代码承担；
 * 访客的胶囊没有创建钮，只剩一颗头像球；`.blog-personal--guest` 在窄屏整颗隐藏
 * （手机上它会压住内容，登录入口本来就在顶栏）。
 *
 * 「文章范围」与「创建」只对能进站内目录（core+）的人有意义：/explore 复用本卡时
 * 传 showRanges={false} / showCreate={false}，避免链到进不去的 /blog。
 *
 * 统计与范围计数由 `summary` promise 单独流式补上（见 BlogPersonalSidebarProps.summary
 * 与 SidebarCounts 的注释）：外壳、昵称、创建入口不等这组数据。
 */
export default function BlogPersonalSidebar({
  user,
  summary = null,
  scope = 'all',
  basePath = '/blog',
  showRanges = true,
  showCreate = true,
}: BlogPersonalSidebarProps) {
  const [open, setOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [settled, setSettled] = useState(false);
  const [optimisticScope, setOptimisticScope] = useState<BlogScope | null>(null);
  const host = useRef<HTMLElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const panelInner = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const params = useSearchParams();

  useEffect(() => {
    setOptimisticScope(null);
  }, [scope, params]);

  const activeScope = optimisticScope ?? scope;

  // 面板展开高度的唯一来源：内容自然高度（受 max-height 夹住后的值）。
  // 写进 --blog-personal-panel-height 后，外壳高度从收起态的 70px **线性**过渡到
  // 这个值 —— 不用 grid-template-rows 0fr→1fr，因为浏览器把 fr 内插成
  // 「进度²」的高度，而头像的 top/left 是按进度线性走的，两者一叠头像就成了折线。
  // 测的是 __inner 的盒子（panel 收起时高度固定 70、内容溢出，但 inner 自身仍是
  // 内容高度），所以收起态也能测。
  //
  // ⚠️ 必须在**加上 .is-open 之前**把变量写好（挂载时量一次，点开关时再量一次）。
  // 等展开后的 layout effect 才写就已经晚了：那时 .is-open 的
  // `height: var(--…, auto)` 先落到 auto（内容高度），px→auto 不可插值，外壳高度
  // 第一帧就跳到位 —— 头像的 top/left 还在动、外壳却已到终点，轨迹自然不是直线。
  const measurePanel = useCallback(() => {
    const inner = panelInner.current;
    const shellElement = shell.current;
    if (!inner || !shellElement) return;
    shellElement.style.setProperty('--blog-personal-panel-height', `${inner.getBoundingClientRect().height}px`);
  }, []);

  useLayoutEffect(() => { measurePanel(); }, [measurePanel, narrow]);

  useEffect(() => {
    window.addEventListener('resize', measurePanel);
    return () => window.removeEventListener('resize', measurePanel);
  }, [measurePanel]);

  useLayoutEffect(() => {
    setSettled(false);
    if (!open) return;
    measurePanel();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setSettled(true); return; }
    // 面板过渡与这里必须同一时长：早一帧置 settled 会让内部滚动条在面板还在动时可用。
    const timer = window.setTimeout(() => setSettled(true), MOTION_MS);
    return () => window.clearTimeout(timer);
  }, [open, measurePanel]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 992px)');
    const update = () => { setNarrow(media.matches); setOpen(false); };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  // 窄屏展开时锁住 body 滚动。两条漏路都要堵：蒙版只有 touch-action: none，拦得住触摸
  // 手势却拦不住鼠标滚轮；而面板自己真正可滚时，滚到尽头还会把余量转交给后面那一页
  // （滚动链，SCSS 的 overscroll-behavior: contain 管这一半）。实测（390×844）：不锁时
  // 展开后把滚轮停在面板上，window.scrollY 从 0 直接被带到 105。
  // 锁法见 lib/scroll-lock：按引用计数锁住 body 的 overflow，不量滚动条宽度
  // （桌面端的原生滚动条已经换成自绘的，锁与放都不改变布局宽度）。
  // 收起 / 卸载（含链接导航）都走 cleanup 还原，别只在收起按钮里写。
  useEffect(() => {
    if (!open || !narrow) return;
    return lockPageScroll();
  }, [open, narrow]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && open) {
        setOpen(false);
        toggle.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  function scopeHref(next: BlogScope) {
    const p = new URLSearchParams(params.toString());
    if (next === 'all') p.delete('scope');
    else p.set('scope', next);
    p.delete('page');
    return p.size ? `${basePath}?${p}` : basePath;
  }

  /** 点范围链接即 0ms 乐观高亮并收起窄屏面板（桌面没有展开态，setOpen 无害）。 */
  const handleRangeClick = (next: BlogScope) => {
    setOptimisticScope(next);
    setOpen(false);
  };

  const toggleLabel = user
    ? (open ? '收起我的博客' : '展开我的博客')
    : (open ? '收起访客信息' : '展开访客信息');

  return (
    <aside
      ref={host}
      className={`blog-personal${user ? '' : ' blog-personal--guest'}${showCreate ? '' : ' blog-personal--no-create'}${open ? ' is-open' : ''}${open && settled ? ' is-settled' : ''}`}
      aria-label={user ? '我的博客' : '访客信息'}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {/* 窄屏展开时的全屏暗色蒙版：点它收起（与 ESC、点外部同义）。
          颜色跟站内模态遮罩统一（0.5 黑），样式见 _directory.scss 的 __backdrop。
          层级刻意留在固定顶栏之下 —— 顶栏照常亮着，不参与变暗。
          它挂在 aside 里面而不是 portal：移动端 aside 本身就是 fixed，蒙版跟着一起
          显隐即可 —— 代价是文档上那个「点外部收起」的监听判不出它（它就在 aside 内），
          所以这里自己接点击。
          ⚠️ 收起必须挂 onClick，**不能**挂 onPointerDown：按下那一刻就收起的话，蒙版
          立刻 pointer-events: none，这次手势松手后生成的那一下 click 就直接落到它下面
          那张博客卡上 —— 面板收了、人也被带进了 /blog/<id>（Chromium 与 WebKit 都如此）。
          挂在 click 上时 pointerdown / pointerup / click 都发生在蒙版自己身上，点击不穿透；
          代价是「按住不放再拖开」不会收起，但那本来也不该算一次点击。 */}
      <div
        className="blog-personal__backdrop"
        aria-hidden="true"
        onClick={() => setOpen(false)}
      />
      <div className="blog-personal__shell" ref={shell}>
        {user ? (
          <Link
            className="blog-personal__avatar"
            href={`/u/${user.id}`}
            aria-label={`${user.username}的主页`}
            tabIndex={narrow && !open ? -1 : undefined}
            aria-hidden={narrow && !open}
          >
            <Avatar userId={user.id} frameUrl={user.frameUrl} alt="" />
          </Link>
        ) : (
          /* 访客没有头像，也没有主页可去：同一格放通用人像图标，不套链接。 */
          <span className="blog-personal__avatar blog-personal__avatar--guest">
            <span className="icon icon-person-circle" aria-hidden="true" />
          </span>
        )}
        <button
          ref={toggle}
          type="button"
          className="blog-personal__toggle"
          aria-label={toggleLabel}
          aria-expanded={open}
          aria-controls="blog-personal-panel"
          onClick={() => { measurePanel(); setOpen((value) => !value); }}
        >
          <X aria-hidden="true" />
        </button>
        <div className="blog-personal__panel" id="blog-personal-panel" inert={narrow && !open}>
          <div className="blog-personal__inner" ref={panelInner}>
            {user ? (
              <>
                <Link className="blog-personal__identity" href={`/u/${user.id}`}>
                  <span>{user.username}</span>
                </Link>
                {/* 只把「统计 + 范围计数」挂起：昵称、外壳、创建入口都已在上方，数字
                    未到时用占位条顶着（见文件和 SidebarCounts 的注释）。 */}
                {summary ? (
                  <Suspense
                    fallback={
                      <SidebarCounts summary={null} loading showRanges={showRanges} scope={activeScope} scopeHref={scopeHref} onNavigate={handleRangeClick} />
                    }
                  >
                    <SidebarCountsAsync summary={summary} showRanges={showRanges} scope={activeScope} scopeHref={scopeHref} onNavigate={handleRangeClick} />
                  </Suspense>
                ) : (
                  <SidebarCounts summary={null} loading={false} showRanges={showRanges} scope={activeScope} scopeHref={scopeHref} onNavigate={handleRangeClick} />
                )}
              </>
            ) : (
              /* 访客没有身份可链、没有统计、也没有个人范围：这张卡只报「未登录」和一句
                 登录后可见的范围说明。登录入口留给顶栏，卡片里不放按钮。 */
              <>
                <span className="blog-personal__identity"><span>未登录</span></span>
                <p className="blog-personal__note">登录后可查看「我发布的」「我赞过的」等文章范围。</p>
              </>
            )}
            {/* 绝对定位的「创建」占位：桌面不占位（CSS 里 display:none），窄屏展开时
                在面板内容下方空出按钮那一格，见 _directory.scss 的 __create-space 说明。
                访客没有那颗按钮，就不会留这一格。 */}
            {user && showCreate && <span className="blog-personal__create-space" aria-hidden="true" />}
          </div>
        </div>
        {/*
          「创建」同时是窄屏胶囊里的圆形加号：同一个链接只换形态，不另建一个按钮。
          收起时它是加号（点一下直达 /blog/upload），展开时它长成面板底部的创建按钮 ——
          尺寸 / 底色 / 文案都由 CSS 在 `.is-open` 下过渡（见 _directory.scss）。
          ⚠️ 它必须在 `.blog-personal__panel` **外面**：面板收起时整块 0 高，放进去
          加号会跟着被裁掉；而它是收起态唯一的创建入口。

          访客没有这一格：卡片里不放按钮，收起态的胶囊只剩一颗头像球
          （几何见 _directory.scss 的 `.blog-personal--guest`）。
        */}
        {user && showCreate && (
          <Link href="/blog/upload" className="upload-button blog-personal__create">
            <span className="icon icon-add" aria-hidden="true" />
            <span className="blog-personal__create-label">创建</span>
          </Link>
        )}
      </div>
    </aside>
  );
}

/**
 * 「统计 + 五个范围计数」这一块。fallback（loading）与真值共用它，结构完全一致 ——
 * 换入时行高和对齐不跳；数量位由 SidebarValue 决定画占位条还是数字。
 *
 * ⚠️ boundary 必须落在这里、**不能**包住整个 aside：外壳 `overflow-y: auto`，
 * Scrollbars 会在首个 effect 里给它加 `.scroll-port` / 注入滑块。若整个 aside 还在
 * 未水合的 Suspense 边界里，那次 DOM 注入就会与随后水合的 className 冲突
 * （hydration mismatch，整张卡被客户端重画）。只挂数字这一小块就不碰外壳。
 */
function SidebarCounts({
  summary,
  loading,
  showRanges,
  scope,
  scopeHref,
  onNavigate,
}: {
  summary: BlogPersonalSummary | null;
  loading: boolean;
  showRanges: boolean;
  scope: BlogScope;
  scopeHref: (next: BlogScope) => string;
  onNavigate: (next: BlogScope) => void;
}) {
  return (
    <>
      <dl className="blog-personal__stats" aria-busy={loading || undefined}>
        <div className="blog-likes" title="获赞"><dt><span className="icon icon-heart-fill" aria-hidden="true" /><span className="visually-hidden">获赞</span></dt><dd className="numeric"><SidebarValue loading={loading}>+{summary?.likesReceived ?? 0}</SidebarValue></dd></div>
        <div className="blog-comments" title="收到评论"><dt><span className="icon icon-chat-dots_new" aria-hidden="true" /><span className="visually-hidden">收到评论</span></dt><dd className="numeric"><SidebarValue loading={loading}>+{summary?.commentsReceived ?? 0}</SidebarValue></dd></div>
        <div className="blog-fish" title="收获鱼干"><dt><span className="icon icon-fish" aria-hidden="true" /><span className="visually-hidden">收获鱼干</span></dt><dd className="numeric"><SidebarValue loading={loading}>+{summary?.fishReceived ?? 0}</SidebarValue></dd></div>
      </dl>
      {showRanges && (
        <nav className="blog-personal__ranges" aria-label="文章范围" aria-busy={loading || undefined}>
          {BLOG_SCOPES.map((item) => (
            <Link
              key={item.value}
              href={scopeHref(item.value)}
              className={`blog-personal__range${scope === item.value ? ' is-active' : ''}`}
              aria-current={scope === item.value ? 'page' : undefined}
              onClick={() => onNavigate(item.value)}
              scroll={false}
              prefetch={false}
            >
              <span className={`icon ${item.icon}`} aria-hidden="true" />
              <span>{item.label}</span>
              <span className="numeric"><SidebarValue loading={loading}>{summary?.counts[item.value] ?? 0}</SidebarValue></span>
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

/** 数字的读取口：use() 挂起在这一个边界里，其余侧栏内容不受影响。 */
function SidebarCountsAsync({
  summary,
  ...rest
}: {
  summary: Promise<BlogPersonalSummary | null>;
  showRanges: boolean;
  scope: BlogScope;
  scopeHref: (next: BlogScope) => string;
  onNavigate: (next: BlogScope) => void;
}) {
  return <SidebarCounts {...rest} loading={false} summary={use(summary)} />;
}

/**
 * 数字位的等待态。loading 时换成一条脉冲占位，**不写 0**（0 会被读成真实值），
 * 否则原样渲染数值。两种状态共用同一个 <dd>/<span>，尺寸由 _directory.scss 的
 * `.blog-personal__pending` 定 —— 换入时行高与对齐不跳。
 */
function SidebarValue({ loading, children }: { loading: boolean; children: ReactNode }) {
  return loading ? (
    <span className="blog-skeleton-line blog-personal__pending" aria-hidden="true" />
  ) : (
    <>{children}</>
  );
}
