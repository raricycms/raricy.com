import type { Metadata } from 'next';
import Schulte from '@/games/schulte/Schulte';

export const metadata: Metadata = {
  title: '舒尔特方格 · 聪明山',
  description:
    '5×5 至 8×8 的舒尔特方格：经典、动态旋转、倒序与双色交替四种玩法，记录用时与失误。',
};

export default function SchultePage() {
  return <Schulte />;
}
