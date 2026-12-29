'use client';

// ─────────────────────────────────────────────────────────────────────────────
// useChatMenu.ts — 三个讨论菜单（头像 / 会话行 / 消息）共用的收起与键盘行为
//
// 【为什么抽出来】ChatMessageMenu 早就有一套完整的菜单语义（Esc / 方向键 / Home /
// End / Tab 收起 / 焦点归还 / 外部点击 / 滚动缩放收起），而 AvatarMenu 与
// ChatChannelMenu 只有 Esc —— 同一套 `.chat-menu` 皮肤、同一个 role="menu"，
// 键盘用户却只有三分之一的菜单能用。把行为收成一份，新菜单默认就是可达的。
//
// 【焦点纪律】
//   · 指针打开（右键 / 点击）不抢焦点：否则浏览器会给第一项画 :focus-visible 蓝框，
//     看起来像已经替用户选中了它；键盘打开才把焦点移到第一项。
//   · 关闭时只在焦点还在菜单里（或落在 body）时归还给触发控件 —— 菜单项点了「回复」
//     之类会把焦点交给输入框，那时不能再抢回去。
//   · Tab 先归还焦点再关，浏览器默认的 Tab 接着走页面焦点顺序。
//   · 菜单首帧是 visibility:hidden（量完尺寸才显示），隐藏元素不可聚焦，所以
//     `ready`（定位完成）之后才做首次聚焦。
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/** 移动端/触屏底部动作表断点：≤768px 或由触屏长按/点击触发时切换为 Bottom Sheet。 */
export const CHAT_SHEET_MAX_WIDTH = 768;

export function isChatSheetViewport(fromTouch?: boolean): boolean {
  if (fromTouch) return true;
  if (typeof window === 'undefined') return false;
  if (window.innerWidth > 0 && window.innerWidth <= CHAT_SHEET_MAX_WIDTH) return true;
  return typeof window.matchMedia === 'function' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/**
 * 底部动作表下拉关闭手势（纯 DOM transform 操控，60/120fps 零重渲染）。
 * 下拉超过 64px 或快速下甩（vy > 0.45 px/ms）即触发关闭，否则回弹归位。
 */
export function useSheetDragDismiss(
  sheetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onClose: () => void
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const el = sheetRef.current;
    if (!enabled || !el) return;
    let active = false;
    let startY = 0;
    let startX = 0;
    let lastY = 0;
    let lastT = 0;
    let vy = 0;
    let locked = false;

    const reset = () => {
      active = false;
      locked = false;
      el.style.transition = '';
      el.style.transform = '';
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      active = true;
      locked = false;
      startY = t.clientY;
      startX = t.clientX;
      lastY = t.clientY;
      lastT = performance.now();
      vy = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dy = t.clientY - startY;
      const dx = t.clientX - startX;
      if (!locked) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
          active = false;
          return;
        }
        if (dy > 8) {
          locked = true;
          el.style.transition = 'none';
        } else {
          return;
        }
      }
      if (dy <= 0) {
        el.style.transform = 'translate3d(0, 0, 0)';
        return;
      }
      if (e.cancelable) e.preventDefault();
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      vy = (t.clientY - lastY) / dt;
      lastY = t.clientY;
      lastT = now;
      el.style.transform = `translate3d(0, ${Math.round(dy)}px, 0)`;
    };

    const onTouchEnd = () => {
      if (!active) return;
      const dy = lastY - startY;
      const shouldClose = locked && (dy > 64 || vy > 0.45);
      reset();
      if (shouldClose) onCloseRef.current();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      reset();
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', reset);
    };
  }, [sheetRef, enabled]);
}

export interface MenuCornerSpec {
  /** 按钮矩形锚点（点「⋯」或头像） */
  rect?: DOMRect;
  /** 右键 / 长按视口指针坐标 */
  x?: number;
  y?: number;
  /** rect 锚点是否右对齐（例如我方头像在右侧） */
  alignRight?: boolean;
  /** 菜单与锚点的间距 */
  gap: number;
  /** 菜单与视口边缘最小留白 */
  pad: number;
  /** 是否走移动端底部动作表模式（跳过坐标测量与 36×36 锚角计算） */
  sheet?: boolean;
}

export interface MenuCornerLayout {
  w: number;
  h: number;
  edgeX: 'left' | 'right';
  edgeY: 'top' | 'bottom';
  posX: number;
  posY: number;
}

/**
 * 零 `scale()` 精确锚角原地展开（桌面） / 底部动作表（移动触屏）：
 * - 桌面端首帧读取 `.chat-menu__inner` 的自然宽高 `(w, h)`，自动判定四象限贴角边，
 *   由该角沿宽/高双轴顺滑展开至 `W×H`（`720ms`），文字与图标始终保持 1:1 清晰不缩放。
 * - 移动端（`spec.sheet`）直接贴底展开为 Bottom Sheet，避免手指遮挡与窄屏边缘挤压。
 */
export function useMenuCornerLayout(
  menuRef: RefObject<HTMLElement | null>,
  innerRef: RefObject<HTMLElement | null>,
  spec: MenuCornerSpec,
  depKey: unknown
): {
  layout: MenuCornerLayout | null;
  open: boolean;
  isSheet: boolean;
  classNameSuffix: string;
  shellStyle: CSSProperties;
} {
  const isSheet = spec.sheet === true;
  const [layout, setLayout] = useState<MenuCornerLayout | null>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (isSheet) {
      setLayout({ w: 0, h: 0, edgeX: 'left', edgeY: 'bottom', posX: 0, posY: 0 });
      setOpen(reduced);
      return;
    }

    const inner = innerRef.current;
    if (!inner) return;
    const w = Math.ceil(inner.offsetWidth);
    const h = Math.ceil(inner.offsetHeight);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { rect, x, y, alignRight = false, gap, pad } = spec;

    let left: number;
    let top: number;
    let edgeX: 'left' | 'right' = 'left';
    let edgeY: 'top' | 'bottom' = 'top';

    if (rect) {
      top = rect.bottom + gap;
      if (top + h > vh - pad) {
        top = Math.max(pad, rect.top - gap - h);
        edgeY = 'bottom';
      }
      if (alignRight) {
        left = rect.right - w;
        edgeX = 'right';
        if (left < pad) {
          left = pad;
          edgeX = 'left';
        }
      } else {
        left = rect.left;
        if (left + w > vw - pad) {
          left = Math.max(pad, rect.right - w);
          edgeX = 'right';
        }
      }
    } else {
      const px = x ?? pad;
      const py = y ?? pad;
      left = px + gap;
      if (left + w > vw - pad) {
        left = Math.max(pad, px - gap - w);
        edgeX = 'right';
      }
      top = py + gap;
      if (top + h > vh - pad) {
        top = Math.max(pad, py - gap - h);
        edgeY = 'bottom';
      }
    }

    left = Math.min(Math.max(pad, left), Math.max(pad, vw - w - pad));
    top = Math.min(Math.max(pad, top), Math.max(pad, vh - h - pad));

    const posX = edgeX === 'left' ? left : Math.max(pad, vw - (left + w));
    const posY = edgeY === 'top' ? top : Math.max(pad, vh - (top + h));

    setLayout({ w, h, edgeX, edgeY, posX, posY });
    setOpen(reduced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey, isSheet]);

  useEffect(() => {
    if (!layout || open) return;
    if (menuRef.current) {
      void menuRef.current.offsetWidth;
    }
    setOpen(true);
  }, [layout, open, menuRef]);

  const classNameSuffix = isSheet
    ? ` chat-menu--sheet${open ? ' is-open' : ''}`
    : layout
      ? ` chat-menu--${layout.edgeX} chat-menu--${layout.edgeY} is-seeded${open ? ' is-open' : ''}`
      : '';

  const shellStyle: CSSProperties = isSheet
    ? {}
    : layout
      ? ({
          visibility: 'visible',
          ...(layout.edgeX === 'left' ? { left: layout.posX } : { right: layout.posX }),
          ...(layout.edgeY === 'top' ? { top: layout.posY } : { bottom: layout.posY }),
          '--menu-w': `${layout.w}px`,
          '--menu-h': `${layout.h}px`,
        } as CSSProperties & Record<string, string | number>)
      : { visibility: 'hidden' };

  return { layout, open, isSheet, classNameSuffix, shellStyle };
}

export interface ChatMenuBehaviorOptions {
  /** 菜单根元素 */
  menuRef: RefObject<HTMLElement | null>;
  /** 触发控件：关闭后焦点归还给它（消息菜单通常没有常驻入口，可不传） */
  trigger?: HTMLElement | null;
  /** 是否键盘打开（默认 true；指针打开传 false，不抢焦点） */
  fromKeyboard?: boolean;
  /** 是否为底部动作表模式（动作表不因背后列表微滚而闪关，由遮罩/下滑/Esc关闭） */
  isSheet?: boolean;
  /** 定位完成（首帧隐藏期间不可聚焦） */
  ready: boolean;
  onClose: () => void;
}

export function useChatMenuBehavior({
  menuRef,
  trigger,
  fromKeyboard = true,
  isSheet = false,
  ready,
  onClose,
}: ChatMenuBehaviorOptions): void {
  // 键盘打开：焦点进菜单第一项，方向键随即可用
  useEffect(() => {
    if (!ready || !fromKeyboard) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [ready, fromKeyboard, menuRef]);

  // 关闭（卸载）时归还焦点
  useEffect(() => {
    const menu = menuRef.current;
    return () => {
      if (menu?.contains(document.activeElement) || document.activeElement === document.body) {
        trigger?.focus({ preventScroll: true });
      }
    };
  }, [menuRef, trigger]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (!isSheet && trigger?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const menu = menuRef.current;
      if (!menu?.contains(document.activeElement)) return;
      const items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      const index = items.indexOf(document.activeElement as HTMLElement);
      let next: number;
      if (e.key === 'ArrowDown') next = (index + 1) % items.length;
      else if (e.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = items.length - 1;
      else if (e.key === 'Tab') {
        trigger?.focus({ preventScroll: true });
        onClose();
        return;
      } else return;
      e.preventDefault();
      items[next]?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    if (!isSheet) {
      window.addEventListener('scroll', onClose, true);
      window.addEventListener('resize', onClose);
    }
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      if (!isSheet) {
        window.removeEventListener('scroll', onClose, true);
        window.removeEventListener('resize', onClose);
      }
    };
  }, [menuRef, trigger, isSheet, onClose]);
}
