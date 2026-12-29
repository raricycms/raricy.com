// @vitest-environment jsdom
// ─────────────────────────────────────────────────────────────────────────────
// chat-message-menu.test.ts —— 更多按钮 / 桌面右键 / 触屏长按、单击详情、菜单项与键盘焦点。
//
// 【环境】照 chat-message-dom.test.ts：不用 @testing-library（本仓没有这个依赖），
// createRoot + act 直接驱动；jsdom 不排版，几何由 e2e 负责。
// ─────────────────────────────────────────────────────────────────────────────

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ChatMessageItem from '@/app/chat/ChatMessageItem';
import ChatMessageMenu from '@/app/chat/ChatMessageMenu';
import { FEEDBACK_MS } from '@/lib/motion';
import type { ChatMessageDTO } from '@/lib/chat-shared';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function dto(patch: Partial<ChatMessageDTO> = {}): ChatMessageDTO {
  return {
    id: 1,
    channel_id: 'c1',
    author: { id: 'u1', username: '小明', avatar_url: '/api/avatar/u1', frame_url: null, bubble_key: null, is_admin: false },
    content: '一条消息',
    image: null,
    image_missing: false,
    blog: null,
    blog_missing: false,
    pat: null,
    reply: null,
    is_deleted: false,
    created_at: '2026-09-23T12:00:00.000Z',
    ...patch,
  };
}

/** jsdom 不保证有 PointerEvent；没有就退化成 MouseEvent + 手动补 pointerType。 */
function pointerEvent(
  type: string,
  init: { clientX?: number; clientY?: number; pointerType?: string; button?: number }
): Event {
  const base = {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
  };
  let ev: Event;
  if (typeof PointerEvent === 'function') {
    ev = new PointerEvent(type, { ...base, pointerType: init.pointerType ?? 'touch' });
  } else {
    ev = new MouseEvent(type, base);
    Object.defineProperty(ev, 'pointerType', { value: init.pointerType ?? 'touch' });
  }
  return ev;
}

function fire(el: Element, ev: Event): Event {
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

async function mount(el: Parameters<Root['render']>[0]): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  containers.push(container);
  await act(async () => {
    root.render(el);
  });
  return container;
}

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  for (const c of containers.splice(0)) c.remove();
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

/** 挂一条消息，返回根节点与几个 spy。 */
async function mountMessage(
  msg: ChatMessageDTO,
  opts: {
    canDelete?: boolean;
    canSave?: boolean;
    isMine?: boolean;
    onImageClick?: () => void;
    onSwipeReply?: (m: ChatMessageDTO) => void;
    onSurfaceTap?: () => void;
  } = {}
) {
  const onOpenMenu = vi.fn();
  const onOpenDetail = vi.fn();
  const onImageClick = opts.onImageClick ?? vi.fn();
  const onSwipeReply = opts.onSwipeReply ?? vi.fn();
  const onSurfaceTap = opts.onSurfaceTap ?? vi.fn();
  const container = await mount(
    createElement(ChatMessageItem, {
      msg,
      isMine: opts.isMine ?? true,
      canDelete: opts.canDelete ?? true,
      currentUserId: 'u1',
      currentUsername: '小明',
      canSave: opts.canSave ?? false,
      onOpenMenu,
      onOpenDetail,
      onSwipeReply,
      onSurfaceTap,
      onAvatarClick: () => {},
      onJumpToReply: () => {},
      onImageClick,
    })
  );
  const row = container.querySelector<HTMLElement>('.chat-msg, .chat-pat')!;
  return { row, onOpenMenu, onOpenDetail, onImageClick, onSwipeReply, onSurfaceTap };
}

describe('消息操作入口（右键 / 长按）与详情', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('右键：落点坐标原样交给菜单，并吃掉浏览器原生菜单', async () => {
    const { row, onOpenMenu } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    const ev = fire(content, new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    expect(onOpenMenu.mock.calls[0][1]).toMatchObject({ x: 120, y: 80, fromKeyboard: false });
    expect(ev.defaultPrevented, '不 preventDefault 的话原生菜单会盖在自定义菜单上').toBe(true);
  });

  it('键盘菜单键（没有指针坐标）→ 贴着消息左上角开，坐标不能是 (0,0)', async () => {
    const { row, onOpenMenu } = await mountMessage(dto());
    fire(row, new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    expect(onOpenMenu.mock.calls[0][1]).toMatchObject({ x: 12, y: 12, fromKeyboard: true });
  });

  it('消息上没有常驻的更多按钮（入口只有右键 / 长按）', async () => {
    const { row } = await mountMessage(dto());
    expect(row.querySelector('.chat-msg__more')).toBeNull();
    expect(row.querySelector('[aria-label="消息操作"]')).toBeNull();
  });

  it('触屏长按 → 打开底部动作表菜单，且不产生浏览器选区', async () => {
    const { row, onOpenMenu, onOpenDetail } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    fire(content, pointerEvent('pointerdown', { clientX: 30, clientY: 40, pointerType: 'touch' }));
    expect(row.classList.contains('chat-msg--pressed'), '按下时要有按压反馈').toBe(true);
    act(() => vi.advanceTimersByTime(400));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    expect(onOpenMenu.mock.calls[0][1]).toMatchObject({ x: 30, y: 40, fromKeyboard: false, fromTouch: true });
    expect(row.classList.contains('chat-msg--pressed'), '长按已转为菜单，反馈要撤掉').toBe(false);
    fire(content, pointerEvent('pointerup', { clientX: 30, clientY: 40, pointerType: 'touch' }));
    fire(content, new MouseEvent('click', { bubbles: true }));
    expect(onOpenDetail).not.toHaveBeenCalled();
    expect(window.getSelection()!.toString()).toBe('');
  });

  it('触屏轻点正文：收起浮层/键盘，不误弹消息详情', async () => {
    const { row, onOpenDetail, onSurfaceTap } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    fire(content, pointerEvent('pointerdown', { clientX: 40, clientY: 40, pointerType: 'touch' }));
    fire(content, pointerEvent('pointerup', { clientX: 40, clientY: 40, pointerType: 'touch' }));
    fire(content, new MouseEvent('click', { bubbles: true, clientX: 40, clientY: 40 }));
    expect(onOpenDetail).not.toHaveBeenCalled();
    expect(onSurfaceTap).toHaveBeenCalledTimes(1);
  });

  it('触屏水平滑动气泡过阈值 → 触发快速回复（他人右滑 / 自己左滑）', async () => {
    const { row: mineRow, onSwipeReply: onMineSwipe } = await mountMessage(dto(), { isMine: true });
    const mineContent = mineRow.querySelector('.chat-msg__content')!;
    fire(mineContent, pointerEvent('pointerdown', { clientX: 200, clientY: 80, pointerType: 'touch' }));
    fire(mineContent, pointerEvent('pointermove', { clientX: 180, clientY: 81, pointerType: 'touch' }));
    fire(mineContent, pointerEvent('pointermove', { clientX: 130, clientY: 82, pointerType: 'touch' }));
    expect(mineRow.classList.contains('chat-msg--swiping')).toBe(true);
    fire(mineContent, pointerEvent('pointerup', { clientX: 130, clientY: 82, pointerType: 'touch' }));
    expect(mineRow.classList.contains('chat-msg--swiping')).toBe(false);
    expect(onMineSwipe).toHaveBeenCalledTimes(1);

    const { row: otherRow, onSwipeReply: onOtherSwipe } = await mountMessage(dto({ id: 2 }), { isMine: false });
    const otherContent = otherRow.querySelector('.chat-msg__content')!;
    fire(otherContent, pointerEvent('pointerdown', { clientX: 80, clientY: 80, pointerType: 'touch' }));
    fire(otherContent, pointerEvent('pointermove', { clientX: 100, clientY: 81, pointerType: 'touch' }));
    fire(otherContent, pointerEvent('pointermove', { clientX: 150, clientY: 82, pointerType: 'touch' }));
    fire(otherContent, pointerEvent('pointerup', { clientX: 150, clientY: 82, pointerType: 'touch' }));
    expect(onOtherSwipe).toHaveBeenCalledTimes(1);
  });

  it('触屏滑动超过容差 → 取消按压反馈与长按计时', async () => {
    const { row, onOpenMenu } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    fire(content, pointerEvent('pointerdown', { clientX: 30, clientY: 40, pointerType: 'touch' }));
    fire(content, pointerEvent('pointermove', { clientX: 30, clientY: 90, pointerType: 'touch' }));
    expect(row.classList.contains('chat-msg--pressed')).toBe(false);
    act(() => vi.advanceTimersByTime(1000));
    expect(onOpenMenu).not.toHaveBeenCalled();
  });

  it('触屏 contextmenu 一律吃掉：长按面板由我们接管', async () => {
    const { row, onOpenMenu } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    const ev = fire(content, pointerEvent('contextmenu', { clientX: 30, clientY: 40, pointerType: 'touch' }));
    expect(ev.defaultPrevented).toBe(true);
    expect(onOpenMenu).not.toHaveBeenCalled();
  });

  it('行内空白（消息行被拉宽出来的那片）不响应按下与右键', async () => {
    const { row, onOpenMenu } = await mountMessage(dto());
    // 直接落在行根上 = 短消息右侧的空白区域
    fire(row, pointerEvent('pointerdown', { clientX: 500, clientY: 40, pointerType: 'touch' }));
    expect(row.classList.contains('chat-msg--pressed'), '空白处不该有按下反馈').toBe(false);
    act(() => vi.advanceTimersByTime(600));
    expect(onOpenMenu).not.toHaveBeenCalled();

    const ev = fire(
      row,
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 500, clientY: 40 })
    );
    expect(onOpenMenu).not.toHaveBeenCalled();
    expect(ev.defaultPrevented, '空白处应把原生菜单让给浏览器').toBe(false);
  });

  it('没有可做的动作（别人的已删消息）→ 触屏 contextmenu 仍放行', async () => {
    const { row } = await mountMessage(dto({ is_deleted: true, content: '[消息已删除]' }), {
      canDelete: false,
      isMine: false,
    });
    const ev = fire(row, pointerEvent('contextmenu', { clientX: 10, clientY: 10, pointerType: 'touch' }));
    expect(ev.defaultPrevented).toBe(false);
  });

  it('单击正文 → 打开消息详情，不打开菜单', async () => {
    const { row, onOpenMenu, onOpenDetail } = await mountMessage(dto());
    fire(row.querySelector('.chat-msg__content')!, new MouseEvent('click', { bubbles: true }));
    expect(onOpenDetail).toHaveBeenCalledTimes(1);
    expect(onOpenMenu).not.toHaveBeenCalled();
  });

  it('有文字选区时单击不开详情（拖选结束的收尾 click）', async () => {
    const { row, onOpenDetail } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    const range = document.createRange();
    range.selectNodeContents(content);
    window.getSelection()!.addRange(range);
    fire(content, new MouseEvent('click', { bubbles: true }));
    expect(onOpenDetail).not.toHaveBeenCalled();
  });

  it('鼠标按下后拖动再松手（拖选）→ 不开详情', async () => {
    const { row, onOpenDetail } = await mountMessage(dto());
    const content = row.querySelector('.chat-msg__content')!;
    fire(content, pointerEvent('pointerdown', { clientX: 30, clientY: 40, pointerType: 'mouse' }));
    fire(content, pointerEvent('pointerup', { clientX: 90, clientY: 40, pointerType: 'mouse' }));
    fire(content, new MouseEvent('click', { bubbles: true, clientX: 90, clientY: 40 }));
    expect(onOpenDetail).not.toHaveBeenCalled();
  });

  it('拍一拍同样可以长按打开操作菜单', async () => {
    const { row, onOpenMenu } = await mountMessage(
      dto({ pat: { target_id: 'u2', target_name: '小红' } })
    );
    fire(row.querySelector('.chat-pat__text')!, pointerEvent('pointerdown', { clientX: 20, clientY: 20, pointerType: 'touch' }));
    act(() => vi.advanceTimersByTime(600));
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
    expect(row.querySelector('.chat-msg__more')).toBeNull();
  });

  it('没有可做的动作（别人的已删消息）→ 不拦原生右键菜单', async () => {
    const { row, onOpenMenu } = await mountMessage(dto({ is_deleted: true, content: '[消息已删除]' }), {
      canDelete: false,
      isMine: false,
    });
    const ev = fire(row, new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    expect(onOpenMenu).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
  });

  it('图片点击照常放大且不打开详情 / 菜单', async () => {
    const onImageClick = vi.fn();
    const { row, onOpenMenu, onOpenDetail } = await mountMessage(
      dto({ image: { id: 'i1', url: '/api/images/i1', mime_type: 'image/png' } }),
      { onImageClick }
    );
    const img = row.querySelector<HTMLElement>('.chat-msg__image')!;
    fire(img, new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onImageClick).toHaveBeenCalledTimes(1);
    expect(onOpenDetail).not.toHaveBeenCalled();
    expect(onOpenMenu).not.toHaveBeenCalled();
  });
});

describe('菜单项：按消息语境组合', () => {
  async function mountMenu(overrides: Partial<Parameters<typeof ChatMessageMenu>[0]> = {}) {
    const onClose = vi.fn();
    const onToggleSave = vi.fn();
    const onReply = vi.fn();
    const onCopy = vi.fn();
    const onDelete = vi.fn();
    await mount(
      createElement(ChatMessageMenu, {
        msg: dto(),
        anchor: { x: 40, y: 40 },
        saved: false,
        canSave: false,
        canReply: true,
        canCopy: true,
        canDelete: true,
        onToggleSave,
        onReply,
        onCopy,
        onDelete,
        onClose,
        ...overrides,
      })
    );
    const items = () =>
      [...document.querySelectorAll('.chat-menu [role="menuitem"]')].map((n) => n.textContent);
    return { onClose, onToggleSave, onReply, onCopy, onDelete, items };
  }

  it('私聊自己发的消息：回复 / 复制 / 保存 / 删除', async () => {
    const { items } = await mountMenu({ canSave: true });
    expect(items()).toEqual(['回复', '复制', '保存', '删除']);
    expect(document.querySelectorAll('.chat-menu__sep')).toHaveLength(1);
  });

  it('触屏底部动作表模式提供「详情与选字」入口', async () => {
    const onOpenDetail = vi.fn();
    const { items } = await mountMenu({
      anchor: { x: 40, y: 40, fromKeyboard: false, fromTouch: true },
      canSave: true,
      canDetail: true,
      onOpenDetail,
    });
    expect(document.querySelector('.chat-menu')?.classList.contains('chat-menu--sheet')).toBe(true);
    expect(items()).toEqual(['回复', '复制', '保存', '详情与选字', '删除']);
  });

  it('已保存过 → 保存项变成「已保存」', async () => {
    const { items } = await mountMenu({ canSave: true, saved: true });
    expect(items()).toEqual(['回复', '复制', '已保存', '删除']);
  });

  it('大区里别人的消息：没有保存、没有删除，复制仍在', async () => {
    const { items } = await mountMenu({ canSave: false, canDelete: false });
    expect(items()).toEqual(['回复', '复制']);
  });

  it('拍一拍：只有删除（不能保存、不能回复、不能复制正文）', async () => {
    const { items } = await mountMenu({ canSave: false, canReply: false, canCopy: false });
    expect(items()).toEqual(['删除']);
  });

  it('点菜单项先启动退场收起再执行动作，退场结束卸载', async () => {
    vi.useFakeTimers();
    const { onClose, onToggleSave } = await mountMenu({ canSave: true });
    const save = [...document.querySelectorAll<HTMLElement>('.chat-menu [role="menuitem"]')].find(
      (n) => n.textContent === '保存'
    )!;
    act(() => {
      save.click();
    });
    expect(document.querySelector('.chat-menu')?.classList.contains('is-leaving')).toBe(true);
    expect(onToggleSave).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(FEEDBACK_MS));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('点「复制」先启动退场收起再同步交给复制回调，退场结束卸载', async () => {
    vi.useFakeTimers();
    const { onClose, onCopy } = await mountMenu();
    const copy = [...document.querySelectorAll<HTMLElement>('.chat-menu [role="menuitem"]')].find(
      (n) => n.textContent === '复制'
    )!;
    act(() => {
      copy.click();
    });
    expect(document.querySelector('.chat-menu')?.classList.contains('is-leaving')).toBe(true);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(FEEDBACK_MS));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('进入菜单后聚焦第一项，方向键 / Home / End 可以选择', async () => {
    await mountMenu({ canSave: true });
    const items = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(document.activeElement).toBe(items[0]);
    for (const [key, index] of [['ArrowUp', 3], ['ArrowDown', 0], ['End', 3], ['Home', 0], ['ArrowDown', 1]] as const) {
      fire(document.activeElement!, new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(items[index]);
    }
  });

  it('指针打开（右键 / 长按）不抢焦点：第一项不该有蓝色 focus 框', async () => {
    await mountMenu({ anchor: { x: 40, y: 40, fromKeyboard: false } });
    const first = document.querySelector<HTMLButtonElement>('.chat-menu [role="menuitem"]')!;
    expect(document.activeElement).not.toBe(first);
  });

  it('键盘打开（菜单键 / Shift+F10）才把焦点放到第一项', async () => {
    await mountMenu({ anchor: { x: 12, y: 12, fromKeyboard: true } });
    const first = document.querySelector<HTMLButtonElement>('.chat-menu [role="menuitem"]')!;
    expect(document.activeElement).toBe(first);
  });

  it('Esc 关闭后焦点回到传入的触发控件', async () => {
    vi.useFakeTimers();
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    const { onClose } = await mountMenu({ anchor: { x: 40, y: 40, trigger } });
    fire(document.activeElement!, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.chat-menu')?.classList.contains('is-leaving')).toBe(true);
    act(() => vi.advanceTimersByTime(FEEDBACK_MS));
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => roots.pop()!.unmount());
    expect(document.activeElement).toBe(trigger);
  });
});
