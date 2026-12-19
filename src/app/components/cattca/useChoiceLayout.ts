import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ChoicePending, ReaderPage } from './types';

const delays = { facing: 200, inline: 250, sheet: 600 };
type Placement = keyof typeof delays;

/** 选项与书页同属舞台，但不参与正文排版。用布局尺寸避开翻页动画的 transform。 */
export function useChoiceLayout(
  stageRef: RefObject<HTMLDivElement | null>,
  choice: ChoicePending | null,
  lastPage: ReaderPage | undefined,
  facing: boolean,
) {
  const regionRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement>('sheet');
  const [readyChoice, setReadyChoice] = useState<ChoicePending | null>(null);

  // 首项会获得焦点。收起再展开、换分支或从长列表切回页内时不能沿用旧滚动位置。
  useLayoutEffect(() => {
    if (regionRef.current) regionRef.current.scrollTop = 0;
  }, [choice, placement]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const region = regionRef.current;
    const sheet = region?.querySelector<HTMLElement>('.cattca-reader__choice-sheet');
    const page = stage?.querySelector<HTMLElement>('.cattca-reader__spread > :last-child');
    const content = page?.querySelector<HTMLElement>(
      facing ? '.cattca-reader__blank-mark' : '.cattca-reader__page-content',
    );
    if (!choice || !stage || !region || !sheet || !page || !content) return;

    // 自绘滚动条也会往正文末尾插入节点，只量实际的正文块。
    const blocks = facing ? [] : Array.from(
      content.querySelectorAll<HTMLElement>(':scope > :not(.scroll-port__thumb)'),
    );
    const measure = () => {
      const last = blocks.at(-1);
      const used = last ? last.offsetTop + last.offsetHeight + 8 : 0;
      const left = page.offsetLeft + content.offsetLeft;
      const top = content.offsetTop + used;
      const available = content.clientHeight - used;
      region.style.width = `${content.clientWidth}px`;
      region.style.setProperty('--choice-left', `${left}px`);
      region.style.setProperty('--choice-top', `${top}px`);
      // 限高只施加在外层，内层始终保留自然高度，面板展开后仍能准确判断。
      const height = sheet.offsetHeight;
      // 旋转后换行变少，自绘滑块的旧位置会暂时撑大 scrollHeight。以列表本身为准。
      const maxScroll = Math.max(0, height - region.clientHeight);
      if (region.scrollTop > maxScroll) region.scrollTop = maxScroll;
      const fits = height > 0 && height <= available;
      setPlacement(fits ? (facing ? 'facing' : 'inline') : 'sheet');
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const el of [stage, page, content, region, sheet, ...blocks]) observer.observe(el);
    return () => observer.disconnect();
  }, [stageRef, choice, lastPage, facing]);

  useLayoutEffect(() => {
    if (!choice || readyChoice === choice) return;
    const timer = window.setTimeout(() => setReadyChoice(choice), delays[placement]);
    return () => window.clearTimeout(timer);
  }, [choice, placement, readyChoice]);

  return { regionRef, placement, open: !!choice && readyChoice === choice, showNow: setReadyChoice };
}
