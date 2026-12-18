'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import type { appDetails } from '@/lib/oauth';
import ApplicationCreateForm from './ApplicationCreateForm';

interface Props {
  app: ReturnType<typeof appDetails>;
  creator?: string;
  mode: 'self' | 'owner' | 'moderator' | 'readonly';
}

export default function ApplicationRow({ app, creator, mode }: Props) {
  const [editing, setEditing] = useState(false);
  const locked = !!app.disabledAt && !app.pausedByCreator;
  const editable = mode === 'owner' || (mode === 'self' && !locked);
  const canToggle = editable || (mode === 'moderator' && !locked);
  const willDisable = mode === 'moderator' || !app.disabledAt;
  const endpoint = mode === 'self' ? '/api/oauth/applications' : '/api/admin/oauth/applications';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setError(null);
    } catch {
      // 剪贴板被拒不是「无事发生」：要明确告诉用户去手动选中（client_id 可选中）。
      setError('无法自动复制：浏览器拒绝了剪贴板权限，请手动选中 client_id 复制。');
    }
  };

  const toggle = async (will: boolean) => {
    if (!window.confirm(`${will ? '禁用' : '启用'}「${app.name}」？${
      will ? '\n禁用后该应用的所有现有 token 也会被拒绝。' : ''
    }`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${endpoint}/${encodeURIComponent(app.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disabled: will }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.message || '操作失败');
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="admin-app-row" data-app-id={app.id}>
      <div className="admin-app-row__head">
        <div className="admin-app-row__title-row">
          <h3 className="admin-app-row__title">{app.name}</h3>
          {app.disabledAt ? (
            <span className="admin-chip admin-chip--warning">{locked ? '后台已停用' : '已暂停'}</span>
          ) : (
            <span className="admin-chip admin-chip--success">启用中</span>
          )}
        </div>
        {!editing && canToggle && (
          <div className="admin-app-row__actions">
            {editable && (
              <button type="button" className="btn btn-secondary admin-app-row__toggle"
                onClick={() => setEditing(true)} disabled={busy}>编辑</button>
            )}
            {mode === 'owner' && app.pausedByCreator && (
              <button type="button" className="btn btn-secondary admin-app-row__toggle"
                onClick={() => toggle(true)} disabled={busy}>后台停用</button>
            )}
            <button type="button" className="btn btn-secondary admin-app-row__toggle"
              onClick={() => toggle(willDisable)} disabled={busy} aria-busy={busy}>
              {willDisable ? '禁用' : '启用'}
            </button>
          </div>
        )}
      </div>

      {editing && editable && (
        <ApplicationCreateForm admin={mode === 'owner'} app={app} onClose={() => setEditing(false)} />
      )}
      <div className="admin-app-row__body">
        {creator && <p className="admin-app-row__desc">开发者　<bdi>{creator}</bdi></p>}
        {app.description && <p className="admin-app-row__desc">{app.description}</p>}

        {app.homepageUrl && (
          <p className="admin-app-row__homepage">
            主页：
            <a href={app.homepageUrl} target="_blank" rel="noopener noreferrer">
              {app.homepageUrl}
            </a>
          </p>
        )}

        <div className="admin-app-row__field">
          <span className="admin-app-row__label">client_id</span>
          <code className="admin-app-row__code">{app.clientId}</code>
          <button
            type="button"
            className="btn btn-secondary admin-oauth-copy"
            onClick={() => copy(app.clientId)}
          >
            复制
          </button>
        </div>

        <div className="admin-app-row__field admin-app-row__field--top">
          <span className="admin-app-row__label">回调 URI</span>
          <ul className="admin-app-row__uris">
            {app.redirectUris.map((u) => (
              <li key={u}>
                <code className="admin-app-row__code">{u}</code>
              </li>
            ))}
          </ul>
        </div>

        {error && <div className="settings-alert settings-alert--danger admin-app-row__error">{error}</div>}
      </div>
    </article>
  );
}
