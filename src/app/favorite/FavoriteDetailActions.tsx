'use client';

// 收藏夹详情页的操作区 —— 所有者视图与公开视图共用，用 mode 分支（与 fish/PayForm 的
// variant 分支同一套路：两条路径**共用同一份实现**，只差呈现）。
//
// mode = 'mine'   ：改名 / 删除 / 导出 / 二维码 / 复制成另一种
// mode = 'public' ：只读；唯一动作是「复制为我的收藏夹」
//
// ★ 复制必须说清是**快照** ★ 用户很容易以为是活链接 —— 复制完自己这边删一条，
//   却发现别人的副本没变（或反过来），是那种「用了一阵才隐约觉得不对」的困惑。
//   所以这句提示在展开复制选项时展示，不藏在 title 属性里。

import { useRef, useState } from 'react';
import { Lock, Globe, Download, Trash2, QrCode, Pencil } from 'lucide-react';
import PosterModal from '@/app/components/PosterModal';
import { confirmDialog } from '@/app/components/confirm';
import { showToast } from '@/app/components/toast';
import { FAVORITE_TITLE_MAX } from '@/lib/favorite-refs';

interface Props {
  mode: 'mine' | 'public';
  /**
   * 收藏夹的**内部 UUID**（不是 6 位公开句柄）—— 复制/改名/删除都用它。
   *
   * ⚠️ 公开视图（`/favorite/[publicId]`）也把它传进来，但只用于「复制成我的」：请求体
   * 是 `POST /api/favorites/<内部 id>/copy`。别照着地址栏的 6 位句柄改成传 `publicId` ——
   * 服务层的 copy 以「所有者」收口，传句柄会 404，公开页的复制入口就静默失效。
   * 二维码（唯一需要 6 位句柄的地方）走下面的 `src={/api/poster/favorite/${publicId}}`。
   */
  id: string;
  isPublic: boolean;
  /**
   * 6 位公开句柄；私密收藏夹恒为 null（没有句柄，而不是藏起来）。
   * 只用于二维码与「分享」类呈现，**不用于任何写请求**。
   */
  publicId: string | null;
  title: string;
  /** 复制/删除成功后去哪儿。 */
  redirectTo?: string;
}

export default function FavoriteDetailActions({
  mode,
  id,
  isPublic,
  publicId,
  title,
  redirectTo,
}: Props) {
  const [copyOpen, setCopyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  async function copy(target: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/favorites/${id}/copy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ isPublic: target }),
      });
      const data = await res.json();
      if (data.code === 200) {
        showToast(
          `已复制为${target ? '站内共享' : '私密'}收藏夹`,
          'success'
        );
        // 复制出来的那份归我 —— 直接带用户去管理它的页面
        window.location.href = `/favorite/mine/${data.favorite.id}`;
      } else {
        showToast(data.message || '复制失败', 'error');
      }
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function rename() {
    setBusy(true);
    try {
      const res = await fetch(`/api/favorites/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ title: name }),
      });
      const data = await res.json();
      if (data.code === 200) {
        showToast('已改名', 'success');
        setRenaming(false);
        window.location.reload();
      } else {
        showToast(data.message || '改名失败', 'error');
      }
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: '删除收藏夹',
      message: `确定删除收藏夹「${title}」吗？其中的文章不会被删除。`,
      confirmText: '删除',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/favorites/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.code === 200) {
        showToast('已删除', 'success');
        window.location.href = redirectTo ?? '/favorite';
      } else {
        showToast(data.message || '删除失败', 'error');
      }
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="favorite-actions">
        <button type="button" className="read-btn" aria-expanded={copyOpen} onClick={() => setCopyOpen(value => !value)}>复制新收藏夹</button>
        {copyOpen && <>
        {/* 复制：两个方向都给。从公开复制成私密（「我把它收起来」）与从私密复制成公开
            （「我决定把它公开」）都是常见诉求，所以不做成「切换」，而是两颗并列的按钮。 */}
        <button type="button" className="read-btn" disabled={busy} onClick={() => void copy(false)}>
          <Lock aria-hidden="true" size={14} /> 复制为私密收藏夹
        </button>
        <button type="button" className="read-btn" disabled={busy} onClick={() => void copy(true)}>
          <Globe aria-hidden="true" size={14} /> 复制为站内共享收藏夹
        </button>

        <p className="favorite-snapshot-note">复制当前文章清单，两份收藏夹之后不会同步。</p>
        </>}

        {/* 二维码只对站内共享收藏夹出现 —— 私密收藏夹在库里没有 6 位句柄，生成不出可分享的码 */}
        {isPublic && publicId && (
          <PosterModal
            label={
              <>
                <QrCode aria-hidden="true" size={14} /> 分享二维码
              </>
            }
            src={`/api/poster/favorite/${publicId}`}
            downloadName={`聪明山-收藏夹-${title}.png`}
            title="收藏夹分享二维码"
            hint="扫码后需以成员账号登录。"
            triggerClassName="read-btn"
          />
        )}

        {mode === 'mine' && (
          <>
            <a className="read-btn" href={`/api/favorites/${id}/export`}>
              <Download aria-hidden="true" size={14} /> 导出 JSON
            </a>
            <button
              type="button"
              className="read-btn"
              disabled={busy}
              onClick={() => {
                setRenaming((v) => !v);
                setTimeout(() => inputRef.current?.focus(), 0);
              }}
            >
              <Pencil aria-hidden="true" size={14} /> 改名
            </button>
            <button type="button" className="read-btn favorite-delete-btn" disabled={busy} onClick={() => void remove()}>
              <Trash2 aria-hidden="true" size={14} /> 删除
            </button>
          </>
        )}

      </div>


      {mode === 'mine' && renaming && (
        <div className="favorite-picker__new" style={{ marginTop: '0.75rem' }}>
          <input
            ref={inputRef}
            className="favorite-picker__input"
            type="text"
            value={name}
            maxLength={FAVORITE_TITLE_MAX}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="button" className="btn btn-primary-solid" disabled={busy} onClick={() => void rename()}>
            保存
          </button>
        </div>
      )}
    </>
  );
}
