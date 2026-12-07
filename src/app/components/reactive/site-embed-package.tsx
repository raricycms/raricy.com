'use client';

// ─────────────────────────────────────────────────────────────────────────────
// site-embed-package.tsx — 站内引用卡片的 SDK 组件包装
//
// `site-embed` 节点由 ref-adapter 在引用展开时合成，数据（hostData）仍按读者
// 权限单独解析。渲染器从 React context 取数据，再交给既有 `SiteEmbedView`；
// 这样正文渲染整体使用 `reactConfig`，而引用数据不进入编译产物。
// ─────────────────────────────────────────────────────────────────────────────

import type { ReactNode } from 'react';
import type { LocalNode } from 'reactive-md';
import {
  defineReactComponentPackage,
  type LocalComponentContext,
} from 'reactive-md/react';
import {
  SITE_EMBED_DEFINITION,
  SITE_EMBED_TAG,
} from '@/lib/reactive/host-components';
import { SiteEmbedView } from './SiteEmbedView';
import { useSiteEmbedHost } from './site-embed-context';

function readRef(context: LocalComponentContext): { kind: string; ref: string } {
  const kind = context.props.kind;
  const ref = context.props.ref;
  if (typeof kind === 'string' && typeof ref === 'string') return { kind, ref };
  const attrs = context.content.attrs;
  return { kind: attrs.kind ?? '', ref: attrs.ref ?? '' };
}

function SiteEmbedPackageView(context: LocalComponentContext): ReactNode {
  const host = useSiteEmbedHost();
  const { kind, ref } = readRef(context);
  const node: LocalNode = {
    type: 'hostComponent',
    id: context.content.id,
    name: SITE_EMBED_TAG,
    hostForm: 'leaf',
    attrs: { kind, ref },
    range: context.content.range,
  };
  const data = kind && ref ? host.hostData[`${kind}:${ref}`] : undefined;
  return SiteEmbedView(node, data, { mode: context.mode, preview: host.preview });
}

export const siteEmbedPackage = defineReactComponentPackage({
  ...SITE_EMBED_DEFINITION,
  render: SiteEmbedPackageView,
});
