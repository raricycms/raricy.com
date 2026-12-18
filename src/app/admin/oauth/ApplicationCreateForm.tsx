'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';

import type { appDetails } from '@/lib/oauth';

interface Props {
  admin?: boolean;
  app?: ReturnType<typeof appDetails>;
  onClose?: () => void;
}

interface CreatedResult {
  clientId: string;
  clientSecret: string;
  application: {
    id: string;
    name: string;
    description: string | null;
    homepageUrl: string | null;
    redirectUris: string[];
    createdAt: string;
  };
}

export default function ApplicationCreateForm({ admin, app, onClose }: Props) {
  const endpoint = admin ? '/api/admin/oauth/applications' : '/api/oauth/applications';
  const fieldId = (name: string) => app ? `oauth-${name}-${app.id}` : `oauth-${name}`;
  const router = useRouter();
  const [name, setName] = useState(app?.name ?? '');
  const [description, setDescription] = useState(app?.description ?? '');
  const [homepageUrl, setHomepageUrl] = useState(app?.homepageUrl ?? '');
  const [redirectUrisText, setRedirectUrisText] = useState(app?.redirectUris.join('\n') ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedResult | null>(null);
  /** 剪贴板被拒时的降级提示（见 copy）。 */
  const [copyError, setCopyError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const redirectUris = redirectUrisText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (redirectUris.length === 0) {
      setError('至少需要一个 redirect_uri（一行一个）');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(app ? endpoint + '/' + encodeURIComponent(app.id) : endpoint, {
        method: app ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || null,
          homepageUrl: homepageUrl.trim() || null,
          redirectUris,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.message || `保存失败 (${res.status})`);
      if (app) {
        onClose?.();
        router.refresh();
        return;
      }
      setCreated({
        clientId: j.clientId,
        clientSecret: j.clientSecret,
        application: j.application,
      });
      // 重置表单
      setName('');
      setDescription('');
      setHomepageUrl('');
      setRedirectUrisText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(null);
    } catch {
      // 剪贴板会被拒（非安全上下文 / 无用户手势 / 权限拒绝）。**不能静默吞掉**：
      // client_secret 只在这里显示一次，用户以为复制成功→点「我已保存」→ 关窗即永失，
      // 所以失败时必须明说，并引导手动选中复制（内容是可选中的
      // `<code>`，见渲染处）。
      setCopyError('无法自动复制：浏览器拒绝了剪贴板权限。请手动选中上面的内容复制（Ctrl/⌘+C）。');
    }
  };

  const closeModal = () => {
    setCreated(null);
    router.refresh(); // 触发 server component 重渲染以刷新表格
  };

  return (
    <>
      <section className={app ? 'admin-app-row__body' : 'admin-panel'}>
        {!app && (
          <div className="admin-section-head">
            <h2 className="admin-section-title">注册新应用</h2>
          </div>
        )}

        {error && <div className="settings-alert settings-alert--danger">{error}</div>}

        <form onSubmit={submit} className="admin-oauth-create">
          <div className="admin-field">
            <label className="admin-field__label" htmlFor={fieldId('name')}>
              应用名 <span className="admin-oauth-required">*</span>
            </label>
            <input
              id={fieldId('name')}
              className="form-control admin-field__control"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例：cattca-game"
            />
          </div>

          <div className="admin-field">
            <label className="admin-field__label" htmlFor={fieldId('desc')}>
              说明
            </label>
            <input
              id={fieldId('desc')}
              className="form-control admin-field__control"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="可选，一句话说明这个应用的用途"
            />
          </div>

          <div className="admin-field">
            <label className="admin-field__label" htmlFor={fieldId('homepage')}>
              主页 URL
            </label>
            <input
              id={fieldId('homepage')}
              className="form-control admin-field__control"
              type="url"
              value={homepageUrl}
              onChange={(e) => setHomepageUrl(e.target.value)}
              placeholder="https://example.com"
            />
          </div>

          <div className="admin-field admin-oauth-create__full">
            <label className="admin-field__label" htmlFor={fieldId('redirect')}>
              回调 URI <span className="admin-oauth-required">*</span>
            </label>
            <textarea
              id={fieldId('redirect')}
              className="form-control admin-field__control admin-oauth-create__mono"
              required
              rows={4}
              value={redirectUrisText}
              onChange={(e) => setRedirectUrisText(e.target.value)}
              placeholder={'每行一个 URL，例：\nhttps://example.com/oauth/callback\nhttp://localhost:3000/dev-cb'}
            />
            <small className="admin-oauth-hint">每行一个 HTTPS 地址，最多 10 个，须精确匹配。仅本机调试可使用 HTTP。</small>
          </div>

          <div className="admin-oauth-create__actions">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? '提交中…' : app ? '保存' : '创建'}
            </button>
            {app && <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>取消</button>}
          </div>
        </form>
      </section>

      {created && (
        <div className="oauth-modal-overlay" role="dialog" aria-modal="true">
          <div className="oauth-modal">
            <h2>应用已创建</h2>
            <p className="admin-oauth-modal__note">
              <TriangleAlert aria-hidden="true" className="admin-oauth-modal__warn" />
              <span>
                <strong className="admin-oauth-modal__warn">client_secret 仅此一次显示</strong>
                ，请立即复制到安全的地方。关闭此弹窗后无法再次查看。
              </span>
            </p>

            <div className="oauth-modal__field">
              <div className="oauth-modal__label">应用名</div>
              <div>{created.application.name}</div>
            </div>

            <div className="oauth-modal__field">
              <div className="oauth-modal__label">client_id</div>
              <div className="oauth-modal__row">
                <code>{created.clientId}</code>
                <button
                  type="button"
                  className="btn btn-secondary admin-oauth-copy"
                  onClick={() => copy(created.clientId)}
                >
                  复制
                </button>
              </div>
            </div>

            <div className="oauth-modal__field">
              <div className="oauth-modal__label">client_secret</div>
              <div className="oauth-modal__row">
                <code className="admin-oauth-modal__secret">{created.clientSecret}</code>
                <button
                  type="button"
                  className="btn btn-secondary admin-oauth-copy"
                  onClick={() => copy(created.clientSecret)}
                >
                  复制
                </button>
              </div>
            </div>

            {copyError && (
              <p className="settings-alert settings-alert--danger admin-oauth-modal__copy-error" role="alert">
                {copyError}
              </p>
            )}

            <div className="admin-oauth-modal__actions">
              <button type="button" className="btn btn-primary" onClick={closeModal}>
                我已保存
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
