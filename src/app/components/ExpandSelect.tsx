'use client';

// ExpandSelect —— 带「0fr → 1fr」展开动画的自定义下拉列表。
//
// 【为什么需要它】站内原先这些字段都是原生 <select>：博客创建页的「选择栏目 /
// 可见范围」、日志检索的动作 / 对象 / 来源 / 时间范围、文章管理的栏目筛选……
// 原生下拉的弹出层由浏览器画，样式、动画、圆角都不归我们管；而博客目录页的
// 「全部栏目」（BlogCategorySelect）早就有一版按内容高度伸展的展开动画。
// 这个组件把那一档体验抽成通用件，供**所有列表型字段**复用。
//
// 【与 BlogCategorySelect 的关系】两者同一套骨架：触发钮和面板装在**同一个外壳**
// 里（abstracts/_mixins.scss 的 expand-shell），收起时外壳就是一颗胶囊，展开时
// 外壳自己变成卡片、触发钮留在卡片顶部（伸展节奏共用 expand-panel）。差别只在
// 几何：目录筛选条里的栏目下拉要按最长选项横向伸缩、父栏目旁边还有独立的二级
// 展开钮；本组件的宽度跟随字段，高度由上下文给（--expand-select-height），
// 下方空间不够时向上展开。别让「按下的按钮」和「选项」变成两张卡。
//
// 【表单语义】给了 `name` 就渲染一枚隐藏 input，GET 表单 / FormData 读到的仍是
// 原来那个字段名。选择时**先同步写 DOM** 再回调 onChange —— 调用方可能在 onChange
// 里立刻 requestSubmit()（文章管理页的筛选就是这么做的），那时 React 状态还没刷进
// 隐藏 input，只靠状态更新会提交**上一格的值**，而且页面上看不出任何异常。
//
// ⚠️ **读了 `name` 的那个字段，别再用 `form.elements.namedItem(name)` 取**：
// 那套集合按 name **或 id** 匹配，而本组件的触发钮带 `id`、隐藏 input 带 `name`。
// 调用方习惯把两者写成同一个字符串（label 的 htmlFor 与字段名同名最自然），于是
// 集合里有两个匹配项 —— 规范规定此时 namedItem 返回 RadioNodeList（不是元素），
// 它的 `.value` **恒为空串**。症状是提交上去的空值被服务端当成默认档，回 200、
// 「保存成功」。改用 `form.querySelector('[name="…"]')`（见 BlogForm.readFields）。
//
// 【可访问性】触发钮是 button（aria-haspopup / aria-expanded），面板是 listbox，
// 选项是 option。打开后方向键在选项间移动、Home / End 到首尾、Enter / 空格选中、
// Escape 收起并把焦点还给触发钮、Tab 正常离开；收起的面板挂 inert，不会进入焦点序列。
// 外部点击与焦点移出同样收起。
// 触发钮和面板同在一个 overflow: hidden 的外壳里，按钮自己的聚焦光晕会被裁掉，
// 所以收起态悬停改为品牌淡蓝底 + 品牌蓝字（零阴影，避免灰底叠影发糊）、键盘聚焦
// 由外壳（:has(:focus-visible)）亮聚焦光晕；展开态与博客栏目同档，切 L1 + 浮层阴影
// （见 components/_expand-select.scss）。

import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ChevronDown } from 'lucide-react';

export interface ExpandSelectOption {
  value: string;
  label: string;
  /** 二级条目缩进一档（博客栏目用）。 */
  depth?: number;
  disabled?: boolean;
}

export interface ExpandSelectGroup {
  /** 分组标题（不可选）。不传就是一组普通选项。 */
  label?: string;
  options: ExpandSelectOption[];
}

export interface ExpandSelectProps {
  /** 表单字段名。给了就渲染一枚隐藏 input。 */
  name?: string;
  /** 触发钮的 id（配合外部 `<label htmlFor>`）。 */
  id?: string;
  /** 受控值；不传则组件内部自管（初值 defaultValue）。 */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  groups: ExpandSelectGroup[];
  disabled?: boolean;
  /** 触发钮的无障碍名称。需要读出「当前值」时由调用方拼好传进来。 */
  ariaLabel?: string;
  /** 触发钮的 aria-describedby（如关联辅助说明）。 */
  ariaDescribedBy?: string;
  /** 附加到根节点的类名（`admin-field__control` 等）。 */
  className?: string;
}

export default function ExpandSelect({
  name,
  id,
  value,
  defaultValue = '',
  onChange,
  groups,
  disabled = false,
  ariaLabel,
  ariaDescribedBy,
  className,
}: ExpandSelectProps) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<'down' | 'up'>('down');
  const [internalValue, setInternalValue] = useState(defaultValue);
  const currentValue = value ?? internalValue;

  const hostRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const pendingFocus = useRef<'selected' | 'first' | 'last' | null>(null);

  const autoId = useId().replace(/:/g, '');
  const panelId = `${id ?? autoId}-panel`;

  // 分组只影响展示，键盘 / 选中都在这张拍平表上跑。
  const flat = useMemo(() => groups.flatMap((group) => group.options), [groups]);
  const selected = flat.find((option) => option.value === currentValue);
  const selectedLabel = selected?.label ?? '';

  useLayoutEffect(() => {
    if (!open) return;
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (!target) return;
    const selectedIndex = flat.findIndex((option) => option.value === currentValue);
    const index =
      target === 'first'
        ? 0
        : target === 'last'
          ? flat.length - 1
          : selectedIndex >= 0
            ? selectedIndex
            : 0;
    optionRefs.current[index]?.focus();
  }, [open, flat, currentValue]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!hostRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  /**
   * 浮层开在触发钮下方还是上方：下方空间不够（表单底部的字段）就翻上去，
   * 否则面板会伸出视口底部，后半截选项得靠滚页面才够得到。
   * 同时把列表的最大高度钉在**实际可用空间**上，而不是写死 420px。
   */
  function measurePlacement() {
    const rect = toggleRef.current?.getBoundingClientRect();
    const root = hostRef.current;
    if (!rect || !root) return;
    const gap = 12;
    const below = window.innerHeight - rect.bottom - gap;
    const above = rect.top - gap;
    const next: 'down' | 'up' = below >= 320 || below >= above ? 'down' : 'up';
    setPlacement(next);
    root.style.setProperty(
      '--expand-select-max-height',
      `${Math.max(160, Math.min(420, next === 'down' ? below : above))}px`
    );
  }

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', measurePlacement);
    return () => window.removeEventListener('resize', measurePlacement);
  }, [open]);

  function openPanel(where?: 'selected' | 'first' | 'last') {
    if (disabled) return;
    measurePlacement();
    pendingFocus.current = where ?? null;
    setOpen(true);
  }

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) toggleRef.current?.focus();
  }

  function choose(option: ExpandSelectOption) {
    if (option.disabled) return;
    if (value === undefined) setInternalValue(option.value);
    // 见文件头「表单语义」：onChange 里可能立刻提交，隐藏 input 必须已是新值。
    if (inputRef.current) inputRef.current.value = option.value;
    close();
    onChange?.(option.value);
  }

  /** 在可选项之间移动焦点（跳过 disabled，首尾环绕）。 */
  function moveFocus(step: 1 | -1) {
    if (flat.length === 0) return;
    const active = optionRefs.current.findIndex((element) => element === document.activeElement);
    if (active === -1) {
      optionRefs.current[step === 1 ? 0 : flat.length - 1]?.focus();
      return;
    }
    let next = active;
    for (let i = 0; i < flat.length; i += 1) {
      next = (next + step + flat.length) % flat.length;
      if (!flat[next].disabled) {
        optionRefs.current[next]?.focus();
        return;
      }
    }
  }

  function onToggleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (open) moveFocus(event.key === 'ArrowDown' ? 1 : -1);
      else openPanel(event.key === 'ArrowDown' ? 'selected' : 'last');
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  }

  function onOptionKeyDown(event: ReactKeyboardEvent<HTMLDivElement>, option: ExpandSelectOption) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveFocus(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocus(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      optionRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      optionRefs.current[flat.length - 1]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(option);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      // 先把焦点还给触发钮，再让浏览器按 DOM 顺序继续走；否则面板随后变 inert，
      // 焦点会落回 body（键盘用户「按 Tab 掉到页面顶部」）。
      setOpen(false);
      toggleRef.current?.focus();
    }
  }

  let nextIndex = 0;

  return (
    <div
      ref={hostRef}
      className={`expand-select${open ? ' is-open' : ''}${placement === 'up' ? ' is-up' : ''}${
        disabled ? ' is-disabled' : ''
      }${className ? ` ${className}` : ''}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      {/* 触发钮与面板同在外壳里：展开时外壳整体变成卡片，触发钮留在顶部（见文件头）。 */}
      <div className="expand-select__shell">
        <button
          ref={toggleRef}
          type="button"
          id={id}
          className="expand-select__toggle"
          disabled={disabled}
          data-value={currentValue}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => {
            if (open) close(false);
            else openPanel();
          }}
          onKeyDown={onToggleKeyDown}
        >
          <span className="expand-select__label">{selectedLabel}</span>
          <ChevronDown className="expand-select__chevron" aria-hidden="true" />
        </button>

        <div className="expand-select__panel" inert={!open}>
          <div className="expand-select__clip">
            <div
              className="expand-select__list"
              id={panelId}
              role="listbox"
              aria-label={ariaLabel ?? '选项'}
            >
              {groups.map((group, groupIndex) => {
                const options = group.options.map((option) => {
                  const index = nextIndex;
                  nextIndex += 1;
                  return (
                    <div
                      key={`${option.value}-${index}`}
                      ref={(element) => {
                        optionRefs.current[index] = element;
                      }}
                      role="option"
                      data-value={option.value}
                      aria-selected={option.value === currentValue}
                      aria-disabled={option.disabled || undefined}
                      tabIndex={-1}
                      className={`expand-select__option${option.depth ? ' expand-select__option--child' : ''}${
                        option.value === currentValue ? ' is-active' : ''
                      }`}
                      onClick={() => choose(option)}
                      onKeyDown={(event) => onOptionKeyDown(event, option)}
                    >
                      {option.label}
                    </div>
                  );
                });
                // 有标题的分组给 role=group（读屏能把标题念出来）；没有标题的别套空壳。
                // 带 class 是为了让组内选项也吃到 4px 间距 —— 组是列表的直接子元素，
                // 列表的 gap 只分开「组」与「组」，组里的选项原先仍彼此紧贴。
                return group.label ? (
                  <div key={`group-${groupIndex}`} role="group" aria-label={group.label} className="expand-select__group">
                    <div className="expand-select__group-label" aria-hidden="true">
                      {group.label}
                    </div>
                    {options}
                  </div>
                ) : (
                  <Fragment key={`group-${groupIndex}`}>{options}</Fragment>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {name ? (
        <input
          ref={inputRef}
          type="hidden"
          name={name}
          value={currentValue}
          readOnly
          disabled={disabled}
        />
      ) : null}
    </div>
  );
}
