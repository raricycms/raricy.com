'use client';

import { useState } from 'react';
import ButtonSpinner from './ButtonSpinner';
import { beginNavigation } from './navigation-progress';

export default function LogoutLink() {
  const [busy, setBusy] = useState(false);

  return (
    <a
      className="site-dropdown-item site-text-danger"
      role="menuitem"
      href="#"
      aria-busy={busy || undefined}
      onClick={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        beginNavigation('route');
        const logout = (window as unknown as { logout?: () => void }).logout;
        if (logout) logout();
      }}
    >
      {busy ? <ButtonSpinner /> : <span className="icon icon-box-arrow-right" aria-hidden="true"></span>}
      {busy ? '退出中…' : '退出登录'}
    </a>
  );
}
