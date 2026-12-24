'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy } from 'lucide-react';
import { showToast } from '@/app/components/toast';
import { useCopyFeedback } from '@/app/components/CopyButton';

// 投票跳转输入
export function VoteRedirect() {
  const router = useRouter();
  const [value, setValue] = useState('');

  const go = () => {
    const v = value.trim();
    if (v !== '') router.push(`/vote/${encodeURIComponent(v)}`);
    else showToast('请输入投票 ID', 'warning');
  };

  return (
    <div className="vote-navigation__search">
      <input
        type="text"
        className="search-input"
        placeholder="输入投票 ID 跳转……"
        id="target_link"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) go();
        }}
      />
      <button
        type="button"
        className="search-button"
        id="redirect"
        onClick={go}
      >
        前往
      </button>
    </div>
  );
}

// 复制投票 ID（就地 Copy → ✓ 反馈，不刷全局 Toast）
export function VoteCopyButton({ id }: { id: string }) {
  const { copied, copy } = useCopyFeedback(1500);

  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    void copy(id, '复制失败：' + id);
  };

  return (
    <button
      type="button"
      className={`vote-item__copy-btn${copied ? ' is-copied' : ''}`}
      onClick={handleCopy}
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