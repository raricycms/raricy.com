'use client';

// 剪贴板详情的客户端交互层：把页面上原来靠原生 JS 做的交互用 React 等价实现。
//   - 行内 ID 复制按钮（.clipboard-detail__header__inline-copy）
//   - 底部操作栏（编辑 / 删除 / 复制正文 / 返回主页 / 返回上页）
import Link from 'next/link';
import { Check, Copy } from 'lucide-react';
import { confirmDialog } from '@/app/components/confirm';
import { showToast } from '@/app/components/toast';
import { useCopyFeedback } from '@/app/components/CopyButton';

// 行内 ID 复制按钮（就地 Copy → ✓ 反馈，1.5s 自动复位）
export function ClipIdCopyButton({ text }: { text: string }) {
  const { copied, copy } = useCopyFeedback(1500);
  return (
    <button
      type="button"
      className={`clipboard-detail__header__inline-copy${copied ? ' is-copied' : ''}`}
      data-copy={text}
      title="复制ID"
      onClick={() => void copy(text, '复制失败，请手动复制')}
    >
      {copied ? (
        <Check size={12} strokeWidth={2.2} aria-hidden="true" />
      ) : (
        <Copy size={12} strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>{copied ? '已复制' : '复制'}</span>
    </button>
  );
}

// 底部操作栏
export function ClipActions({
  clipId,
  content,
  isAuthor,
  canDelete,
}: {
  clipId: string;
  content: string;
  isAuthor: boolean;
  canDelete: boolean;
}) {
  const { copied, copy } = useCopyFeedback(1500);

  // 删除（确认 → DELETE /api/clipboard/:id → 成功回主页）
  const handleDelete = async () => {
    const ok = await confirmDialog({
      title: '删除剪贴板',
      message: '确认要删除吗？',
      confirmText: '确认删除',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/clipboard/${clipId}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('删除成功！', 'success');
        window.location.href = '/clipboard';
      } else {
        showToast('删除失败qaq', 'error');
      }
    } catch (err) {
      showToast('删除失败qaq', 'error');
      console.error('删除失败:', err);
    }
  };

  return (
    <div className="clipboard-detail__actions">
      {isAuthor && (
        <button
          type="button"
          className="action-button primary"
          onClick={() => window.open(`${window.location.pathname}/edit`)}
        >
          编辑文章
        </button>
      )}
      {canDelete && (
        <button type="button" className="action-button danger" onClick={handleDelete}>
          删除文章
        </button>
      )}
      <button
        type="button"
        className={`action-button${copied ? ' is-copied' : ''}`}
        onClick={() => void copy(content, '内容读取失败')}
      >
        {copied ? '已复制' : '复制正文'}
      </button>
      <Link href="/clipboard" className="action-button">
        返回云剪贴板主页
      </Link>
      <button type="button" className="action-button" onClick={() => history.back()}>
        返回上页
      </button>
    </div>
  );
}
