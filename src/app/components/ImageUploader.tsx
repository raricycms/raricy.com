'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, ExternalLink, Image as ImageIcon, Trash2 } from 'lucide-react';
import { IMAGE_ACCEPT, MAX_IMAGE_BYTES, prepareImageFile } from '@/lib/image-client';
import MediaDropZone from '@/app/components/MediaDropZone';
import UploadProgress from '@/app/components/UploadProgress';
import EmptyState from '@/app/components/EmptyState';
import { copyToClipboard } from '@/app/components/CopyButton';
import { showToast } from '@/app/components/toast';
import { confirmDialog } from '@/app/components/confirm';
import { maxBytesLabel, useMediaUpload, type UploadPayload } from '@/app/components/useMediaUpload';

const ACCEPT = `${IMAGE_ACCEPT},image/svg+xml`;
const MAX_BYTES = MAX_IMAGE_BYTES;

/**
 * 图床侧的全部差异打包在这里，公共 hook 因此不认识图片语义：图床页是**唯一**允许 SVG
 * 的入口（raw 路由对 SVG 强制附件下载，安全）；HEIC 就地转 JPEG（服务端没有 HEVC 解码器），
 * 转换后未必更小，仍要再卡一次上限；compress 复选框非受控，值必须在提交那一刻读，所以
 * 按 getter 传进来。
 *
 * prepareImageFile 会把「读不到 / 转不了」resolve 成 { ok:false }；再包一层 catch 是因为
 * 它还调了浏览器 API，真抛出来没人接时表现就是「点了上传，界面毫无反应」。
 */
export async function buildImagePayload(
  file: File,
  compress: () => boolean
): Promise<UploadPayload> {
  let prepared: Awaited<ReturnType<typeof prepareImageFile>>;
  try {
    prepared = await prepareImageFile(file, { allowSvg: true });
  } catch {
    return { ok: false, message: '图片读取失败，请重试' };
  }
  if (!prepared.ok) return prepared;
  if (prepared.file.size > MAX_BYTES) {
    return { ok: false, message: `图片转换后仍超过 ${maxBytesLabel(MAX_BYTES)}，请先压缩或缩小尺寸` };
  }
  return { ok: true, file: prepared.file, fields: { compress: compress() ? '1' : '0' } };
}

export default function ImageUploader() {
  const compressRef = useRef<HTMLInputElement>(null);
  const { drag, setDrag, phase, uploadFile } = useMediaUpload({
    endpoint: '/api/images',
    maxBytes: MAX_BYTES,
    buildPayload: (file) => buildImagePayload(file, () => compressRef.current?.checked ?? false),
  });

  return (
    <>
      {/* Upload zone */}
      <MediaDropZone
        id="upload-zone"
        fileInputId="file-input"
        accept={ACCEPT}
        drag={drag}
        onDragChange={setDrag}
        onFiles={uploadFile}
        title="拖拽图片到此处，或点击上传"
        hint={`支持 PNG / JPEG / GIF / WebP / SVG，单文件上限 ${maxBytesLabel(MAX_BYTES)}；iPhone 的 HEIC 会自动转成 JPEG`}
        icon={
          <svg className="image-hosting-upload__icon" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        }
      >
        {/* 图床专属：压缩开关（音频不做转码，没有这一项） */}
        <label className="image-hosting-upload__compress" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            className="form-check-input"
            id="compress-toggle"
            ref={compressRef}
            defaultChecked
          />{' '}
          压缩图片（减小文件体积，轻微损失画质）
        </label>
      </MediaDropZone>

      {/* Upload progress */}
      <UploadProgress
        id="upload-progress"
        fillId="progress-fill"
        textId="progress-text"
        phase={phase}
      />
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ImageGallery — 图片网格 + 预览模态框
//   · 卡片点击 → 打开预览模态框
//   · 复制图片ID（复制后按钮图标切为对勾，1.5s 复原）
//   · 新窗口打开 / 删除（confirm → DELETE → 移除卡片 + toast）
//   · 模态框：点击遮罩关闭、Esc 关闭、复制图片ID（文案切「已复制」1.5s）
// ─────────────────────────────────────────────────────────────────────────────

export interface GalleryImage {
  id: string;
  filename: string;
  fileSize: number;
}

interface PreviewState {
  url: string;
  name: string;
  id: string;
}

export function ImageGallery({ images, isOwner = false }: { images: GalleryImage[]; isOwner?: boolean }) {
  const router = useRouter();
  const [list, setList] = useState<GalleryImage[]>(images);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewCopied, setPreviewCopied] = useState(false);

  // 服务端数据变化时（router.refresh 后）同步本地列表
  useEffect(() => {
    setList(images);
  }, [images]);

  // Esc 关闭预览
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setPreview(null);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function copyLink(imageId: string) {
    void copyToClipboard(imageId).then((ok) => {
      if (!ok) {
        showToast('复制失败，请手动复制', 'error');
        return;
      }
      setCopiedId(imageId);
      setTimeout(() => setCopiedId((cur) => (cur === imageId ? null : cur)), 1500);
    });
  }

  function copyPreviewLink() {
    if (!preview) return;
    void copyToClipboard(preview.id).then((ok) => {
      if (!ok) {
        showToast('复制失败，请手动复制', 'error');
        return;
      }
      setPreviewCopied(true);
      setTimeout(() => setPreviewCopied(false), 1500);
    });
  }

  function showPreview(img: GalleryImage) {
    setPreview({ url: `/api/images/${img.id}/raw`, name: img.filename, id: img.id });
    setPreviewCopied(false);
  }

  async function deleteImage(imageId: string) {
    const ok = await confirmDialog({
      title: '删除图片',
      message: '确定删除这张图片吗？',
      confirmText: '删除',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const resp = await fetch(`/api/images/${imageId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const result = await resp.json();
      if (result.code === 200) {
        setList((prev) => prev.filter((i) => i.id !== imageId));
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
    <>
      <div className="image-hosting-grid" id="image-grid">
        {list.length === 0 ? (
          <div className="image-hosting-grid__empty">
            <EmptyState
              icon={ImageIcon}
              title="还没有上传图片"
              description="点击上方区域开始上传"
            />
          </div>
        ) : (
          list.map((img) => (
            <div key={img.id} className="image-hosting-card" id={`card-${img.id}`}>
              <div className="image-hosting-card__preview" onClick={() => showPreview(img)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/images/${img.id}/raw`} alt={img.filename} loading="lazy" />
              </div>
              <div className="image-hosting-card__info">
                <span className="image-hosting-card__name" title={img.filename}>{img.filename}</span>
                <span className="image-hosting-card__size numeric">{(img.fileSize / 1024).toFixed(1)} KB</span>
              </div>
              <div className="image-hosting-card__id" title="图片ID">{img.id}</div>
              <div className="image-hosting-card__actions">
                <button
                  type="button"
                  className={`image-hosting-card__btn${copiedId === img.id ? ' is-copied' : ''}`}
                  onClick={() => copyLink(img.id)}
                  aria-label={copiedId === img.id ? '已复制图片ID' : '复制图片ID'}
                  data-tooltip={copiedId === img.id ? '已复制' : '复制图片ID'}
                >
                  {copiedId === img.id ? (
                    <Check size={16} strokeWidth={2.2} aria-hidden="true" />
                  ) : (
                    <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>
                <a
                  className="image-hosting-card__btn"
                  href={`/api/images/${img.id}/raw`}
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
                  onClick={() => deleteImage(img.id)}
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

      {/* Preview modal */}
      <div
        className="image-hosting-preview"
        id="preview-modal"
        style={{ display: preview ? 'flex' : 'none' }}
        onClick={() => setPreview(null)}
      >
        <div className="image-hosting-preview__content" onClick={(e) => e.stopPropagation()}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img id="preview-img" src={preview.url} alt={preview.name} /> : null}
          <div className="image-hosting-preview__info">
            <span id="preview-name">{preview?.name ?? ''}</span>
            <div className="image-hosting-preview__actions">
              <button
                type="button"
                className={`image-hosting-preview__btn${previewCopied ? ' is-copied' : ''}`}
                id="preview-copy-btn"
                onClick={copyPreviewLink}
              >
                {previewCopied ? (
                  <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                ) : (
                  <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{previewCopied ? '已复制' : '复制图片ID'}</span>
              </button>
              {/* owner 专属：图片管理（/image/admin 图床专属管理页）。 */}
              {isOwner && (
                <a className="image-hosting-preview__btn image-hosting-preview__btn--secondary" href="/image/admin">
                  图片管理
                </a>
              )}
            </div>
          </div>
          <button type="button" className="image-hosting-preview__close" aria-label="关闭预览" onClick={() => setPreview(null)}>
            &times;
          </button>
        </div>
      </div>
    </>
  );
}
