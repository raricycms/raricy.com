'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { resolveSubShell, subscribeNavigation, type SubShellId } from './navigation-progress';

/**
 * 路由过渡舞台（仅操作透明度，绝不加 transform 以保护 position: sticky / fixed）：
 * - `scope="root"`：仅响应 `global` 跨顶层页面跳转；在共享子壳内切页时保持稳定 key 与原样不动；
 * - `scope="subshell"`：挂在共享子壳（AdminShell / QuotePageShell）内容区内，仅响应所属子壳内的子路由切换。
 */
export default function PageStage({
  children,
  scope = 'root',
  subShell,
}: {
  children: ReactNode;
  scope?: 'root' | 'subshell';
  subShell?: SubShellId;
}) {
  const pathname = usePathname();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    return subscribeNavigation((ev) => {
      if (scope === 'subshell') {
        setLeaving(ev.active && ev.scope === 'subshell' && ev.subShell === subShell);
        return;
      }
      setLeaving(ev.active && ev.scope === 'global');
    });
  }, [scope, subShell]);

  useEffect(() => {
    setLeaving(false);
  }, [pathname]);

  const isBare =
    scope === 'root' &&
    (pathname === '/' || (pathname.startsWith('/game/') && !pathname.startsWith('/game/collections')));

  const activeSubShell = resolveSubShell(pathname);
  const stageKey =
    scope === 'subshell'
      ? pathname
      : isBare
        ? 'bare'
        : activeSubShell
          ? `__subshell_${activeSubShell}__`
          : pathname;

  return (
    <div
      key={stageKey}
      className={`page-stage${isBare ? ' page-stage--bare' : ''}${leaving ? ' is-route-leaving' : ''}`}
    >
      {children}
    </div>
  );
}
