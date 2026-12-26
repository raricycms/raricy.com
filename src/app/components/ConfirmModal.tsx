'use client';

// 通用确认弹窗（基于统一 720ms 升落 Modal）。
// 严格遵守方案 B：每个弹窗最多 1 枚实底终结按钮（primary-solid / danger-solid），
// 取消按钮使用无边框次级按钮（btn-secondary）。

import { useRef } from 'react';
import ButtonSpinner from './ButtonSpinner';
import Modal from './Modal';

export interface ConfirmModalProps {
  open: boolean;
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  open,
  title = '请确认',
  message,
  confirmText = '确定',
  cancelText = '取消',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title={title}
      size="sm"
      role="alertdialog"
      closeOnBackdrop={!busy}
      closeOnEsc={!busy}
      showCloseButton={!busy}
      initialFocusRef={tone === 'danger' ? cancelRef : confirmRef}
      className="confirm-modal"
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-secondary confirm-modal__cancel"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelText}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`btn ${tone === 'danger' ? 'btn-danger-solid' : 'btn-primary-solid'} confirm-modal__confirm`}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={onConfirm}
          >
            {busy ? <ButtonSpinner /> : null}
            <span>{confirmText}</span>
          </button>
        </>
      }
    >
      <p className="confirm-modal__message">{message}</p>
    </Modal>
  );
}
