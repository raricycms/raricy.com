'use client';

import { compileSource } from '@/lib/reactive/compile-source';
import { useEffect, useRef, useState } from 'react';
import {
  compileFailureDiagnostic, formatLocalDiagnostic, LocalCompileScheduler,
  type Diagnostic, type LocalCompileWorker,
} from 'reactive-md';
import { REACTIVE_COMPILE_OPTIONS } from '@/lib/reactive/host-components';
import { createClientReferenceReader, expandClientReferences } from '@/lib/reactive/client-compile';
import type { ReferenceDocument } from '@/lib/reactive/ref-adapter';
import type { ReferenceMode } from '@/lib/reactive/ref-types';
import ReactiveDocument from './ReactiveDocument';

interface ReactiveSourceProps {
  view: 'blog' | 'clipboard' | 'preview';
  source: string;
  referenceMode?: ReferenceMode;
  refreshToken?: number;
}

/** 预览连续复用编辑会话。阅读切换源码时，连同旧文档和引用一起卸载。 */
export default function ReactiveSource(props: ReactiveSourceProps) {
  return <SourceSession key={props.view === 'preview' ? props.referenceMode : props.source} {...props} />;
}

function SourceSession({
  source, view, referenceMode = 'expand', refreshToken = 0,
}: ReactiveSourceProps) {
  const preview = view === 'preview';
  const [attempt, setAttempt] = useState(0);
  const [rendered, setRendered] = useState<ReferenceDocument | null>(null);
  const [errors, setErrors] = useState<Diagnostic[]>([]);
  const [pending, setPending] = useState(true);
  const [fallback, setFallback] = useState(false);
  const scheduler = useRef<LocalCompileScheduler | null>(null);
  const request = useRef<{ source: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const reader = createClientReferenceReader({
      signal: controller.signal, reuseAcrossRevisions: preview,
    });
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const current = new LocalCompileScheduler({
      fallbackCompile: compileSource,
      delay: preview ? 300 : 0,
      createWorker: () => new Worker(new URL('../../../lib/reactive/compile.worker.ts', import.meta.url), {
        type: 'module',
      }) as unknown as LocalCompileWorker,
      onModeChange: (mode) => setFallback(mode === 'fallback'),
      onResult: ({ source: compiledSource, result }) => {
        const revision = request.current;
        if (!revision || revision.source !== compiledSource || scheduler.current !== current) return;
        // 阅读只编一次，收到文档后即可释放 Worker 和增量编译会话。
        if (!preview) current.dispose();
        if (!result.ok) {
          setErrors(result.diagnostics);
          setPending(false);
          return;
        }
        // 避免失联的引用请求无限阻塞阅读。中止只让未完成的引用显示失败占位。
        if (!preview) deadline = setTimeout(() => controller.abort(), 15_000);
        void expandClientReferences(result.document, reader, referenceMode).then((document) => {
          if (request.current !== revision) return;
          setErrors([]);
          setRendered(document);
          setPending(false);
        }).catch((error) => {
          if (request.current !== revision) return;
          setErrors([compileFailureDiagnostic(error)]);
          setPending(false);
        }).finally(() => clearTimeout(deadline));
      },
    });
    setFallback(false);
    scheduler.current = current;
    return () => {
      clearTimeout(deadline);
      controller.abort();
      request.current = null;
      scheduler.current = null;
      current.dispose();
    };
  }, [preview, referenceMode, refreshToken, attempt]);

  useEffect(() => {
    request.current = { source };
    setPending(true);
    scheduler.current?.schedule(source, REACTIVE_COMPILE_OPTIONS);
  }, [source, preview, referenceMode, refreshToken, attempt]);

  if (!preview) {
    const blog = view === 'blog';
    return (
      <div
        className={blog ? 'blog-content-container' : 'clipboard-reactive-content'}
        id={blog ? 'userContentContainer' : undefined}
        data-content-renderer={pending ? 'loading' : rendered ? 'reactive' : 'unavailable'}
        aria-busy={pending}
      >
        {pending ? <p role="status">正在加载正文…</p> : rendered ? (
          <ReactiveDocument document={rendered.document} hostData={rendered.hostData} />
        ) : (
          <div role="alert">
            <p>正文暂时无法显示。</p>
            <button type="button" className="btn btn-secondary" onClick={() => setAttempt(value => value + 1)}>重试</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="reactive-preview" data-reactive-preview-pending={pending ? 'true' : 'false'}>
      {errors.length > 0 && (
        <ul className="reactive-preview__errors" role="alert">
          {errors.map((diagnostic, index) => (
            <li key={index}>{formatLocalDiagnostic(diagnostic, 'zh')}</li>
          ))}
        </ul>
      )}
      {fallback && <p className="reactive-preview__status" role="status">本地检查：预览仍可用，编译可能较慢。</p>}
      {rendered ? (
        <ReactiveDocument document={rendered.document} hostData={rendered.hostData} preview role="preview" />
      ) : pending && <p className="reactive-preview__status" role="status">正在编译预览…</p>}
    </div>
  );
}
