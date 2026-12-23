'use client';

// 剪贴板详情的客户端交互层：把页面上原来靠原生 JS 做的交互用 React 等价实现。
//   - 行内 ID 复制按钮（.clipboard-detail__header__inline-copy）
//   - 底部操作栏（编辑 / 删除 / 复制正文 / 返回主页 / 返回上页）
import Link from 'next/link';
import { useState } from 'react';
import { confirmDialog } from '@/app/components/confirm';
import { showToast } from '@/app/components/toast';

// 通用文本复制 + 按钮反馈（navigator.clipboard，不可用时落到 execCommand）
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 落到 fallback */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-999999px';
    ta.style.top = '-999999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

// 行内 ID 复制按钮（复制成功后短暂显示"已复制"）
export function ClipIdCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="clipboard-detail__header__inline-copy"
      data-copy={text}
      title="复制ID"
      disabled={copied}
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } else {
          showToast('复制失败，请手动复制', 'error');
        }
      }}
    >
      {copied ? '已复制' : '复制'}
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
  const [copied, setCopied] = useState(false);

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

  const handleCopyContent = async () => {
    if (await copyText(content)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else {
      showToast('内容读取失败', 'error');
    }
  };

  return (
    <div className="clipboard-detail__actions">
      {isAuthor && (
        <button
          className="action-button primary"
          onClick={() => window.open(`${window.location.pathname}/edit`)}
        >
          编辑文章
        </button>
      )}
      {canDelete && (
        <button className="action-button danger" onClick={handleDelete}>
          删除文章
        </button>
      )}
      <button className="action-button" disabled={copied} onClick={handleCopyContent}>
        {copied ? '已复制' : '复制正文'}
      </button>
      <Link href="/clipboard" className="action-button">
        返回云剪贴板主页
      </Link>
      <button className="action-button" onClick={() => history.back()}>
        返回上页
      </button>
    </div>
  );
}
