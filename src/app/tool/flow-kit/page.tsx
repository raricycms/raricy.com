import type { Metadata } from 'next';
import FlowKitLab from './FlowKitLab';

export const metadata: Metadata = {
  title: 'Flow Kit 试验台',
  description: '用两份本地演示体验 ReactiveMD 的场景、选择与条件分支。',
  robots: { index: false, follow: false },
};

export default function FlowKitPage() {
  return <FlowKitLab />;
}
