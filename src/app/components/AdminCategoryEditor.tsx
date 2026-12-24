'use client';

// ─────────────────────────────────────────────────────────────────────────────
// AdminCategoryEditor — 栏目管理交互组件
//   • 抬头（AdminPageHeader）+「+ 新建栏目」：按钮与编辑弹窗共享同一份状态，
//     所以抬头住在这里（页面只提供 .admin-container 外壳）。
//   • 层级列表（一级 + 子级），每行显示图标/名称/slug/规则徽标/文章与子栏目计数。
//   • 创建 / 编辑（弹出表单）/ 删除（阻断有子栏目或文章的）/ 启用切换。
//   • 所有写操作走 /api/admin/categories[...]，成功后 router.refresh() 重新拉服务端数据。
//
// 【固定的结构】栏目行根节点必须保留 `.article-card`，标题是 `.article-card__title`，
// slug 用 `<code>` —— tests/e2e/admin-permissions.spec.ts 按这三个选择器断言。
// 编辑弹窗必须是 .modal-overlay.show > .modal-dialog > .modal-content > .modal-header /
// .modal-body / .modal-footer，且字段顺序 名称 → slug → 父栏目 → 图标 → 排序权重 → 描述
// （表单里 input.form-control 的第 0 / 1 个分别是名称与 slug）—— admin-permissions.spec 与
// ios-app.spec 的长弹窗安全区用例都按它取元素。关闭入口只有标题栏那颗 ×。
// ─────────────────────────────────────────────────────────────────────────────

import { Fragment, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { FolderOpen } from 'lucide-react';
import AdminEmpty from './AdminEmpty';
import AdminPageHeader from './AdminPageHeader';
import AdminPick from './AdminPick';
import ExpandSelect from './ExpandSelect';
import { confirmDialog } from './confirm';

export interface CategoryNode {
  id: number;
  name: string;
  slug: string;
  description: string;
  parent_id: number | null;
  sort_order: number;
  is_active: boolean;
  icon: string;
  exclude_from_all: boolean;
  admin_only_posting: boolean;
  notify_admin_on_post: boolean;
  focus_hidden: boolean;
  level: number;
  blog_count: number;
  child_count: number;
  children?: CategoryNode[];
}

interface ParentOption {
  id: number;
  name: string;
  icon?: string;
}

interface Props {
  initialCategories: CategoryNode[];
  initialParents: ParentOption[];
}

interface FormState {
  id: number | null; // null = 新建
  name: string;
  slug: string;
  description: string;
  icon: string;
  parentId: string; // '' = 一级栏目
  sortOrder: string;
  /** 栏目已有文章/子栏目时 true —— URL 标识锁定，编辑表单里 slug 只读 */
  slugLocked: boolean;
  isActive: boolean;
  excludeFromAll: boolean;
  adminOnlyPosting: boolean;
  notifyAdminOnPost: boolean;
  focusHidden: boolean;
}

const emptyForm = (parentId = ''): FormState => ({
  id: null,
  name: '',
  slug: '',
  description: '',
  icon: '',
  parentId,
  sortOrder: '0',
  slugLocked: false,
  isActive: true,
  excludeFromAll: false,
  adminOnlyPosting: false,
  notifyAdminOnPost: false,
  focusHidden: false,
});

function toForm(c: CategoryNode): FormState {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    icon: c.icon,
    parentId: c.parent_id != null ? String(c.parent_id) : '',
    sortOrder: String(c.sort_order),
    slugLocked: c.blog_count > 0 || c.child_count > 0,
    isActive: c.is_active,
    excludeFromAll: c.exclude_from_all,
    adminOnlyPosting: c.admin_only_posting,
    notifyAdminOnPost: c.notify_admin_on_post,
    focusHidden: c.focus_hidden,
  };
}

/** 行内规则徽标：已停用单独一档（warning），其余是中性弱化档。 */
function flagTags(c: CategoryNode): string[] {
  const tags: string[] = [];
  if (c.exclude_from_all) tags.push('不进全部');
  if (c.admin_only_posting) tags.push('仅管理员发文');
  if (c.notify_admin_on_post) tags.push('发文通知管理员');
  if (c.focus_hidden) tags.push('专注隐藏');
  return tags;
}

export default function AdminCategoryEditor({ initialCategories, initialParents }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (typeof window !== 'undefined' && (window as unknown as { showToast?: (m: string, t: string) => void }).showToast) {
      (window as unknown as { showToast: (m: string, t: string) => void }).showToast(msg, type);
    }
  };

  async function save() {
    if (!form) return;
    setError('');
    // 客户端预检 slug（与 admin-category-service 同规则，服务端仍会复核）：
    // 空串/非法字符在建栏目当场给出提示，不用等一次往返。
    if (!form.slugLocked) {
      const s = form.slug.trim();
      if (!s) {
        setError('slug 不能为空');
        return;
      }
      if (!/^[a-z0-9-]+$/.test(s)) {
        setError('slug 只能由小写字母、数字和连字符（-）组成');
        return;
      }
    }
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        slug: form.slug,
        description: form.description,
        icon: form.icon,
        parentId: form.parentId === '' ? null : Number(form.parentId),
        sortOrder: Number(form.sortOrder) || 0,
        isActive: form.isActive,
        excludeFromAll: form.excludeFromAll,
        adminOnlyPosting: form.adminOnlyPosting,
        notifyAdminOnPost: form.notifyAdminOnPost,
        focusHidden: form.focusHidden,
      };
      const url = form.id == null ? '/api/admin/categories' : `/api/admin/categories/${form.id}`;
      const method = form.id == null ? 'POST' : 'PATCH';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.code === 200) {
        toast(form.id == null ? '栏目已创建' : '栏目已更新', 'success');
        setForm(null);
        router.refresh();
      } else {
        setError(data.message || '操作失败');
      }
    } catch {
      setError('网络错误');
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(c: CategoryNode) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/categories/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'toggle-active' }),
      });
      const data = await res.json();
      if (data.code === 200) {
        toast('状态已更新', 'success');
        router.refresh();
      } else {
        toast(data.message || '操作失败', 'error');
      }
    } catch {
      toast('网络错误', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(c: CategoryNode) {
    if (c.blog_count > 0) {
      toast(`无法删除，该栏目下还有 ${c.blog_count} 篇文章`, 'error');
      return;
    }
    if (c.child_count > 0) {
      toast(`无法删除，该栏目下还有 ${c.child_count} 个子栏目`, 'error');
      return;
    }
    const ok = await confirmDialog({
      title: '删除栏目',
      message: `确定删除栏目「${c.name}」？此操作不可撤销。`,
      confirmText: '确认删除',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/categories/${c.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.code === 200) {
        toast('栏目已删除', 'success');
        router.refresh();
      } else {
        toast(data.message || '删除失败', 'error');
      }
    } catch {
      toast('网络错误', 'error');
    } finally {
      setBusy(false);
    }
  }

  const renderRow = (c: CategoryNode, child: boolean, index: number) => {
    const tags = flagTags(c);
    return (
      <article
        key={c.id}
        className={`article-card admin-category-row${child ? ' admin-category-row--child' : ''}${
          c.is_active ? '' : ' is-inactive'
        }`}
        data-category-id={c.id}
        style={{ '--i': index } as CSSProperties}
      >
        <div className="admin-category-row__main">
          <div className="admin-category-row__headline">
            <h2 className="article-card__title admin-category-row__title">
              {c.icon ? (
                <span className="admin-category-row__glyph" aria-hidden="true">
                  {c.icon}
                </span>
              ) : null}
              {c.name}
            </h2>
            <code className="admin-category-row__code">{c.slug}</code>
            <div className="admin-category-row__chips">
              {!c.is_active && <span className="admin-chip admin-chip--warning">已停用</span>}
              {tags.map((t) => (
                <span key={t} className="admin-chip">
                  {t}
                </span>
              ))}
            </div>
          </div>

          <div className="admin-category-row__meta">
            <span className="admin-category-row__stat">
              <span className="numeric">{c.blog_count}</span> 篇文章
            </span>
            {!child && (
              <span className="admin-category-row__stat">
                <span className="numeric">{c.child_count}</span> 个子栏目
              </span>
            )}
            {c.description && <span className="admin-category-row__desc">{c.description}</span>}
          </div>
        </div>

        <div className="admin-category-row__actions">
          <div className="admin-category-row__buttons">
            <button
              type="button"
              className="admin-category-row__btn"
              disabled={busy}
              onClick={() => {
                // 打开弹窗必须清掉上一次的错误：error 是组件级 state，不清就会让
                // 用户在新弹窗里看到「上一次保存失败」的文案，而这次还没提交过。
                setError('');
                setForm(toForm(c));
              }}
            >
              编辑
            </button>
            <button
              type="button"
              className="admin-category-row__btn"
              disabled={busy}
              onClick={() => toggleActive(c)}
            >
              {c.is_active ? '停用' : '启用'}
            </button>
            <button
              type="button"
              className="admin-category-row__btn admin-category-row__btn--danger"
              disabled={busy || c.blog_count > 0 || c.child_count > 0}
              title={
                c.blog_count > 0 ? '该栏目下仍有文章' : c.child_count > 0 ? '该栏目下仍有子栏目' : ''
              }
              onClick={() => remove(c)}
            >
              删除
            </button>
          </div>
        </div>
      </article>
    );
  };

  // 五个规则开关：标签文案与旧版逐字一致（规则是产品文案，不是样式的一部分）。
  const renderPickRow = (
    checked: boolean,
    onChange: (next: boolean) => void,
    label: string
  ) => (
    <div
      className="admin-pick-row"
      onClick={(e) => {
        // 点在圆点本身时交给 AdminPick 的 input 处理，否则会切换两次。
        if ((e.target as HTMLElement).closest('.admin-pick')) return;
        onChange(!checked);
      }}
    >
      <AdminPick checked={checked} onChange={onChange} label={label} />
      <span className="admin-pick-row__label">{label}</span>
    </div>
  );

  return (
    <>
      <AdminPageHeader
        eyebrow={
          <>
            <FolderOpen aria-hidden="true" />
            内容结构
          </>
        }
        title="栏目管理"
        subtitle="管理二级分类层级、启用状态与发文规则。删除前需清空该栏目下的文章与子栏目。"
        actions={
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              // 同「编辑」：新建弹窗不能继承上一个弹窗的错误文案。
              setError('');
              setForm(emptyForm());
            }}
          >
            + 新建栏目
          </button>
        }
      />

      <div className="admin-category-list">
        {initialCategories.length === 0 && (
          <AdminEmpty
            icon={FolderOpen}
            title="暂无栏目"
            description="创建第一个栏目，用它组织文章与子栏目。"
          />
        )}
        {initialCategories.map((root, i) => (
          <Fragment key={root.id}>
            {renderRow(root, false, i)}
            {(root.children ?? []).map((c) => renderRow(c, true, i))}
          </Fragment>
        ))}
      </div>

      {form && (
        <div className="modal-overlay show" onClick={() => !busy && setForm(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-content">
              <div className="modal-header">
                <h3 className="modal-title">{form.id == null ? '新建栏目' : '编辑栏目'}</h3>
                <button
                  type="button"
                  className="btn-close"
                  aria-label="关闭"
                  disabled={busy}
                  onClick={() => setForm(null)}
                />
              </div>
              <div className="modal-body">
                <div className="admin-cat-form">
                  <div className="form-group">
                    <label className="form-label">名称</label>
                    <input
                      className="form-control"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">slug（唯一）</label>
                    <input
                      className="form-control"
                      value={form.slug}
                      disabled={form.slugLocked}
                      onChange={(e) => setForm({ ...form, slug: e.target.value })}
                    />
                    {form.slugLocked && (
                      <small className="admin-cat-hint">
                        该栏目已有文章或子栏目，slug 不可修改（URL 标识，改名会断链）
                      </small>
                    )}
                  </div>
                  <div className="form-group">
                    <label className="form-label">父栏目</label>
                    {/* 父栏目仅可选一级栏目（二级层级，子栏目不可再作父级），
                        选项文案与文章管理的栏目下拉同一格式，即「图标 名称」前缀；
                        因无可选子级，不出现「　└ 名称」子项。 */}
                    <ExpandSelect
                      ariaLabel="父栏目"
                      value={String(form.parentId)}
                      onChange={(val) => setForm({ ...form, parentId: val })}
                      groups={[
                        {
                          options: [
                            { value: '', label: '（一级栏目）' },
                            ...initialParents
                              .filter((p) => p.id !== form.id)
                              .map((p) => ({
                                value: String(p.id),
                                label: p.icon ? `${p.icon} ${p.name}` : p.name,
                              })),
                          ],
                        },
                      ]}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">图标（可选）</label>
                    <input
                      className="form-control"
                      value={form.icon}
                      onChange={(e) => setForm({ ...form, icon: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">排序权重</label>
                    <input
                      type="number"
                      className="form-control"
                      value={form.sortOrder}
                      onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">描述（可选）</label>
                    <input
                      className="form-control"
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                    />
                  </div>
                </div>

                <div className="admin-cat-picks">
                  {renderPickRow(form.isActive, (v) => setForm({ ...form, isActive: v }), '启用')}
                  {renderPickRow(
                    form.excludeFromAll,
                    (v) => setForm({ ...form, excludeFromAll: v }),
                    '从“全部文章”中排除'
                  )}
                  {renderPickRow(
                    form.adminOnlyPosting,
                    (v) => setForm({ ...form, adminOnlyPosting: v }),
                    '仅管理员可发文'
                  )}
                  {renderPickRow(
                    form.notifyAdminOnPost,
                    (v) => setForm({ ...form, notifyAdminOnPost: v }),
                    '发文时通知管理员'
                  )}
                  {renderPickRow(
                    form.focusHidden,
                    (v) => setForm({ ...form, focusHidden: v }),
                    '专注模式默认屏蔽（用户未自定义时看不到此栏目与子栏目）'
                  )}
                </div>

                {error && <p className="admin-cat-error">{error}</p>}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
                  {busy ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
