'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { safeNextPath } from '@/lib/safe-url';
import PasswordInput from '@/app/components/PasswordInput';
import ButtonSpinner from '@/app/components/ButtonSpinner';
import { beginNavigation } from '@/app/components/navigation-progress';
import { focusInvalidField, showToast } from '@/app/components/toast';

// 登录页 — 样式结构：auth-page > .container > register-container > register-header
export default function LoginPage() {
  const router = useRouter();
  const [next, setNext] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNext(new URLSearchParams(window.location.search).get('next') || '');
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim()) {
      focusInvalidField(usernameRef.current, '请输入用户名', 'warning');
      return;
    }
    if (!password) {
      focusInvalidField(passwordRef.current, '请输入密码', 'warning');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (data.code === 200) {
        showToast(data.message || '登录成功！正在跳转...', 'success');
        beginNavigation('route');
        router.push(safeNextPath(next));
        router.refresh();
      } else {
        focusInvalidField(passwordRef.current, data.message || '登录失败，请检查用户名和密码', 'error');
      }
    } catch {
      showToast('网络错误，请稍后重试', 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="container">
        <div className="register-container fade-enter">
          <div className="register-header">
            <h2><span className="icon icon-person" aria-hidden="true"></span> 用户登录</h2>
          </div>

          <form id="loginForm" onSubmit={submit} noValidate>
            <input type="hidden" name="next" value={next} />
            <div className="form-group">
              <label htmlFor="username" className="form-label">用户名</label>
              <input
                ref={usernameRef}
                type="text"
                className="form-control"
                id="username"
                name="username"
                placeholder="请输入用户名"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="password" className="form-label">密码</label>
              <PasswordInput
                ref={passwordRef}
                className="form-control"
                id="password"
                name="password"
                placeholder="请输入密码"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
              />
            </div>

            <button
              type="submit"
              className="button button-primary-solid"
              style={{ width: '100%', marginTop: 20 }}
              disabled={loading}
              aria-busy={loading || undefined}
              id="submitBtn"
            >
              {loading ? <ButtonSpinner /> : null}
              <span id="submitText">
                {!loading && <span className="icon icon-box-arrow-right" aria-hidden="true"></span>}{' '}
                {loading ? '登录中…' : '立即登录'}
              </span>
            </button>
          </form>

          <div className="login-link">
            <p className="text-muted">没有账号？ <Link href={next ? `/register?next=${encodeURIComponent(safeNextPath(next))}` : '/register'} className="text-primary">立即注册</Link></p>
          </div>
        </div>
      </div>
    </div>
  );
}