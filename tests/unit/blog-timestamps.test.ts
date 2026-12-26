// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BlogTimestamps from '@/app/components/BlogTimestamps';

function render(createdAt: Date | string | null, updatedAt: Date | string | null, detail = false, sort: 'created' | 'updated' = 'created') {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(createElement(BlogTimestamps, { createdAt, updatedAt, detail, sort }));
  return root;
}

const PUBLISHED = '2026-10-01T23:58:00.000Z';
const UPDATED = '2026-10-02T00:03:00.000Z';

describe('文章时间展示', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 真实 UTC 2026-10-11T12:00:00Z = 北京时间 2026-10-11 20:00:00
    vi.setSystemTime(new Date('2026-10-11T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('首次发布只显示一项；历史更新早于发布也不显示为后续更新', () => {
    for (const updated of [PUBLISHED, '2026-09-30T12:00:00.000Z', null]) {
      const root = render(PUBLISHED, updated);
      expect(root.querySelectorAll('time')).toHaveLength(1);
      expect(root.textContent).toBe('10月1日发布');
      expect(root.querySelector('.blog-timestamps__item--secondary')).toBeNull();
      expect(root.querySelector('time')?.getAttribute('aria-label')).toContain('发布于2026-10-01');
      expect(root.textContent).not.toContain('编辑');
    }
  });

  it('详情常态显示智能时间+发布，展开面板保留完整秒数与发布于/最后编辑于', () => {
    const root = render(new Date(PUBLISHED), new Date(UPDATED), true);
    expect(root.querySelector('details')?.open).toBe(false);
    expect(root.querySelector('summary time')?.textContent).toBe('10月1日');
    expect(root.querySelector('summary')?.textContent).toBe('10月1日发布已编辑');
    const labels = [...root.querySelectorAll('.blog-timestamps__panel .blog-timestamps__label')].map((n) => n.textContent);
    expect(labels).toEqual(['发布于', '最后编辑于']);
    const times = root.querySelectorAll<HTMLTimeElement>('.blog-timestamps__panel time');
    expect(times[0].textContent).toBe('2026-10-01 23:58:00');
    expect(times[1].textContent).toBe('2026-10-02 00:03:00');
    expect(times[1].dateTime).toBe('2026-10-02T00:03:00.000+08:00');
    expect(times[1].title).toContain('北京时间');
  });

  it('详情常态按社交化智能时间分段展示（刚刚/分钟/小时/昨天/几天前/今年/跨年）', () => {
    // 当前北京时间：2026-10-11 20:00:00
    expect(render('2026-10-11T19:59:30.000Z', null, true).querySelector('summary')?.textContent).toBe('刚刚发布');
    expect(render('2026-10-11T19:45:00.000Z', null, true).querySelector('summary')?.textContent).toBe('15分钟前发布');
    expect(render('2026-10-11T17:10:00.000Z', null, true).querySelector('summary')?.textContent).toBe('2小时前发布');
    expect(render('2026-10-10T16:51:00.000Z', null, true).querySelector('summary')?.textContent).toBe('昨天 16:51 发布');
    expect(render('2026-10-08T12:00:00.000Z', null, true).querySelector('summary')?.textContent).toBe('3天前发布');
    expect(render('2026-10-01T23:58:00.000Z', null, true).querySelector('summary')?.textContent).toBe('10月1日发布');
    expect(render('2025-12-24T12:00:00.000Z', null, true).querySelector('summary')?.textContent).toBe('2025年12月24日发布');
  });

  it('编辑时间距今不足 1 天展示相对编辑时间，满 1 天收束为「已编辑」', () => {
    // 当前北京时间：2026-10-11 20:00:00
    expect(render(PUBLISHED, '2026-10-11T19:59:40.000Z', true).querySelector('.blog-timestamps__item--secondary')?.textContent).toBe('刚刚编辑');
    expect(render(PUBLISHED, '2026-10-11T19:48:00.000Z', true).querySelector('.blog-timestamps__item--secondary')?.textContent).toBe('12分钟前编辑');
    expect(render(PUBLISHED, '2026-10-11T15:00:00.000Z', true).querySelector('.blog-timestamps__item--secondary')?.textContent).toBe('5小时前编辑');
    expect(render(PUBLISHED, '2026-10-10T20:00:00.000Z', true).querySelector('.blog-timestamps__item--secondary')?.textContent).toBe('已编辑');
  });

  it('同日编辑只露一份时间与编辑胶囊，即使在同一分钟内也不丢失更新事实', () => {
    for (const updated of ['2026-10-01T23:59:00.000Z', '2026-10-01T23:58:00.500Z']) {
      const root = render(PUBLISHED, updated, true);
      expect(root.querySelectorAll('summary time')).toHaveLength(1);
      expect(root.querySelector('summary')?.textContent).toBe('10月1日发布已编辑');
      expect(root.querySelector('.blog-timestamps__item--secondary')?.getAttribute('title')).toContain(updated.slice(0, 19).replace('T', ' '));
    }
  });

  it('跨日编辑的列表与详情常态统一：默认排序露发布+编辑胶囊，按更新排序露编辑时间', () => {
    const published = render(PUBLISHED, UPDATED);
    expect(published.textContent).toBe('10月1日发布已编辑');
    expect(published.querySelectorAll('time')).toHaveLength(1);
    expect(published.querySelector('.blog-timestamps__item--secondary')?.textContent).toBe('已编辑');
    const root = render(PUBLISHED, UPDATED, false, 'updated');
    const times = root.querySelectorAll('time');
    expect(times).toHaveLength(1);
    expect(root.textContent).toBe('10月2日编辑');
    expect(root.querySelector('.blog-timestamps__item--secondary')).toBeNull();
    expect(times[0].title).toContain('发布时间：2026-10-01 23:58:00');
    expect(times[0].title).toContain('更新时间：2026-10-02 00:03:00');
    expect(times[0].dateTime).toBe('2026-10-02T00:03:00.000+08:00');
    expect(times[0].getAttribute('aria-label')).toContain('更新于2026-10-02');
  });

  it('同日按更新排序时只显示更新短语；尚未编辑的文章仍标明发布', () => {
    const root = render(PUBLISHED, '2026-10-01T23:59:00.000Z');
    expect(root.querySelector('time')?.title).toContain('2026-10-01 23:58:00');
    expect(root.textContent).toBe('10月1日发布已编辑');
    const sorted = render(PUBLISHED, '2026-10-01T23:59:00.000Z', false, 'updated');
    expect(sorted.querySelectorAll('time')).toHaveLength(1);
    expect(sorted.textContent).toBe('10月1日编辑');
    expect(sorted.querySelector('time')?.title).toContain('2026-10-01 23:59:00');
    expect(render(PUBLISHED, PUBLISHED, false, 'updated').querySelector('time')?.getAttribute('aria-label')).toContain('发布于2026-10-01');
  });

  it('跨年日期带年份，今年以北京时间判定而非真实 UTC 年份', () => {
    // 真实 UTC 2026-12-31T16:05:00Z = 北京时间 2027-01-01 00:05:00
    vi.setSystemTime(new Date('2026-12-31T16:05:00.000Z'));
    expect(render(PUBLISHED, null).textContent).toBe('2026年10月1日发布');
    expect(render('2027-01-01T00:03:00.000Z', null).textContent).toBe('2分钟前发布');
    // 推进到北京时间 2027-01-20，今年日期省年份、去年日期保留年份
    vi.setSystemTime(new Date('2027-01-20T04:00:00.000Z'));
    expect(render('2027-01-01T00:03:00.000Z', null).textContent).toBe('1月1日发布');
    expect(render(PUBLISHED, null).textContent).toBe('2026年10月1日发布');
  });

  it('历史缺少发布时间仍可显示更新时间；全空或非法时间不留空壳', () => {
    expect(render(null, UPDATED).textContent).toBe('10月2日编辑');
    expect(render(null, UPDATED).querySelector('time')?.getAttribute('aria-label')).toContain('更新于2026-10-02');
    expect(render(null, null).innerHTML).toBe('');
    expect(render('invalid', 'invalid').innerHTML).toBe('');
  });
});
