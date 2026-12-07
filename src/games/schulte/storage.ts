'use client';

import { isGridSize, isModeId, isSpeedId, type ModeId, type SpeedId } from './engine';

// 玩具区的成绩与偏好只存在当前浏览器；localStorage 被禁用时所有读写都静默失败，
// 游戏本身照常能玩（调用方只把失败当成一句提示）。
const SETTINGS_KEY = 'schulte-settings-v1';
const RECORDS_KEY = 'schulte-records-v1';

export interface SchulteSettings {
  mode: ModeId;
  size: number;
  speed: SpeedId;
  muted: boolean;
}

export const DEFAULT_SETTINGS: SchulteSettings = {
  mode: 'classic',
  size: 5,
  speed: 'normal',
  muted: false,
};

export function readSettings(): SchulteSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS };
    const value = parsed as Partial<SchulteSettings>;
    return {
      mode: isModeId(value.mode) ? value.mode : DEFAULT_SETTINGS.mode,
      size: isGridSize(value.size) ? value.size : DEFAULT_SETTINGS.size,
      speed: isSpeedId(value.speed) ? value.speed : DEFAULT_SETTINGS.speed,
      muted: typeof value.muted === 'boolean' ? value.muted : DEFAULT_SETTINGS.muted,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(patch: Partial<SchulteSettings>): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(), ...patch }));
  } catch {
    // 存不下就只影响下次打开时的默认值，不打断这一局。
  }
}

export interface BestRecord {
  /** 毫秒。 */
  time: number;
  /** 写入时间戳。 */
  at: number;
}

export type BestMap = Record<string, BestRecord>;

export function recordKey(mode: ModeId, size: number): string {
  // 经典从 N² 个数字改成 2N² 两轮，旧成绩和现在的局不可比；换一个键，旧记录自然不再展示。
  const version = mode === 'classic' ? 'classic2' : mode;
  return `${version}:${size}`;
}

export function readRecords(): BestMap {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const records: BestMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<BestRecord>;
      if (typeof entry.time !== 'number' || !Number.isFinite(entry.time) || entry.time <= 0) continue;
      records[key] = {
        time: entry.time,
        at: typeof entry.at === 'number' ? entry.at : 0,
      };
    }
    return records;
  } catch {
    return {};
  }
}

export function writeRecords(records: BestMap): void {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    // 同上：记不下成绩不影响本局。
  }
}
