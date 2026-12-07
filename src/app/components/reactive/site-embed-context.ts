'use client';

// ─────────────────────────────────────────────────────────────────────────────
// site-embed-context.ts — 宿主数据进入 SDK 组件的唯一通道
//
// `reactConfig` 与旧 `hostData` / `hostRenderer` 互斥，而 site-embed 的卡片数据
// 仍是按读者权限解析出来的 JSON。这里用 React context 把它交给组件包渲染器：
// 数据不进入编译产物，也不跨文档复用。
// ─────────────────────────────────────────────────────────────────────────────

import { createContext, useContext } from 'react';
import type { LocalReactConfig } from 'reactive-md/react';
import type { SiteHostData } from '@/lib/reactive/ref-types';

export interface SiteEmbedHostValue {
  hostData: SiteHostData;
  /** 编辑器预览：看得见、点不动，不发任何业务写请求。 */
  preview: boolean;
  /** 导出时把嵌套子文档的图片替换成 data URL；阅读页不传。 */
  imageResolver?: (url: string) => string | null;
  /** 嵌套内联子文档与父文档共用同一份组件配置。 */
  reactConfig: LocalReactConfig;
}

export const SiteEmbedContext = createContext<SiteEmbedHostValue | null>(null);

export function useSiteEmbedHost(): SiteEmbedHostValue {
  const value = useContext(SiteEmbedContext);
  if (!value) throw new Error('site-embed 组件必须在 CompiledDocumentView 内渲染');
  return value;
}
