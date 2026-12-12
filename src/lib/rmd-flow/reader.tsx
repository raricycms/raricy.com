'use client';

import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { createLocalRuntime, type LocalDocument } from 'reactive-md';
import { createReactConfig, defineReactComponent, LocalDocumentView, type LocalComponentContext } from 'reactive-md/react/unstyled';
import {
  choiceAvailability, choiceComponent, flowComponent, flowConfig, followChoice, noAuthorHtml, sceneComponent,
  startFlow, type FlowPlan, type FlowState,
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

  return (
    <div className={styles.reader} data-flow-id={plan.id} data-flow-scene={state.scene}>
      <div className={styles.logbar}>
        <span className={styles.readout}>行动 {state.moves} <span aria-hidden="true">·</span> 记录 {state.flags.size}</span>
        <button className={styles.reset} type="button" onClick={onRestart}>重来</button>
      </div>
      {ctx.children.renderItems([selected])}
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
  const availability = choiceAvailability(choice, reader.state.flags);
  return (
    <div className={styles.choice}>
      <button type="button" className={styles.choiceButton} disabled={availability !== 'available'}
        onClick={() => reader.choose(scene, choice.nodeId)}>
        <span>{choice.label}</span>
        <span className={styles.choiceSignal} aria-hidden={availability === 'available' ? true : undefined}>
          {availability === 'needs-flag' ? '条件未满足' : availability === 'already-used' ? '已经完成' : '→'}
        </span>
      </button>
    </div>
  );
}

function emptyComponent(_ctx: LocalComponentContext): ReactNode { return null; }

const reactConfig = createReactConfig(flowConfig, {
  components: [
    defineReactComponent(flowComponent, { render: FlowView, renderStatic: StaticFlowView }),
    defineReactComponent(sceneComponent, { render: SceneView, renderStatic: emptyComponent }),
    defineReactComponent(choiceComponent, { render: ChoiceView, renderStatic: emptyComponent }),
  ],
});

const noExternalResources = () => false;

function RunningDocument({ document, plan, onRestart }: { document: LocalDocument; plan: FlowPlan; onRestart: () => void }) {
  const [runtime] = useState(() => createLocalRuntime(document));
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // A StrictMode reattach should keep this runtime.
      queueMicrotask(() => { if (!mounted.current) runtime.dispose(); });
    };
  }, [runtime]);
  const [state, dispatch] = useReducer(
    (current: FlowState, choice: { scene: string; nodeId: string }) => followChoice(plan, current, choice.scene, choice.nodeId),
    plan,
    startFlow,
  );
  const choose = useCallback((scene: string, nodeId: string) => dispatch({ scene, nodeId }), []);
  return (
    <ReaderContext.Provider value={{ plan, state, choose, onRestart }}>
      <div className={styles.document}>
        <LocalDocumentView document={document} runtime={runtime} reactConfig={reactConfig}
          capabilityGrants={noAuthorHtml} urlPolicy={noExternalResources} locale="zh" />
      </div>
    </ReaderContext.Provider>
  );
}

export function FlowReader({ document, plan }: { document: LocalDocument; plan: FlowPlan }) {
  const [generation, setGeneration] = useState(0);
  const onRestart = useCallback(() => setGeneration((value) => value + 1), []);
  return <RunningDocument key={generation} document={document} plan={plan} onRestart={onRestart} />;
}
