'use client';

// 统一密码输入框：内嵌 50% 圆形无边框显隐眼按钮（44px 隐形触控热区），
// 透明透传全部原生 <input> 属性与 ref，适配 .form-control / .settings-input。

import { useState, type InputHTMLAttributes, type Ref } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  ref?: Ref<HTMLInputElement>;
  wrapperClassName?: string;
}

export default function PasswordInput({
  className = 'form-control',
  wrapperClassName,
  disabled,
  ref,
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className={`password-field${wrapperClassName ? ` ${wrapperClassName}` : ''}`}>
      <input
        {...rest}
        ref={ref}
        type={visible ? 'text' : 'password'}
        disabled={disabled}
        className={`${className} password-field__input`}
      />
      <button
        type="button"
        className={`password-field__toggle${visible ? ' is-visible' : ''}`}
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={visible ? '隐藏密码' : '显示密码'}
        aria-pressed={visible}
      >
        {visible ? (
          <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Eye size={16} strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
