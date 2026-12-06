import table from '../data/sounds.json';

type Entry = { n?: number; gain?: number };
const SFX = table.sfx as Record<string, Entry>;
const MUSIC = table.music as Record<string, Entry>;
const BASE = import.meta.env.BASE_URL + 'assets/audio/';

export const BIG: Record<string, number> = {
  explode_small: 0.72,
  explode_big: 0.5,
  boom: 0.55,
  thunder: 0.6,
  quake: 0.45,
  pyre: 0.7,
  boss_die: 0.4,
};
export const SOLO: Record<string, number> = {
  overdrive: 0.3,
};
export const SOLO_HOLD = 0.45;
export const SOLO_TC = 0.3;
export const VERB_SEND = 0.13;
export const VERB_SEND_BIG = 0.2;

interface Voice {
  name: string;
  src: AudioBufferSourceNode;
  end: number;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private bigBus!: GainNode;
  private duckGain!: GainNode;
  private bigDuck!: GainNode;
  private soloBus!: GainNode;
  private soloEnd = 0;
  private nearBus!: GainNode;
  private stunSfx!: BiquadFilterNode;
  private stunMusic!: BiquadFilterNode;
  private musicBus!: GainNode;
  private radioIn!: GainNode;
  private radioOut!: GainNode;
  private radioSrc: AudioBufferSourceNode | null = null;
  private voiceBufs = new Map<string, Promise<AudioBuffer | null>>();
  private ducked = false;
  private speakEnd = 0;
  private buffers = new Map<string, AudioBuffer[]>();
  private loading: Promise<void> | null = null;
  private voices: Voice[] = [];
  private music: { name: string; el: HTMLAudioElement; gain: GainNode } | null = null;
  listener = { x: 0, z: 0, yaw: 0 };
  occluded: (x: number, z: number) => boolean = () => false;
  volMusic = 0.8;
  volSfx = 1;
  volVoice = 1;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: 'interactive' });
      const c = this.ctx;
      this.master = c.createGain();
      this.master.connect(c.destination);
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 8;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(this.master);
      const stun = () => {
        const f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 20000;
        f.Q.value = 0.5;
        return f;
      };
      this.stunSfx = stun();
      this.stunSfx.connect(comp);
      this.stunMusic = stun();
      this.stunMusic.connect(this.master);
      this.sfxBus = c.createGain();
      this.duckGain = c.createGain();
      this.sfxBus.connect(this.duckGain);
      this.duckGain.connect(this.stunSfx);
      this.bigBus = c.createGain();
      this.bigDuck = c.createGain();
      this.bigBus.connect(this.bigDuck);
      this.bigDuck.connect(this.stunSfx);
      this.soloBus = c.createGain();
      this.soloBus.connect(this.stunSfx);
      const verb = c.createConvolver();
      verb.buffer = roomImpulse(c);
      verb.connect(this.stunSfx);
      const send = (from: AudioNode, k: number) => {
        const g = c.createGain();
        g.gain.value = k;
        from.connect(g);
        g.connect(verb);
      };
      send(this.duckGain, VERB_SEND);
      send(this.bigDuck, VERB_SEND_BIG);
      send(this.soloBus, VERB_SEND_BIG);
      this.nearBus = c.createGain();
      this.nearBus.connect(comp);
      this.musicBus = c.createGain();
      this.musicBus.connect(this.stunMusic);
      this.radioIn = c.createGain();
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 330;
      hp.Q.value = 0.7;
      const mid = c.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1800;
      mid.Q.value = 0.9;
      mid.gain.value = 4;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3500;
      lp.Q.value = 0.7;
      const drive = c.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8);
      }
      drive.curve = curve;
      drive.oversample = '2x';
      this.radioOut = c.createGain();
      this.radioIn.connect(hp);
      hp.connect(mid);
      mid.connect(lp);
      lp.connect(drive);
      drive.connect(this.radioOut);
      this.radioOut.connect(comp);
      this.setVolumes(this.volMusic, this.volSfx, this.volVoice);
      this.load();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setVolumes(music: number, sfx: number, voice = this.volVoice) {
    this.volMusic = music;
    this.volSfx = sfx;
    this.volVoice = voice;
    if (!this.ctx) return;
    this.musicLevel(0.05);
    this.sfxBus.gain.value = sfx;
    this.bigBus.gain.value = sfx;
    this.soloBus.gain.value = sfx;
    this.nearBus.gain.value = sfx;
    this.radioOut.gain.value = 0.9 * voice;
  }

  private voice(name: string): Promise<AudioBuffer | null> {
    let p = this.voiceBufs.get(name);
    if (!p) {
      const c = this.ctx!;
      p = fetch(`${BASE}voice/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => c.decodeAudioData(b))
        .catch(() => null);
      this.voiceBufs.set(name, p);
    }
    return p;
  }

  preloadVoices(names: string[]) {
    if (!this.ctx) return;
    void (async () => {
      for (const n of names) await this.voice(n);
    })();
  }

  async radio(name: string): Promise<number> {
    const c = this.ctx;
    if (!c || c.state !== 'running') return 0;
    const buf = await this.voice(name);
    if (!buf || c.state !== 'running') return 0;
    this.stopRadio();
    const t = c.currentTime + 0.1;
    this.squelch(c.currentTime, 0.05);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(this.radioIn);
    src.start(t);
    const end = t + buf.duration;
    this.squelch(end + 0.02, 0.08);
    this.speakEnd = end;
    this.musicLevel(0.12);
    this.radioSrc = src;
    src.onended = () => {
      if (this.radioSrc === src) this.radioSrc = null;
    };
    return buf.duration + 0.15;
  }

  /** a line with no recording: just the click of the channel opening */
  async blip(): Promise<number> {
    const c = this.ctx;
    if (c && c.state === 'running') {
      this.squelch(c.currentTime, 0.07);
      this.squelch(c.currentTime + 0.16, 0.04);
    }
    return 0;
  }

  stopRadio() {
    const s = this.radioSrc;
    this.radioSrc = null;
    if (!s) return;
    this.speakEnd = 0;
    this.musicLevel(0.3);
    try {
      s.stop();
    } catch {
    }
  }

  private squelch(at: number, len: number) {
    const c = this.ctx!;
    const n = Math.max(1, Math.floor(c.sampleRate * len));
    const b = c.createBuffer(1, n, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const k = 1 - i / n;
      d[i] = (Math.random() * 2 - 1) * k * k;
    }
    const s = c.createBufferSource();
    s.buffer = b;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.9;
    const g = c.createGain();
    g.gain.value = 0.09;
    s.connect(bp);
    bp.connect(g);
    g.connect(this.radioOut);
    s.start(at);
  }

  suspend(on: boolean) {
    if (!this.ctx) return;
    if (on) {
      void this.ctx.suspend();
      this.music?.el.pause();
    } else {
      void this.ctx.resume();
      void this.music?.el.play().catch(() => {});
    }
  }

  private load(): Promise<void> {
    if (this.loading) return this.loading;
    const c = this.ctx!;
    const jobs: (() => Promise<void>)[] = [];
    for (const [name, e] of Object.entries(SFX)) {
      const n = e.n ?? 1;
      for (let i = 1; i <= n; i++) {
        jobs.push(async () => {
          try {
            const r = await fetch(`${BASE}sfx/${name}_${i}.mp3`);
            const buf = await c.decodeAudioData(await r.arrayBuffer());
            const list = this.buffers.get(name) ?? [];
            list.push(buf);
            this.buffers.set(name, list);
          } catch {
          }
        });
      }
    }
    this.loading = (async () => {
      let i = 0;
      const worker = async () => {
        while (i < jobs.length) await jobs[i++]();
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    })();
    return this.loading;
  }

  near(name: string, vol = 1, rate = 1) {
    this.play(name, undefined, undefined, vol, rate, true);
  }

  stun(k: number) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    const low = 20000 * Math.pow(600 / 20000, Math.min(1, k));
    for (const f of [this.stunSfx, this.stunMusic]) {
      f.frequency.cancelScheduledValues(now);
      f.frequency.setValueAtTime(Math.min(f.frequency.value, low), now);
      f.frequency.setTargetAtTime(20000, now + 0.08, 0.18 + 0.12 * k);
    }
  }

  play(name: string, x?: number, z?: number, vol = 1, rate = 1, near = false) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const list = this.buffers.get(name);
    if (!list || !list.length) return;
    const e = SFX[name];
    let g = (e?.gain ?? 0.5) * vol;
    let pan = 0;
    let muffle = false;
    if (x !== undefined && z !== undefined) {
      const L = this.listener;
      const dx = x - L.x;
      const dz = z - L.z;
      const d = Math.hypot(dx, dz);
      if (d > 45) return;
      g *= 1 / (1 + Math.max(0, d - 3) * 0.16);
      if (d > 0.5) {
        const rx = Math.cos(L.yaw);
        const rz = -Math.sin(L.yaw);
        pan = ((dx * rx + dz * rz) / d) * Math.min(1, d / 4) * 0.75;
      }
      if (d > 4 && this.occluded(x, z)) {
        muffle = true;
        g *= 0.6;
      }
    }
    if (g < 0.01) return;
    const now = c.currentTime;
    this.voices = this.voices.filter((v) => v.end > now);
    const same = this.voices.filter((v) => v.name === name);
    if (same.length >= 4) {
      try {
        same[0].src.stop();
      } catch {
      }
    }
    if (this.voices.length > 28) return;
    const src = c.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    const gain = c.createGain();
    gain.gain.value = g * (0.84 + Math.random() * 0.16);
    let node: AudioNode = src;
    if (muffle) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      node.connect(lp);
      node = lp;
    }
    node.connect(gain);
    const big = BIG[name];
    const solo = SOLO[name];
    const bus = near ? this.nearBus : solo ? this.soloBus : big ? this.bigBus : this.sfxBus;
    if (pan !== 0 && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      gain.connect(p);
      p.connect(bus);
    } else gain.connect(bus);
    src.start();
    if (solo && !near) {
      this.soloEnd = now + SOLO_HOLD;
      for (const d of [this.duckGain.gain, this.bigDuck.gain]) {
        d.cancelScheduledValues(now);
        d.setValueAtTime(d.value, now);
        d.linearRampToValueAtTime(Math.min(d.value, solo), now + 0.012);
        d.setTargetAtTime(1, this.soloEnd, SOLO_TC);
      }
    } else if (big && g > 0.12) {
      const d = this.duckGain.gain;
      const to = Math.min(d.value, 1 - (1 - big) * Math.min(1, g / 0.5));
      d.cancelScheduledValues(now);
      d.setValueAtTime(d.value, now);
      d.linearRampToValueAtTime(to, now + 0.012);
      d.setTargetAtTime(1, Math.max(now + 0.1, this.soloEnd), 0.22);
    }
    this.voices.push({ name, src, end: now + src.buffer.duration / src.playbackRate.value });
  }

  setMusic(name: string, fade = 1.5) {
    const c = this.ctx;
    if (!c) return;
    if (this.music?.name === name) return;
    if (this.music) {
      const old = this.music;
      old.gain.gain.setTargetAtTime(0, c.currentTime, fade / 3);
      setTimeout(() => {
        old.el.pause();
        old.el.src = '';
      }, fade * 1000 + 600);
      this.music = null;
    }
    if (!name) return;
    const el = new Audio(`${BASE}music/${name}.mp3`);
    el.loop = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    const src = c.createMediaElementSource(el);
    const gain = c.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(MUSIC[name]?.gain ?? 0.5, c.currentTime + 0.05, fade / 3);
    src.connect(gain);
    gain.connect(this.musicBus);
    void el.play().catch(() => {});
    this.music = { name, el, gain };
  }

  duck(on: boolean) {
    if (!this.ctx) return;
    this.ducked = on;
    this.musicLevel(0.4);
  }

  private musicLevel(tc: number) {
    const now = this.ctx!.currentTime;
    const g = this.musicBus.gain;
    const base = this.volMusic * (this.ducked ? 0.35 : 1);
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    if (now < this.speakEnd) {
      g.setTargetAtTime(base * 0.55, now, tc);
      g.setTargetAtTime(base, this.speakEnd + 0.25, 0.45);
    } else g.setTargetAtTime(base, now, tc);
  }
}

function roomImpulse(c: BaseAudioContext): AudioBuffer {
  const sr = c.sampleRate;
  const len = Math.floor(sr * 1.0);
  const pre = Math.floor(sr * 0.012);
  const b = c.createBuffer(2, len, sr);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let y = 0;
    let e = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const a = 0.85 * Math.exp(-t / 0.22) + 0.08;
      y += a * (rnd() - y);
      d[i] = y * Math.exp(-t / 0.13);
      e += d[i] * d[i];
    }
    const k = 1 / Math.sqrt(e || 1);
    for (let i = 0; i < len; i++) d[i] *= k;
  }
  return b;
}
