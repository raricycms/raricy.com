'use client';

// 挂在 RootLayout 里的全局确认弹窗宿主，接收 confirmDialog() 与 base.js 的确认请求。
// 保留最近一次请求内容用于 720ms 落回动画期间继续展示文字，避免退场时弹窗变空。

import { useEffect, useState } from 'react';
import ConfirmModal from './ConfirmModal';
import {
  confirmDialog,
  settleConfirm,
  subscribeConfirm,
  type ConfirmOptions,
  type ConfirmRequest,
} from './confirm';

declare global {
  interface Window {
    __raricyConfirm?: (opts: ConfirmOptions | string) => Promise<boolean>;
  }
}

export default function ConfirmDialogHost() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const [lastReq, setLastReq] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    window.__raricyConfirm = confirmDialog;
    const unsub = subscribeConfirm((next) => {
      setReq(next);
      if (next) setLastReq(next);
    });
    return () => {
      unsub();
      if (window.__raricyConfirm === confirmDialog) {
        delete window.__raricyConfirm;
      }
    };
  }, []);

  const display = req ?? lastReq;

  return (
    <ConfirmModal
      open={req !== null}
      title={display?.title ?? '请确认'}
      message={display?.message ?? ''}
      confirmText={display?.confirmText ?? '确定'}
      cancelText={display?.cancelText ?? '取消'}
      tone={display?.tone ?? 'primary'}
      onConfirm={() => settleConfirm(true)}
      onCancel={() => settleConfirm(false)}
    />
  );
}
