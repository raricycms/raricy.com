// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CattcaReader from '@/app/components/cattca/CattcaReader';
import type { ReaderPending, ReaderProps } from '@/app/components/cattca/types';

const options = Array.from({ length: 6 }, (_, i) => `第 ${i + 1} 条路线：`.repeat(12));
const pages = [
  { key: 'history', html: '<p>以前的正文</p>', globalIndex: 0 },
  { key: 'decision', html: '<p>当前的正文</p>', globalIndex: 1 },
];

describe('Cattca 简洁阅读选项', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let props: ReaderProps;
  const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('.cattca-reader__choice-list button')];
  const choiceGroup = () => host.querySelector<HTMLElement>('.cattca-reader__choice-sheet');
  const click = (el: HTMLElement | null) => act(async () => {
    expect(el).not.toBeNull();
    el?.click();
  });
  const key = (el: HTMLElement, value: string) => act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
  });
  const render = (change: Partial<ReaderProps> = {}) => act(async () => {
    props = { ...props, ...change };
    root.render(<CattcaReader {...props} />);
  });

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const pending: ReaderPending = { kind: 'choice', options, resolve: vi.fn() };
    props = {
      variant: 'embed',
      status: 'running',
      pages,
      pageIndex: 1,
      mode: 'single',
      fullscreen: false,
      pending,
      error: null,
      logs: [],
      revealed: new Set(pages.map(({ key }) => key)),
      onModeChange: vi.fn(),
      onToggleFullscreen: vi.fn(),
      onPageChange: vi.fn(),
      onPageRevealed: vi.fn(),
      onCompleteSegment: vi.fn(),
      onJumpToPending: vi.fn(),
      onChoose: vi.fn(),
      onSubmitInput: vi.fn(),
      onRestart: vi.fn(),
      onMetricsChange: vi.fn(),
      onSpreadChange: vi.fn(),
      onRelayout: vi.fn(),
    };
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('收起使选项退出交互；恢复后可通过数字键提交第六项', async () => {
    await render();
    expect(buttons()).toHaveLength(6);
    await click(choiceGroup()?.querySelector('button[aria-expanded="true"]') ?? null);
    const picker = host.querySelector<HTMLButtonElement>('button[aria-expanded="false"]');
    expect(picker).not.toBeNull();
    expect(document.activeElement).toBe(picker);
    expect(buttons()).toHaveLength(0);
    if (!picker) throw new Error('missing choice toggle');
    await key(picker, '6');
    expect(props.onChoose).not.toHaveBeenCalled();
    await click(picker);
    const first = buttons()[0];
    expect(first).toBeDefined();
    expect(document.activeElement).toBe(first);
    await key(first, '6');
    expect(props.onChoose).toHaveBeenCalledOnce();
    expect(props.onChoose).toHaveBeenCalledWith(options[5]);
  });

  it('历史页没有可提交的当前选项，回到末页后指针仍能选最后一项', async () => {
    await render({ pageIndex: 0 });
    expect(buttons()).toHaveLength(0);
    const reader = host.querySelector<HTMLElement>('.cattca-reader');
    expect(reader).not.toBeNull();
    await key(reader!, '6');
    expect(props.onChoose).not.toHaveBeenCalled();
    await render({ pageIndex: 1 });
    await click(buttons().at(-1) ?? null);
    expect(props.onChoose).toHaveBeenCalledWith(options[5]);
  });

  it('下一段的自由文本可提交原样输入，不触发数字选项', async () => {
    await render();
    await click(buttons().at(-1) ?? null);
    await render({ pending: { kind: 'input', resolve: vi.fn() } });
    expect(buttons()).toHaveLength(0);
    const input = host.querySelector<HTMLInputElement>('input[type="text"]');
    expect(input).not.toBeNull();
    if (!input) throw new Error('missing story input');
    const value = '6号线索';
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await key(input, '6');
    expect(props.onChoose).toHaveBeenCalledOnce();
    await key(input, 'Enter');
    expect(props.onSubmitInput).toHaveBeenCalledWith(value);
  });
});
