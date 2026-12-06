'use client';

// 舒尔特方格的音效全部现场合成（和手工间、双影同一套理由：不引第三方音频素材）。
// 只有三个音：点对、点错、完成。每个公开方法都静默失败 —— 音效只是反馈，
// 任何一台设备上不足以让游戏崩掉。静音偏好由调用方从 storage 读出来再传进来。

const MASTER_GAIN = 0.12;

export type SchulteSound = 'step' | 'wrong' | 'finish' | 'start';

let muted = false;
let context: AudioContext | null = null;
let master: GainNode | null = null;

export function setSchulteMuted(next: boolean): void {
  muted = next;
}

function audio(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    if (!context) {
      const Ctor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
      master = context.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(context.destination);
    }
    if (context.state === 'suspended') void context.resume().catch(() => {});
    return context;
  } catch {
    context = null;
    master = null;
    return null;
  }
}

function tone(
  from: number,
  to: number,
  duration: number,
  gain: number,
  type: OscillatorType = 'sine',
  delay = 0,
): void {
  const ac = audio();
  if (!ac || !master) return;
  const start = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const volume = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + duration);
  volume.gain.setValueAtTime(0.0001, start);
  volume.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), start + 0.006);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(volume);
  volume.connect(master);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/**
 * emphasis 是 0..1 的进度，点对的音高随进度升高，最后几格会明显亮起来。
 */
export function playSchulteSound(name: SchulteSound, emphasis = 0): void {
  if (muted) return;
  try {
    if (name === 'step') {
      const base = 440 + emphasis * 460;
      tone(base, base * 1.02, 0.085, 0.06, 'sine');
      tone(base * 2, base * 2, 0.045, 0.018, 'triangle', 0.012);
      return;
    }
    if (name === 'wrong') {
      tone(190, 120, 0.16, 0.05, 'triangle');
      tone(150, 96, 0.14, 0.035, 'triangle', 0.07);
      return;
    }
    if (name === 'finish') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((note, index) => {
        tone(note, note, 0.44, 0.055, 'sine', index * 0.085);
        tone(note * 2, note * 2, 0.22, 0.014, 'triangle', index * 0.085);
      });
      return;
    }
    tone(420, 520, 0.09, 0.04, 'sine');
  } catch {
    // 静默失败。
  }
}
