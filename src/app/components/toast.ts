// 全局 toast 的唯一入口。
//
// 站内 toast 由 `public/static/js/core/base.js` 注入到 `window.showToast`；组件侧只做一次
// 存在性判断：脚本没跑起来时静默跳过，不因为反馈层缺失而打断业务动作。
// 只能在浏览器侧调用 —— 服务端渲染期间没有 `window`，不存在「静默跳过」这回事。
//
// 【不要再提「把 toast 搬进 React」】这不是重复实现：真正的 DOM 生成 / 四类状态 /
// 安全区 / z-index 都在 base.js 与 styles-scss/components/_toast.scss 里，组件侧只有
// 这一个 6 行包装。搬进 React 会与 base.js 的十几条 e2e 文案探针打架，收益为负（R3-643）。

export function showToast(msg: string, type: string) {
  const w = window as unknown as { showToast?: (m: string, t: string) => void };
  if (w.showToast) w.showToast(msg, type);
}

/**
 * 聚焦并定位到出错字段，叠加柔和警示红聚焦光晕（.is-invalid-pulse），
 * 在用户输入/修改/失焦或 2.4s 后自动消退，保持零边框、零错误 div 的纯 Toast 口径。
 */
export function focusInvalidField(
  el: HTMLElement | null | undefined,
  message?: string,
  toastType: 'error' | 'warning' = 'warning'
) {
  if (message) showToast(message, toastType);
  if (!el) return;
  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
  el.classList.add('is-invalid-pulse');
  const clear = () => {
    el.classList.remove('is-invalid-pulse');
    el.removeEventListener('input', clear);
    el.removeEventListener('change', clear);
    el.removeEventListener('blur', clear);
    clearTimeout(timer);
  };
  const timer = window.setTimeout(clear, 2400);
  el.addEventListener('input', clear, { once: true });
  el.addEventListener('change', clear, { once: true });
  el.addEventListener('blur', clear, { once: true });
}

/** 校验表单并将焦点自动滚动定位到第一个未通过校验的字段，通过 Toast 播报原生校验提示。 */
export function validateFormWithToast(form: HTMLFormElement | null): boolean {
  if (!form || form.checkValidity()) return true;
  const firstInvalid = form.querySelector<HTMLElement>(':invalid');
  const msg =
    firstInvalid && 'validationMessage' in firstInvalid
      ? String((firstInvalid as HTMLInputElement).validationMessage || '请检查填写内容')
      : '请检查填写内容';
  focusInvalidField(firstInvalid, msg, 'warning');
  return false;
}
