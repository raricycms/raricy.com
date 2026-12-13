'use client';

import { useEffect } from 'react';

/**
 * 整页离散鼠标滚轮的轻量阻尼平滑滚动。
 *
 * 【为什么只接管离散滚轮】触控板与触摸屏自带系统级高帧率惯性，强行拦截反而发黏；
 * 因此仅对机械/离散鼠标滚轮做帧率无关的指数阻尼（`1 - exp(-k * dt)`），
 * 并在 `rAF` 中零 `getComputedStyle`、局部滚动容器直接放行原生、连续掉帧时自动熔断退回原生。
 */

const DAMPING_SPEED = 11;
const STOP_THRESHOLD = 0.5;
const SLOW_FRAME_MS = 28;
const SLOW_FRAME_LIMIT = 6;
const DEGRADE_COOLDOWN_MS = 10_000;

const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
]);

function isPageScrollLocked(): boolean {
  const bodyOverflow = document.body?.style.overflow;
  const htmlOverflow = document.documentElement.style.overflow;
  return bodyOverflow === 'hidden' || htmlOverflow === 'hidden';
}

function isLikelyTrackpad(event: WheelEvent): boolean {
  if (event.deltaMode !== 0) return false;
  if (Math.abs(event.deltaX) > 0) return true;
  return !Number.isInteger(event.deltaY) || Math.abs(event.deltaY) < 40;
}

function canLocalContainerScroll(target: EventTarget | null, deltaY: number): boolean {
  let node: Element | null = target instanceof Element ? target : null;
  const root = document.documentElement;
  while (node && node !== root && node !== document.body) {
    if (node.scrollHeight - node.clientHeight > 1) {
      const canMove = deltaY > 0
        ? node.scrollTop + node.clientHeight < node.scrollHeight - 1
        : node.scrollTop > 1;
      if (canMove) {
        if (node.matches('.scroll-port, textarea, pre, [data-native-scroll]')) return true;
        const overflowY = getComputedStyle(node).overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
          return true;
        }
      }
    }
    node = node.parentElement;
  }
  return false;
}

function getMaxScroll(): number {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

export default function SmoothWheelScroll() {
  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    let rafId = 0;
    let lastTime = 0;
    let current = window.scrollY;
    let target = window.scrollY;
    let written = window.scrollY;
    let hasWritten = false;
    let direction = 0;
    let slowFrames = 0;
    let degradedAt = 0;

    const stop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
      hasWritten = false;
      direction = 0;
    };

    const step = (now: number) => {
      if (reduceMotion.matches || isPageScrollLocked()) {
        stop();
        return;
      }

      if (!lastTime) lastTime = now;
      const dtMs = now - lastTime;
      const dt = Math.min(dtMs / 1000, 0.05);
      lastTime = now;

      if (dtMs > SLOW_FRAME_MS) {
        slowFrames += 1;
        if (slowFrames >= SLOW_FRAME_LIMIT) {
          degradedAt = now;
          stop();
          return;
        }
      } else if (slowFrames > 0) {
        slowFrames -= 1;
      }

      const factor = 1 - Math.exp(-DAMPING_SPEED * dt);
      current += (target - current) * factor;

      if (Math.abs(target - current) < STOP_THRESHOLD) {
        window.scrollTo(0, target);
        current = target;
        stop();
        return;
      }

      window.scrollTo(0, current);
      written = window.scrollY;
      hasWritten = true;
      rafId = requestAnimationFrame(step);
    };

    const onWheel = (event: WheelEvent) => {
      if (reduceMotion.matches) return;
      if (event.ctrlKey || event.shiftKey || event.defaultPrevented) return;
      if (isPageScrollLocked()) {
        stop();
        return;
      }

      if (degradedAt > 0) {
        if (performance.now() - degradedAt < DEGRADE_COOLDOWN_MS) return;
        degradedAt = 0;
        slowFrames = 0;
      }

      if (isLikelyTrackpad(event)) {
        stop();
        return;
      }

      if (event.target instanceof Element && event.target.closest('select')) return;

      const unit =
        event.deltaMode === 1
          ? 32
          : event.deltaMode === 2
            ? window.innerHeight
            : 1;
      const delta = event.deltaY * unit;
      if (!delta) return;

      if (canLocalContainerScroll(event.target, delta)) {
        stop();
        return;
      }

      const limit = getMaxScroll();
      if (limit <= 1) return;

      const visibleY = window.scrollY;
      if ((delta > 0 && visibleY >= limit - 0.5) || (delta < 0 && visibleY <= 0.5)) {
        return;
      }

      event.preventDefault();

      const nextDir = Math.sign(delta);
      if (!rafId) {
        current = visibleY;
        target = visibleY;
        hasWritten = false;
      } else if (direction !== 0 && nextDir !== direction) {
        // 反向输入从当前可见位置重新起算，避免被旧目标继续朝原方向拖拽
        current = visibleY;
        target = visibleY;
      }

      direction = nextDir;
      target = Math.max(0, Math.min(limit, target + delta));

      if (!rafId) {
        lastTime = 0;
        rafId = requestAnimationFrame(step);
      }
    };

    const onScroll = () => {
      if (!rafId || !hasWritten) return;
      if (Math.abs(window.scrollY - written) > 3) {
        stop();
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!rafId) return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (SCROLL_KEYS.has(event.key)) stop();
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', stop);

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', stop);
      stop();
    };
  }, []);

  return null;
}
