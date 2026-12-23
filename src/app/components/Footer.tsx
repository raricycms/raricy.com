import Link from 'next/link';
import type { ReactNode } from 'react';

// 页脚 — site-footer / site-footer-container / site-footer-row / social-links 布局
export default function Footer({ children }: { children?: ReactNode }) {
  return (
    <footer className="site-footer">
      <div className="site-footer-container">
        <div className="site-footer-row">
          <div className="site-footer-left">
            <h5>聪明山 Raricy.com</h5>
            <div style={{ marginBottom: '0.5rem', fontSize: '0.85rem' }}>
              <Link href="/terms" style={{ color: 'var(--color-text-secondary)', textDecoration: 'none' }}>
                用户协议
              </Link>
              <span aria-hidden="true" style={{ margin: '0 0.5rem', color: 'var(--color-border)' }}>|</span>
              <Link href="/privacy" style={{ color: 'var(--color-text-secondary)', textDecoration: 'none' }}>
                隐私政策
              </Link>
              <span aria-hidden="true" style={{ margin: '0 0.5rem', color: 'var(--color-border)' }}>|</span>
              {/* 管理公示属于站务信息，入口对所有人保留；/audit 自己校验 core+。 */}
              <Link href="/audit" style={{ color: 'var(--color-text-secondary)', textDecoration: 'none' }}>
                管理公示
              </Link>
              <span aria-hidden="true" style={{ margin: '0 0.5rem', color: 'var(--color-border)' }}>|</span>
              {/* 文档索引 /docs —— 站内所有文档（使用指南 / 机器人接口 / 开发运维）
                  的唯一入口。挂在页脚而不是顶栏：顶栏保留站内四个内容区，
                  文档是给站外读者的（机器人开发者、自部署的人）。 */}
              <Link href="/docs" style={{ color: 'var(--color-text-secondary)', textDecoration: 'none' }}>
                文档
              </Link>
            </div>
            {children && <div>{children}</div>}
          </div>
          <div className="site-footer-right">
            <div className="social-links">
              <a href="https://github.com/raricycms/raricy.com" aria-label="GitHub">
                <span className="icon icon-github" aria-hidden="true"></span>
              </a>
              <a href="/contact" aria-label="联系本站">
                <span className="icon icon-chat-dots_new" aria-hidden="true"></span>
              </a>
              <a href="mailto:raricycms@gmail.com" aria-label="Email">
                <span className="icon icon-envelope" aria-hidden="true"></span>
              </a>
            </div>
            {/* 类名是 FooterCopyOverride 的契约：文章 / 剪贴板详情页用它把这一行改成
                「版权归原作者」。**别把链接/图标放进这个 p** —— 覆写是整段 textContent
                替换（会拍平子结构），恢复时也只还原纯文本。 */}
            <p className="footer-copy">
              © 2026 聪明山. All rights reserved.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
