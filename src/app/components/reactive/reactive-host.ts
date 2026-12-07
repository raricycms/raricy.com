'use client';

// ─────────────────────────────────────────────────────────────────────────────
// reactive-host.ts — ReactiveMD React 宿主（组件包实现侧）
//
// 编译侧清单在 `src/lib/reactive/host-components.ts`（纯数据，可进 Worker）；
// 这里把同一批清单配上 React 实现。两边的 config key 必须一致，否则渲染器
// 会拒绝编译产物 —— 有单测守着。
// ─────────────────────────────────────────────────────────────────────────────

import { createReactHost } from 'reactive-md/react';
import { cattcaPackage } from '@/lib/reactive/cattca-package/view';
import { siteEmbedPackage } from './site-embed-package';

export const REACTIVE_HOST = createReactHost({
  packages: [cattcaPackage, siteEmbedPackage],
});
