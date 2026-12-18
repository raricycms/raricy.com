import { isOwner, isCurrentlyBanned } from '@/lib/auth';
import { requireAdmin } from '@/lib/guard';
import { appDetails, listOAuthApplications } from '@/lib/oauth';
import AdminPageHeader from '@/app/components/AdminPageHeader';
import AdminEmpty from '@/app/components/AdminEmpty';
import { KeyRound } from 'lucide-react';
import ApplicationCreateForm from './ApplicationCreateForm';
import ApplicationRow from './ApplicationRow';

export const dynamic = 'force-dynamic';

export default async function AdminOAuthPage() {
  const user = await requireAdmin();
  const owner = isOwner(user);
  const banned = isCurrentlyBanned(user);
  const apps = await listOAuthApplications();

  return (
    <>
      <AdminPageHeader
        eyebrow={
          <>
            <KeyRound aria-hidden="true" />
            开发
          </>
        }
        title="OAuth 应用"
        subtitle={owner ? "注册和管理全站第三方应用。" : "可停用违规应用，恢复请联系站长。"}
      />

      <div className="admin-container">
        {owner && !banned && <ApplicationCreateForm admin />}

        <section className="admin-panel">
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              已注册的应用
              <span className="admin-section-count numeric">{apps.length}</span>
            </h2>
          </div>

          {apps.length === 0 ? (
            <AdminEmpty icon={KeyRound} title="暂无应用" />
          ) : (
            <div className="admin-apps-list">
              {apps.map((a) => (
                <ApplicationRow key={a.id} app={appDetails(a)} creator={a.createdBy.username}
                  mode={banned ? 'readonly' : owner ? 'owner' : 'moderator'} />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
