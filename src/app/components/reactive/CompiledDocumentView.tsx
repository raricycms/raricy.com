'use client';

import 'reactive-md/screen.css';

import { useEffect, useMemo, useState } from 'react';
import { createLocalRuntime, type LocalDocument, type LocalRuntime } from 'reactive-md';
import {
  LocalDocumentView,
  type LocalDocumentViewProps,
} from 'reactive-md/react/unstyled';
import type { LocalReactConfig } from 'reactive-md/react';
import { reactiveUrlPolicy } from '@/lib/reactive/url-policy';
import type { SiteHostData } from '@/lib/reactive/ref-types';
import { SiteEmbedContext } from './site-embed-context';

type Props = Omit<
  LocalDocumentViewProps,
  'runtime' | 'urlPolicy' | 'reactConfig' | 'hostData' | 'hostRenderer' | 'themes'
> & {
  /**
   * 组件配置由顶层入口传入。放在 prop 而不是模块内固定引用，是为了避免
   * 「文档视图 → 组件包 → 静态渲染器 → 文档视图」的模块环。
   */
  reactConfig: LocalReactConfig;
  /** 按读者权限解析的引用数据；只经 React context 交给组件包。 */
  hostData?: LocalDocumentViewProps['hostData'];
  preview?: boolean;
};

/** Render a compiled document without repeating compilation on hydration. */
export default function CompiledDocumentView({
  document,
  locale = 'zh',
  reactConfig,
  hostData,
  preview = false,
  imageResolver,
  ...props
}: Props) {
  const [current, setCurrent] = useState(() => createDocumentRuntime(document));
  let active = current;
  if (current.document !== document) {
    active = createDocumentRuntime(document);
    setCurrent(active);
  }

  useEffect(() => {
    active.mounted = true;
    return () => {
      active.mounted = false;
      // StrictMode immediately reattaches the same runtime in development.
      queueMicrotask(() => {
        if (!active.mounted) active.runtime.dispose();
      });
    };
  }, [active]);

  // 嵌套剪贴板子文档的图片映射沿用导出时的口径：预取失败回退到原 URL，
  // 而不是让解析器返回 null（null 会被文档视图当作「拒绝显示」）。
  const nestedImageResolver = useMemo(
    () => (imageResolver ? (url: string) => imageResolver(url) ?? url : undefined),
    [imageResolver]
  );

  const hostValue = useMemo(
    () => ({
      hostData: (hostData ?? {}) as SiteHostData,
      preview,
      imageResolver: nestedImageResolver,
      reactConfig,
    }),
    [hostData, preview, nestedImageResolver, reactConfig]
  );

  return (
    <SiteEmbedContext.Provider value={hostValue}>
      <LocalDocumentView
        {...props}
        document={document}
        runtime={active.runtime}
        locale={locale}
        urlPolicy={reactiveUrlPolicy}
        reactConfig={reactConfig}
        imageResolver={imageResolver}
      />
    </SiteEmbedContext.Provider>
  );
}

function createDocumentRuntime(document: LocalDocument): {
  document: LocalDocument;
  runtime: LocalRuntime;
  mounted: boolean;
} {
  return { document, runtime: createLocalRuntime(document), mounted: false };
}
