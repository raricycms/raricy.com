'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, ExternalLink, Music, Trash2 } from 'lucide-react';
import MediaDropZone from '@/app/components/MediaDropZone';
import UploadProgress from '@/app/components/UploadProgress';
import EmptyState from '@/app/components/EmptyState';
import { copyToClipboard } from '@/app/components/CopyButton';
import { showToast } from '@/app/components/toast';
import { confirmDialog } from '@/app/components/confirm';
import { maxBytesLabel, useMediaUpload } from '@/app/components/useMediaUpload';

// 与服务端 ALLOWED_AUDIO_MIMETYPES 对应（那里还有 audio/x-m4a 等别名，
// 但 accept 写规范形就够 —— 浏览器按扩展名/类型自己会匹配）
const ACCEPT = 'audio/mpeg,audio/mp4,audio/ogg,.mp3,.m4a,.ogg,.opus';
/**
 * 单文件上限 —— 必须与 src/lib/audio-upload.ts 的 `MAX_AUDIO_SIZE` 相等。那边依赖
 * node:fs / node:crypto，客户端组件不能 import，所以这里是一份**镜像常量**（图床侧同样是
 * image-client.ts 的 `MAX_IMAGE_BYTES` 对着服务端 `MAX_IMAGE_SIZE`）。改任一侧都要同步。
 */
const MAX_BYTES = 10 * 1024 * 1024;

export default function AudioUploader() {
  // 音频不传 buildPayload：不做转码，也没有 compress 这类额外字段。
  const { drag, setDrag, phase, uploadFile } = useMediaUpload({
    endpoint: '/api/audio',
    maxBytes: MAX_BYTES,
  });

  return (
    <>
      {/* Upload zone —— 与图床共用 image-hosting-upload* 那套外壳样式，
          差别只在文案与**没有压缩复选框**（音频不做转码，见 audio-upload.ts） */}
      <MediaDropZone
        id="audio-upload-zone"
        fileInputId="audio-file-input"
        accept={ACCEPT}
        drag={drag}
        onDragChange={setDrag}
        onFiles={uploadFile}
        title="拖拽音频到此处，或点击上传"
        hint={`支持 MP3 / M4A / OGG，单文件上限 ${maxBytesLabel(MAX_BYTES)}`}
        icon={
          <svg
            className="image-hosting-upload__icon"
            viewBox="0 0 24 24"
            width="48"
            height="48"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M9 18V5l12-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="18" cy="16" r="3" />
          </svg>
        }
      />

      {/* Upload progress */}
      <UploadProgress
        id="audio-upload-progress"
        fillId="audio-progress-fill"
        textId="audio-progress-text"
        phase={phase}
      />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// AudioGallery — 音频卡片网格
//   · 每张卡自带播放器（<audio controls>，走 Range 现取）
//   · 复制音频ID / 新窗口打开 / 删除（confirm → DELETE → 移除卡片 + toast）
//
// 与 ImageGallery 的差别：**没有预览模态框**。图片需要放大来看，音频点一下
// 就在卡片里播了，再弹一层只是多一次点击。
// ─────────────────────────────────────────────────────────────────────────────

export interface GalleryAudio {
  id: string;
  filename: string;
  fileSize: number;
}

export function AudioGallery({ items }: { items: GalleryAudio[] }) {
  const router = useRouter();
  const [list, setList] = useState<GalleryAudio[]>(items);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 服务端数据变化时（router.refresh 后）同步本地列表
  useEffect(() => {
    setList(items);
  }, [items]);

  function copyId(audioId: string) {
    void copyToClipboard(audioId).then((ok) => {
      if (!ok) {
        showToast('复制失败，请手动复制', 'error');
        return;
      }
      setCopiedId(audioId);
      setTimeout(() => setCopiedId((cur) => (cur === audioId ? null : cur)), 1500);
    });
  }

  async function deleteAudio(audioId: string) {
    const ok = await confirmDialog({
      title: '删除音频',
      message: '确定删除这段音频吗？',
      confirmText: '删除',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const resp = await fetch(`/api/audio/${audioId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const result = await resp.json();
      if (result.code === 200) {
        setList((prev) => prev.filter((i) => i.id !== audioId));
        showToast('已删除', 'success');
        router.refresh();
      } else {
        showToast(result.message || '删除失败', 'error');
      }
    } catch {
      showToast('网络错误', 'error');
    }
  }

  return (
    <div className="image-hosting-grid" id="audio-grid">
      {list.length === 0 ? (
        <div className="image-hosting-grid__empty">
          <EmptyState
            icon={Music}
            title="还没有上传音频"
            description="点击上方区域开始上传"
          />
        </div>
      ) : (
        list.map((a) => (
          <div key={a.id} className="image-hosting-card" id={`audio-card-${a.id}`}>
            <div className="audio-hosting-card__player">
              {/* 不设 preload="none"：要让用户看见时长。Range 支持让这一次
                  探测只取容器头部那几百字节，不是整份文件。 */}
              <audio controls preload="metadata" src={`/api/audio/${a.id}/raw`} />
            </div>
            <div className="image-hosting-card__info">
              <span className="image-hosting-card__name" title={a.filename}>
                {a.filename}
              </span>
              <span className="image-hosting-card__size numeric">
                {(a.fileSize / 1024 / 1024).toFixed(2)} MB
              </span>
            </div>
            <div className="image-hosting-card__id" title="音频ID">
              {a.id}
            </div>
            <div className="image-hosting-card__actions">
              <button
                type="button"
                className={`image-hosting-card__btn${copiedId === a.id ? ' is-copied' : ''}`}
                onClick={() => copyId(a.id)}
                aria-label={copiedId === a.id ? '已复制音频ID' : '复制音频ID'}
                data-tooltip={copiedId === a.id ? '已复制' : '复制音频ID'}
              >
                {copiedId === a.id ? (
                  <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
              <a
                className="image-hosting-card__btn"
                href={`/api/audio/${a.id}/raw`}
                target="_blank"
                rel="noreferrer"
                aria-label="新窗口打开"
                data-tooltip="新窗口打开"
              >
                <ExternalLink size={16} strokeWidth={1.75} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="image-hosting-card__btn image-hosting-card__btn--danger"
                onClick={() => deleteAudio(a.id)}
                aria-label="删除"
                data-tooltip="删除"
              >
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
