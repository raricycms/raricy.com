'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { showToast } from '@/app/components/toast';
import { confirmDialog } from '@/app/components/confirm';

export interface AdminAudioRow {
  id: string;
  filename: string;
  authorName: string | null;
  fileSize: number;
  createdAt: string; // 已在服务端按 UTC+8 墙上时间格式化为 'YYYY-MM-DD HH:MM:SS'（见 lib/format.ts）
}

// 音频床管理表格 + 站长硬删除交互。
//   · 「永久删除」→ confirm → DELETE /api/audio/admin/:id → 移除行 + toast
//
// 与 ImageAdminTable 唯一的差别在预览列：那边是一张缩略图，这边是播放器，
// 且**必须 preload="none"** —— 一页 30 行，metadata 预载就是 30 次 Range 请求，
// 只为显示一个没人看的时长。
export default function AudioAdminTable({ items }: { items: AdminAudioRow[] }) {
  const router = useRouter();
  const [list, setList] = useState<AdminAudioRow[]>(items);

  // R3-372：翻页 / 刷新后以 props 为权威，避免继续显示（并删除）上一页的行。
  useEffect(() => {
    setList(items);
  }, [items]);

  async function hardDelete(audioId: string, filename: string) {
    const ok = await confirmDialog({
      title: '永久删除音频',
      message: `确定永久删除 "${filename}" 吗？\n此操作不可撤销，将删除文件及记录。`,
      confirmText: '永久删除',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const resp = await fetch(`/api/audio/admin/${audioId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const result = await resp.json();
      if (result.code === 200) {
        setList((prev) => prev.filter((i) => i.id !== audioId));
        showToast('已永久删除', 'success');
        router.refresh();
      } else {
        showToast(result.message || '删除失败', 'error');
      }
    } catch {
      showToast('网络错误', 'error');
    }
  }

  return (
    <div className="image-hosting-admin-table-wrap">
      <table className="image-hosting-admin-table">
        <thead>
          <tr>
            <th>试听</th>
            <th>文件名</th>
            <th>上传者</th>
            <th>大小</th>
            <th>时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.id} id={`row-${a.id}`}>
              <td>
                <audio
                  controls
                  preload="none"
                  src={`/api/audio/${a.id}/raw`}
                  className="audio-admin-row__player"
                />
              </td>
              <td>
                <a
                  href={`/api/audio/${a.id}/raw`}
                  target="_blank"
                  rel="noreferrer"
                  className="image-hosting-admin-filename"
                  title={a.filename}
                >
                  {a.filename}
                </a>
              </td>
              <td>{a.authorName}</td>
              <td className="numeric">{(a.fileSize / 1024 / 1024).toFixed(2)} MB</td>
              <td className="numeric">{a.createdAt}</td>
              <td>
                <button
                  className="image-hosting-card__btn image-hosting-card__btn--danger"
                  onClick={() => hardDelete(a.id, a.filename)}
                >
                  永久删除
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
