// 全局确认弹窗的命令式入口（替代全站原生 window.confirm）。
// 唯一渲染宿主是挂在 RootLayout 里的 ConfirmDialogHost；按 FIFO 队列串行展示，
// 同时把回调挂到 window.__raricyConfirm 供 public/static/js/core/base.js 复用。

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  /** 常规确认用实蓝 primary，删除/解绑/停用等不可逆操作用对称实红 danger。 */
  tone?: 'primary' | 'danger';
}

export interface ConfirmRequest extends Required<Pick<ConfirmOptions, 'title' | 'message' | 'confirmText' | 'cancelText' | 'tone'>> {
  resolve: (accepted: boolean) => void;
}

type Listener = (req: ConfirmRequest | null) => void;

const queue: ConfirmRequest[] = [];
let active: ConfirmRequest | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) fn(active);
}

function pump() {
  if (active || queue.length === 0) return;
  active = queue.shift() ?? null;
  emit();
}

export function subscribeConfirm(fn: Listener): () => void {
  listeners.add(fn);
  fn(active);
  return () => {
    listeners.delete(fn);
  };
}

export function settleConfirm(accepted: boolean): void {
  const current = active;
  if (!current) return;
  active = null;
  emit();
  current.resolve(accepted);
  // 让上一帧状态更新落地后再拉起队列里的下一条（若存在）
  queueMicrotask(pump);
}

export function confirmDialog(input: ConfirmOptions | string): Promise<boolean> {
  const opts: ConfirmOptions = typeof input === 'string' ? { message: input } : input;
  const tone = opts.tone ?? 'primary';
  const normalized = {
    title: opts.title ?? (tone === 'danger' ? '确认操作' : '请确认'),
    message: opts.message,
    confirmText: opts.confirmText ?? (tone === 'danger' ? '确认' : '确定'),
    cancelText: opts.cancelText ?? '取消',
    tone,
  };

  if (typeof window === 'undefined') {
    return Promise.resolve(false);
  }

  // 极端情况下宿主尚未挂载（例如脱离 RootLayout 的纯单测），退回原生 confirm
  if (listeners.size === 0) {
    return Promise.resolve(window.confirm(normalized.message));
  }

  return new Promise<boolean>((resolve) => {
    queue.push({ ...normalized, resolve });
    pump();
  });
}
