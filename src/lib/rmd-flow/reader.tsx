'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { createLocalRuntime, type LocalDocument } from 'reactive-md';
import { createReactConfig, defineReactComponent, LocalDocumentView, type LocalComponentContext } from 'reactive-md/react/unstyled';
import {
  choiceAvailability, choiceComponent, factComponent, flowComponent, flowConfig, flowStatus, followChoice, noAuthorHtml, sceneComponent,
  startFlow, storyExternals, type FlowPlan, type FlowState,
} from './kit';
import styles from './reader.module.scss';

type ReaderState = { plan: FlowPlan; state: FlowState; choose: (scene: string, nodeId: string) => void; onRestart: () => void };
const ReaderContext = createContext<ReaderState | null>(null);

function FlowView(ctx: LocalComponentContext) {
  const reader = useContext(ReaderContext);
  if (!reader || !ctx.visible) return null;
  const { plan, state, onRestart } = reader;
  const current = plan.scenes.get(state.scene);
  const selected = ctx.children.items().find((item) => item.id === current?.nodeId);
  if (!current || !selected) return null;

  const status = flowStatus(plan, state);
  return (
    <div className={styles.reader} data-flow-status={status} data-flow-id={plan.id} data-flow-scene={state.scene}>
      <div className={styles.logbar}>
        <span className={styles.readout}>行动 {state.moves}{state.flags.size > 0 && <> · 标记 {state.flags.size}</>}</span>
        <button className={styles.reset} type="button" onClick={onRestart}>重来</button>
      </div>
      {ctx.children.renderItems([selected])}
      {status === 'blocked' && <p role="alert">当前条件下没有可用选项。请重来或检查分支条件。</p>}
      {status === 'unmarked' && <p role="status">此处没有后续选项，作者未标明结局。</p>}
      {status === 'ending' && <p role="status">本线完</p>}
    </div>
  );
}

function StaticFlowView(ctx: LocalComponentContext) {
  return <p className={styles.staticFlow}>开启 JavaScript 以体验流程「{String(ctx.props.id)}」。</p>;
}

function SceneView(ctx: LocalComponentContext) {
  const reader = useContext(ReaderContext);
  const ref = useRef<HTMLElement>(null);
  const moves = reader?.state.moves ?? 0;
  useEffect(() => {
    if (moves > 0) ref.current?.focus();
  }, [moves]);

  if (!reader || !ctx.visible || reader.state.scene !== ctx.props.id) return null;
  return (
    <section ref={ref} tabIndex={-1} className={styles.scene} aria-label="当前场景">
      {ctx.children.render()}
    </section>
  );
}

function ChoiceView(ctx: LocalComponentContext) {
  const reader = useContext(ReaderContext);
  if (!reader || !ctx.visible || ctx.mode !== 'interactive') return null;
  const scene = reader.state.scene;
  const choice = reader.plan.scenes.get(scene)?.choices.get(ctx.content.id);
  if (!choice) return null;
  const availability = choiceAvailability(reader.plan, reader.state, choice);
  if (availability === 'hidden') return null;
  const reason = availability === 'limit' ? '超出数值范围' : choice.reason ?? '条件未满足';
  return (
    <div className={styles.choice}>
      <button type="button" className={styles.choiceButton} disabled={availability !== 'available'}
        onClick={() => reader.choose(scene, choice.nodeId)}>
        <span>{choice.label}</span>
        <span className={styles.choiceSignal} aria-hidden={availability === 'available' ? true : undefined}>
          {availability === 'available' ? '→' : reason}
        </span>
      </button>
    </div>
  );
}

function emptyComponent(_ctx: LocalComponentContext): ReactNode { return null; }

const reactConfig = createReactConfig(flowConfig, {
  components: [
    defineReactComponent(factComponent, { render: emptyComponent, renderStatic: emptyComponent }),
    defineReactComponent(flowComponent, { render: FlowView, renderStatic: StaticFlowView }),
    defineReactComponent(sceneComponent, { render: SceneView, renderStatic: emptyComponent }),
    defineReactComponent(choiceComponent, { render: ChoiceView, renderStatic: emptyComponent }),
  ],
});

const noExternalResources = () => false;

type ReaderProps = {
  document: LocalDocument;
  plan: FlowPlan;
  initial?: FlowState;
  onProgress?: (state: FlowState) => void;
  onReset?: () => void;
};

function RunningDocument({ document, plan, initial, onProgress, onRestart }: ReaderProps & { onRestart: () => void }) {
  const [state, dispatch] = useReducer(
    (current: FlowState, choice: { scene: string; nodeId: string; moves: number }) =>
      followChoice(plan, current, choice.scene, choice.nodeId, choice.moves),
    plan,
    (value) => initial ?? startFlow(value),
  );
  const [runtime] = useState(() => createLocalRuntime(document, { externalValues: storyExternals(plan, state) }));
  const [projectionFailed, setProjectionFailed] = useState(false);
  useLayoutEffect(() => {
    if (plan.published.length) {
      const diagnostics = runtime.setExternalValues(storyExternals(plan, state));
      setProjectionFailed(diagnostics.length > 0);
    }
  }, [runtime, plan, state]);
  useEffect(() => { onProgress?.(state); }, [onProgress, state]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // A StrictMode reattach should keep this runtime.
      queueMicrotask(() => { if (!mounted.current) runtime.dispose(); });
    };
  }, [runtime]);
  const choose = useCallback((scene: string, nodeId: string) =>
    dispatch({ scene, nodeId, moves: state.moves }), [state.moves]);
  if (projectionFailed) return <div role="alert">剧情变量无法显示。<button type="button" onClick={onRestart}>重来</button></div>;
  return (
    <ReaderContext.Provider value={{ plan, state, choose, onRestart }}>
      <div className={styles.document}>
        <LocalDocumentView document={document} runtime={runtime} reactConfig={reactConfig}
          capabilityGrants={noAuthorHtml} urlPolicy={noExternalResources} locale="zh" />
      </div>
    </ReaderContext.Provider>
  );
}

export function FlowReader({ initial, onReset, ...props }: ReaderProps) {
  const [generation, setGeneration] = useState(0);
  const onRestart = useCallback(() => {
    onReset?.();
    setGeneration((value) => value + 1);
  }, [onReset]);
  return <RunningDocument key={generation} {...props} initial={generation === 0 ? initial : undefined} onRestart={onRestart} />;
}
