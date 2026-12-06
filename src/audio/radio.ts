import table from '../data/radio.json';
import type { AudioEngine } from './audio';

interface Line {
  who: string;
  text: string;
  next?: string;
  once?: 'session' | 'run' | 'always';
  cooldown?: number;
  /** false for a line with no recording: it shows as text over a burst of squelch */
  voice?: boolean;
}

const LINES = table.lines as Record<string, Line>;
export const RADIO_LINES = Object.keys(LINES).filter((k) => LINES[k].voice !== false);

export class Radio {
  private t = 0;
  private busyUntil = 0;
  private queue: { name: string; at: number; until: number }[] = [];
  private heard = new Set<string>();
  private heardRun = new Set<string>();
  private lastAt = new Map<string, number>();
  private epoch = 0;

  constructor(
    private audio: AudioEngine,
    private show: (who: string, text: string, dur: number) => void,
    private hide: () => void,
  ) {}

  newRun() {
    this.heardRun.clear();
    this.clear();
  }

  say(name: string, delay = 0, ttl = Infinity) {
    const L = LINES[name];
    if (!L) return;
    const once = L.once ?? 'session';
    if (once === 'session' && this.heard.has(name)) return;
    if (once === 'run' && this.heardRun.has(name)) return;
    const last = this.lastAt.get(name);
    if (L.cooldown && last !== undefined && this.t - last < L.cooldown) return;
    if (this.queue.some((q) => q.name === name)) return;
    if (this.queue.length >= 2 && name.startsWith('zone_')) return;
    this.heard.add(name);
    this.heardRun.add(name);
    this.lastAt.set(name, this.t);
    this.queue.push({ name, at: this.t + delay, until: this.t + delay + ttl });
  }

  update(dt: number) {
    this.t += dt;
    if (this.t < this.busyUntil) return;
    for (let k = this.queue.length - 1; k >= 0; k--) {
      const q = this.queue[k];
      if (q.until >= this.t) continue;
      this.queue.splice(k, 1);
      this.heard.delete(q.name);
      this.heardRun.delete(q.name);
    }
    const i = this.queue.findIndex((q) => q.at <= this.t);
    if (i < 0) return;
    const { name } = this.queue.splice(i, 1)[0];
    const L = LINES[name];
    this.busyUntil = Infinity;
    const epoch = this.epoch;
    void (L.voice === false ? this.audio.blip() : this.audio.radio(name)).then((dur) => {
      if (epoch !== this.epoch) return;
      const d = dur || Math.max(1.8, L.text.length * 0.055);
      this.show(L.who, L.text, d);
      this.busyUntil = this.t + d + 0.7;
      if (L.next) this.queue.unshift({ name: L.next, at: this.t + d + 0.35, until: Infinity });
    });
  }

  clear() {
    this.epoch++;
    this.queue.length = 0;
    this.busyUntil = 0;
    this.audio.stopRadio();
    this.hide();
  }
}
