import Link from 'next/link';
import PageHeader from '@/app/components/PageHeader';
import ApplicationCreateForm from '@/app/admin/oauth/ApplicationCreateForm';
import ApplicationRow from '@/app/admin/oauth/ApplicationRow';
import { isCurrentlyBanned, isOwner } from '@/lib/auth';
import { requireCoreUser } from '@/lib/guard';
import { APP_LIMIT, appDetails, listOAuthApplications, registrationBlock } from '@/lib/oauth';

export const metadata = { title: '开发者中心', robots: { index: false, follow: false } };

export default async function DeveloperPage() {
  const user = await requireCoreUser('/settings/developer');
  const apps = await listOAuthApplications(user.id);
  const block = registrationBlock(user, apps.length);

  return (
    <div className="content-wrapper oauth-developer">
      <PageHeader title="开发者中心" back={{ href: '/settings#developer', label: '账号设置' }}
        description="注册后即可接入 OAuth 登录。请在服务端保存密钥。"
        actions={<Link href="/docs/oauth" className="page-header__action">接入文档</Link>} />
      <section className="admin-panel">
        <div className="admin-section-head">
          <h2 className="admin-section-title">我的应用
            <span className="admin-section-count numeric">
              {apps.length}{!isOwner(user) && ` / ${APP_LIMIT}`}
            </span>
          </h2>
        </div>
        {block && <p className="settings-card__desc">{block.message}</p>}
        {!block && !apps.length && <p className="settings-card__desc">还没有应用，请在下方注册。</p>}
        <div className="admin-apps-list">
          {apps.map(a => <ApplicationRow key={a.id} app={appDetails(a)}
            mode={isCurrentlyBanned(user) ? 'readonly' : 'self'} />)}
        </div>
      </section>
      {!block && <ApplicationCreateForm />}
    </div>
  );
}
