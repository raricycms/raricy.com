'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import CopyButton from '@/app/components/CopyButton';
import { showToast } from '@/app/components/toast';

export function InviteActionButton({ endpoint, mode, disabled }: {
  endpoint: string;
  mode: 'issue' | 'revoke';
  disabled?: boolean;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const issuing = mode === 'issue';
  const busy = sending || refreshing;

  async function submit() {
    setSending(true);
    try {
      const response = await fetch(endpoint, { method: issuing ? 'POST' : 'DELETE' });
      if (response.ok) {
        showToast(issuing ? '已生成邀请码' : '已撤回邀请码', 'success');
      } else {
        const data = await response.json().catch(() => null);
        showToast(data?.message || '操作失败，请稍后重试', 'error');
      }
      startTransition(() => {
        if (response.ok && issuing && window.location.search) router.replace('/invites');
        else router.refresh();
      });
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    } finally {
      setSending(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <button type="button" className={issuing ? 'btn btn-primary' : 'btn btn-secondary'}
        disabled={disabled || busy} onClick={issuing ? submit : () => setConfirming(!confirming)}>
        {issuing ? '生成邀请码' : confirming ? '取消' : '撤回'}
      </button>
      {confirming && (
        <button type="button" className="btn btn-danger" disabled={busy} onClick={submit}>确认撤回</button>
      )}
    </>
  );
}

export function CopyInviteButton({ code }: { code: string }) {
  return <CopyButton text={code} label="复制" copiedLabel="已复制" className="btn btn-secondary" />;
}
