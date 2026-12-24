import { isValidElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

// 全站通用空状态组件（DESIGN.md §6.2）：
//   - variant="page"（默认）：整页空态，带 50% 圆形淡底图标底座与可选主行动按钮。
//   - variant="compact"：卡内/表格/评论/侧栏紧凑空态。
// 遵守 CLAUDE.md：仅展示必要状态文案，不加装饰性副标题。

export interface EmptyStateProps {
  icon?: LucideIcon | ReactNode;
  title: string;
  description?: string;
  variant?: 'page' | 'compact';
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export default function EmptyState({
  icon,
  title,
  description,
  variant = 'page',
  action,
  children,
  className,
}: EmptyStateProps) {
  let iconNode: ReactNode = null;
  if (icon) {
    if (isValidElement(icon)) {
      iconNode = icon;
    } else if (
      typeof icon === 'function' ||
      (typeof icon === 'object' && '$$typeof' in icon)
    ) {
      const IconComp = icon as LucideIcon;
      iconNode = <IconComp strokeWidth={1.75} aria-hidden="true" />;
    }
  }

  return (
    <div
      className={`empty-state${variant === 'compact' ? ' empty-state--compact' : ''}${className ? ` ${className}` : ''}`}
    >
      {iconNode ? (
        <span className="empty-state__icon" aria-hidden="true">
          {iconNode}
        </span>
      ) : null}
      <p className="empty-state__title">{title}</p>
      {description ? <p className="empty-state__desc">{description}</p> : null}
      {action || children ? (
        <div className="empty-state__action">
          {action}
          {children}
        </div>
      ) : null}
    </div>
  );
}
