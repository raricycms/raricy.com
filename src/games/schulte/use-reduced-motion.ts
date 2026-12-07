'use client';

import { useEffect, useState } from 'react';

/** 减少动态效果时，动态模式不再滑动，改为停留整段时长后直接换位；玩法与计时都不变。 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}
