'use client';

// ─────────────────────────────────────────────────────────────────────────────
// useChatScrollActivity.ts — 讨论区滚动活跃度 → RMD 编译调度信号（React 薄壳）
//
// 把消息列表上的**高速滚动**翻译成 `setChatScrollActive` 的 true / false
// （外部 store 见 ./scroll-activity）：
//   · 只在 scroll 估速超过高速阈值（|v| > 1.8 px/ms，约 1800px/s，即快速甩屏或
//     拖滚动条）时置 true 并重置 120ms 空闲计时；普通慢速滚轮 / 触屏浏览不再
//     一刀切暂停 Worker 派发，让预取带里的历史消息在滚入视口前提前编译落位，
//     避免翻页时看到裸源码闪跳为富文本。
//   · 列表节点更换或 resetKey（切频道）变化时旧基线作废，第一次采样只重建基线、
//     不判速度；
//   · 120ms 内没有新的高速滚动 → 置 false，恢复编译派发。
//
// 【为什么走 document 捕获而不是拿 listRef 挂监听】`.chat-list` 只在选中会话后
// 才渲染（首屏 channels 为空；空态 / 专注模式没有它），用 ref 要么挂不上，要么
// 得常驻 rAF 轮询 `ref.current`。scroll 不冒泡但捕获阶段能收到；按 target 是否
// 落在 `.chat-list` 过滤即可，元素出现 / 消失都不需要重挂。
//
// 【不做什么】不写 React state（滚动事件每帧都来，setState 会把消息列表重渲一遍）；
// 不 preventDefault、不读写 scrollTop —— 滚动本身完全交给浏览器与现有跟随逻辑。
// 模块级 store 跨路由存活，卸载时必须置 false，否则会把下一次进入的编译也压住。
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect } from 'react';
import { setChatScrollActive } from './scroll-activity';

/** 空闲判定：高速滚动停止这么久就恢复编译派发。 */
const IDLE_MS = 120;
/** 高速滚动阈值（px/ms，约 1800px/s，仅快速甩屏/拖拽时暂停派发）。 */
const FAST_SCROLL_VELOCITY = 1.8;
const LIST_CLASS = 'chat-list';

/**
 * 维护聊天页「正在高速滚动」的外部信号。`resetKey`（当前会话 id）变化时重置采样
 * 基线；不产生 React state，列表元素按事件 target 过滤。
 */
export function useChatScrollActivity(resetKey: string | null): void {
  useEffect(() => {
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let active = false;
    /** 上一次 scroll 采样：估速基线；lastTarget 用于识别 hook 内列表节点更换。 */
    let lastTop = 0;
    let lastAt = 0;
    let lastTarget: HTMLElement | null = null;

    const clearIdle = () => {
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    /** 进入「高速滚动中」：只在 false → true 时写 store，其余输入只推迟空闲计时。 */
    const markActive = () => {
      if (!active) {
        active = true;
        setChatScrollActive(true);
      }
      clearIdle();
      idleTimer = setTimeout(() => {
        idleTimer = null;
        active = false;
        setChatScrollActive(false);
      }, IDLE_MS);
    };

    /**
     * 速度估的是相邻两次 scroll 事件之间：只拦截真正的高速甩屏与长距离拖拽，
     * 普通阅读速度翻阅不暂停后台 Worker，确保预取带内消息提前编完、无样式跳变。
     *
     * 列表节点更换（或 resetKey 变化重建 effect）时旧基线不可比：新列表第一次
     * scroll 往往就是贴底 / 恢复位置的大跳变，沿用旧 scrollTop 会被误判成
     * 持续快速滚动。此时只重建基线并跳过本次速度判断。
     */
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.classList.contains(LIST_CLASS)) return;
      const now = performance.now();
      const top = target.scrollTop;
      if (target !== lastTarget) {
        lastTarget = target;
        lastTop = top;
        lastAt = now;
        return;
      }
      const dt = now - lastAt;
      if (dt > 0 && Math.abs(top - lastTop) / dt > FAST_SCROLL_VELOCITY) markActive();
      lastTop = top;
      lastAt = now;
    };

    document.addEventListener('scroll', onScroll, { passive: true, capture: true });

    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      clearIdle();
      setChatScrollActive(false);
    };
  }, [resetKey]);
}