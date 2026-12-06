import * as THREE from 'three';
import type { WorldAtlas } from '../render/assets';
import { CASING, DEBRIS_MAX, SHARD, type DebrisPiece } from '../render/debris';
import { DUST, FIRE, PUFF_MAX, SMOKE, STEAM, type PuffDraw } from '../render/puffs';
import type { DynLight, Renderer } from '../render/renderer';
import { CRACKS, CRATER, SCAR_MAX, SCORCH, type ScarDraw } from '../render/scars';
import type { Shards } from './shatter';

export { CRACKS, CRATER, SCORCH, DUST, FIRE, SMOKE, STEAM };

interface Puff extends PuffDraw {
  vx: number;
  vy: number;
  vz: number;
  grow: number;
  t: number;
  life: number;
  delay: number;
  spin: number;
  buoy: number;
  drag: number;
  smokes: boolean;
}

interface Bolt {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  path: number[];
  forks: number[][];
  t: number;
  life: number;
  every: number;
  next: number;
  jag: number;
  forkN: number;
  r: number;
  g: number;
  b: number;
  px: number;
  hold: number;
  flk: number;
  /** drawn fat: a soft wide glow, a bright band and a white-hot core, rather than a hard wire */
  glow: boolean;
}

interface Crawl {
  x: number;
  y: number;
  z: number;
  rad: number;
  h: number;
  t: number;
  life: number;
  follow?: { x: number; z: number; alive: boolean };
}

interface Scar extends ScarDraw {
  life: number;
}

export interface Fire {
  x: number;
  z: number;
  r: number;
  t: number;
  life: number;
  owe: number;
  oweSmoke: number;
  tick: number;
  foes: boolean;
}

export interface Blast {
  r: number;
  fire?: boolean;
  scar?: boolean;
  burn?: number;
  foes?: boolean;
  shake?: number;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Piece extends DebrisPiece {
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  s0: [number, number, number];
  t: number;
  life: number;
  kind: number;
}

const DEBRIS = 0;
const SPENT = 1;
const CHIP = 2;
const CAP = [DEBRIS_MAX, 40, 56];
const BOUNCE = [0.32, 0.45, 0.25];

const BRASS: [number, number, number] = [0.6, 0.41, 0.12];
const HULL: [number, number, number] = [0.62, 0.1, 0.07];
const GREY: [number, number, number] = [0.34, 0.33, 0.31];

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

interface SpriteFx {
  key: string;
  x: number;
  y: number;
  z: number;
  vy: number;
  t: number;
  rate: number;
  scale: number;
  alpha: number;
  blend: boolean;
  lit: boolean;
  tint?: [number, number, number];
}

interface Tracer {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  t: number;
  life: number;
  r: number;
  g: number;
  b: number;
  a: number;
  px: number;
  da?: number;
  len?: number;
}

interface MuzzleLook {
  life: number;
  len: number;
  px: number;
  petals: number;
  fan: number;
  core: [number, number, number];
  rim: [number, number, number];
}

const MUZZLE: Record<string, MuzzleLook> = {
  hornet: { life: 0.06, len: 0.7, px: 11, petals: 2, fan: 0.9, core: [2.4, 2.0, 1.35], rim: [2.1, 1.05, 0.35] },
  kestrel: { life: 0.05, len: 0.6, px: 10, petals: 2, fan: 0.75, core: [2.2, 1.85, 1.25], rim: [1.9, 0.95, 0.3] },
  breaker: { life: 0.085, len: 1.0, px: 14, petals: 4, fan: 0.7, core: [2.5, 2.0, 1.3], rim: [2.2, 1.0, 0.3] },
  lance: { life: 0.11, len: 0.85, px: 10, petals: 2, fan: 1.57, core: [1.5, 2.4, 2.6], rim: [0.45, 1.6, 2.0] },
};

interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
  life: number;
  col?: [number, number, number];
  ember?: boolean;
}

interface Flash extends DynLight {
  t: number;
  life: number;
  k: number;
}

interface Glitch {
  x: number;
  z: number;
  y0: number;
  h: number;
  t: number;
  life: number;
  r: number;
  g: number;
  b: number;
  seed: number;
}

export class Fx {
  private sprites: SpriteFx[] = [];
  private tracers: Tracer[] = [];
  private flashes: Flash[] = [];
  private glitches: Glitch[] = [];
  private thrown: Spark[] = [];
  private pieces: Piece[] = [];
  solid: ((x: number, z: number) => boolean) | null = null;
  tones: Partial<Record<string, [number, number, number]>> = {};
  private puffs: Puff[] = [];
  private bolts: Bolt[] = [];
  private crawls: Crawl[] = [];
  private scars: Scar[] = [];
  readonly fires: Fire[] = [];
  shards: Shards | null = null;
  readonly lights: DynLight[] = [];
  private shakeT = 0;
  private shakeLife = 0;
  private shakeAmp = 0;
  shakeX = 0;
  shakeY = 0;
  readonly gun = { on: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1 };
  private flare: { look: MuzzleLook; t: number; seed: number } | null = null;

  constructor(private atlas: WorldAtlas) {}

  clear() {
    this.sprites.length = 0;
    this.tracers.length = 0;
    this.flashes.length = 0;
    this.glitches.length = 0;
    this.thrown.length = 0;
    this.pieces.length = 0;
    this.puffs.length = 0;
    this.bolts.length = 0;
    this.crawls.length = 0;
    this.scars.length = 0;
    this.fires.length = 0;
    this.shards?.clear();
    this.flare = null;
    this.shakeT = this.shakeLife = 0;
  }

  puff(kind: number, x: number, y: number, z: number, o: Partial<Omit<Puff, 'kind' | 'x' | 'y' | 'z'>> = {}) {
    if (this.puffs.length >= PUFF_MAX) {
      let i = this.puffs.findIndex((p) => p.kind !== FIRE);
      if (i < 0) i = 0;
      this.puffs.splice(i, 1);
    }
    const p: Puff = {
      kind,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 0.3,
      grow: 0.3,
      age: 0,
      t: 0,
      life: 1,
      delay: 0,
      seed: Math.random() * 100,
      rot: Math.random() * 6.28,
      spin: rnd(-0.6, 0.6),
      buoy: 0,
      drag: 2,
      r: kind === FIRE ? 0 : 0.5,
      g: 0.5,
      b: 0.5,
      heat: 1,
      smokes: false,
      ...o,
    };
    this.puffs.push(p);
    return p;
  }

  private dustCol(): [number, number, number] {
    const f = this.tones.floor ?? GREY;
    return [0.1 + f[0] * 0.6, 0.095 + f[1] * 0.6, 0.09 + f[2] * 0.6];
  }

  explode(x: number, y: number, z: number, o: Blast) {
    const R = o.r;
    const fire = o.fire !== false;
    if (fire) {
      for (let i = 0; i < 3; i++) {
        this.puff(FIRE, x + rnd(-0.15, 0.15) * R, y + rnd(0, 0.25) * R, z + rnd(-0.15, 0.15) * R, {
          size: R * rnd(0.2, 0.26),
          grow: R * 1.1,
          life: rnd(0.1, 0.15),
          heat: 1.0,
          drag: 4,
          vy: R * 1.2,
        });
      }
      const n = Math.round(7 + R * 2.5);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd(-0.3, 0.3);
        const up = rnd(0.15, 0.95);
        const sp = R * rnd(3.2, 6.2);
        const c = Math.sqrt(1 - up * up);
        this.puff(FIRE, x + Math.cos(a) * R * 0.15, y + R * 0.1, z + Math.sin(a) * R * 0.15, {
          vx: Math.cos(a) * c * sp,
          vy: up * sp * 0.8 + R,
          vz: Math.sin(a) * c * sp,
          size: R * rnd(0.2, 0.3),
          grow: R * rnd(0.8, 1.2),
          life: rnd(0.35, 0.6),
          heat: rnd(0.62, 0.8),
          drag: rnd(5, 7),
          buoy: 3.5,
          smokes: Math.random() < 0.45,
        });
      }
      for (let i = 0; i < 3 + R * 1.5; i++) {
        this.puff(SMOKE, x + rnd(-0.4, 0.4) * R, y + R * rnd(0.3, 0.8), z + rnd(-0.4, 0.4) * R, {
          vx: rnd(-0.5, 0.5),
          vy: rnd(1.0, 2.0),
          vz: rnd(-0.5, 0.5),
          size: R * rnd(0.18, 0.26),
          grow: R * rnd(0.22, 0.32),
          life: rnd(0.7, 1.2),
          delay: rnd(0.1, 0.3),
          buoy: 1.0,
          drag: 1.2,
          r: 0.13,
          g: 0.12,
          b: 0.115,
          heat: 0.85,
        });
      }
      this.flash(x, y + 0.8, z, 1.6, 0.8, 0.28, R * 2.6, 0.36);
      this.flash(x, y + 0.4, z, 1.1, 0.5, 0.16, R * 1.5, 0.12);
      this.embers(x, y + R * 0.3, z, Math.round(10 + R * 6), R);
    } else this.flash(x, y + 0.5, z, 0.9, 0.85, 0.75, R * 2.2, 0.15);
    const dc = this.dustCol();
    const nd = Math.round(6 + R * 3);
    for (let i = 0; i < nd; i++) {
      const a = (i / nd) * Math.PI * 2 + rnd(-0.35, 0.35);
      const sp = R * rnd(3.5, 6);
      this.puff(DUST, x + Math.cos(a) * R * 0.3, R * 0.2, z + Math.sin(a) * R * 0.3, {
        vx: Math.cos(a) * sp,
        vy: rnd(0.2, 0.8),
        vz: Math.sin(a) * sp,
        size: R * rnd(0.12, 0.2),
        grow: R * rnd(0.4, 0.65),
        life: rnd(0.55, 0.9),
        drag: 3.6,
        r: dc[0],
        g: dc[1],
        b: dc[2],
        heat: 1,
      });
    }
    this.sparks(x, y + 0.3, z, 0, 1, 0, Math.round(10 + R * 5), 9 + R * 2);
    const f = this.tones.floor ?? GREY;
    this.debris(x, 0.15, z, Math.round(5 + R * 2.5), [f, GREY, [f[0] * 0.6, f[1] * 0.6, f[2] * 0.6]], 0.1 + R * 0.04);
    if (o.scar !== false) this.scar(x, z, R * 1.15, CRATER, fire ? [1.7, 0.55, 0.12] : [0, 0, 0], 0.9, fire ? 0.85 : 0.25);
    if (o.burn) this.burn(x, z, R * 0.75, o.burn, !!o.foes);
    if (o.shake !== 0) this.shake(o.shake ?? Math.min(0.016, 0.004 + R * 0.003), 0.4);
  }

  embers(x: number, y: number, z: number, n: number, spread = 1) {
    for (let i = 0; i < n; i++) {
      if (this.thrown.length > 300) this.thrown.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(0.6, 2.6) * spread;
      this.thrown.push({
        x: x + Math.cos(a) * 0.2 * spread,
        y,
        z: z + Math.sin(a) * 0.2 * spread,
        vx: Math.cos(a) * sp,
        vy: rnd(2.0, 5.0),
        vz: Math.sin(a) * sp,
        t: 0,
        life: rnd(0.7, 1.7),
        ember: true,
      });
    }
  }

  burn(x: number, z: number, r: number, life: number, foes: boolean) {
    if (this.fires.length >= 10) this.fires.shift();
    this.fires.push({ x, z, r, t: 0, life, owe: 0, oweSmoke: 0, tick: 0.2, foes });
    this.scar(x, z, r * 1.3, SCORCH, [1.2, 0.4, 0.1], life * 0.5, 0.9);
  }

  dust(x: number, z: number, n: number, size: number, speed: number, dirX = 0, dirZ = 0) {
    const dc = this.dustCol();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * rnd(0.4, 1);
      this.puff(DUST, x + Math.cos(a) * size * 0.5, size * 0.6, z + Math.sin(a) * size * 0.5, {
        vx: Math.cos(a) * sp + dirX,
        vy: rnd(0.3, 1.2),
        vz: Math.sin(a) * sp + dirZ,
        size: size * rnd(0.7, 1.1),
        grow: size * rnd(0.8, 1.4),
        life: rnd(0.5, 0.9),
        drag: 3.5,
        r: dc[0],
        g: dc[1],
        b: dc[2],
        heat: 0.9,
      });
    }
  }

  steam(x: number, y: number, z: number, n: number, size = 0.3) {
    for (let i = 0; i < n; i++) {
      this.puff(STEAM, x + rnd(-0.2, 0.2), y + rnd(0, 0.3), z + rnd(-0.2, 0.2), {
        vx: rnd(-0.8, 0.8),
        vy: rnd(1, 2.4),
        vz: rnd(-0.8, 0.8),
        size: size * rnd(0.7, 1.2),
        grow: size * rnd(1, 1.8),
        life: rnd(0.8, 1.5),
        delay: rnd(0, 0.25),
        drag: 1.8,
        buoy: 0.6,
        r: 0.78,
        g: 0.84,
        b: 0.86,
        heat: 1,
      });
    }
  }

  scar(x: number, z: number, r: number, kind: number, glow: [number, number, number], cool: number, soot: number, life = 45) {
    if (this.scars.length >= SCAR_MAX) this.scars.shift();
    this.scars.push({ x, z, r, kind, seed: Math.random() * 50, t: 0, gr: glow[0], gg: glow[1], gb: glow[2], cool, soot, fade: 1, life });
  }

  private jagged(ax: number, ay: number, az: number, bx: number, by: number, bz: number, jag: number, levels: number): number[] {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    let ux = -dz;
    let uy = 0;
    let uz = dx;
    if (ux * ux + uz * uz < 1e-6 * len * len) {
      ux = 1;
      uz = 0;
    }
    let ul = Math.hypot(ux, uy, uz);
    ux /= ul;
    uy /= ul;
    uz /= ul;
    let vx = (dy * uz - dz * uy) / len;
    let vy = (dz * ux - dx * uz) / len;
    let vz = (dx * uy - dy * ux) / len;
    ul = Math.hypot(vx, vy, vz) || 1;
    vx /= ul;
    vy /= ul;
    vz /= ul;
    let pts = [ax, ay, az, bx, by, bz];
    let amp = len * jag;
    for (let l = 0; l < levels; l++) {
      const next: number[] = [];
      for (let i = 0; i + 3 < pts.length; i += 3) {
        next.push(pts[i], pts[i + 1], pts[i + 2]);
        const a = (Math.random() - 0.5) * 2 * amp;
        const b = (Math.random() - 0.5) * 2 * amp;
        next.push((pts[i] + pts[i + 3]) / 2 + ux * a + vx * b, (pts[i + 1] + pts[i + 4]) / 2 + uy * a + vy * b, (pts[i + 2] + pts[i + 5]) / 2 + uz * a + vz * b);
      }
      next.push(pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]);
      pts = next;
      amp *= 0.52;
    }
    return pts;
  }

  private form(b: Bolt) {
    const len = Math.hypot(b.bx - b.ax, b.by - b.ay, b.bz - b.az);
    const levels = len > 6 ? 6 : len > 2 ? 5 : 4;
    b.path = this.jagged(b.ax, b.ay, b.az, b.bx, b.by, b.bz, b.jag, levels);
    b.forks.length = 0;
    const n = b.path.length / 3;
    for (let k = 0; k < b.forkN; k++) {
      const i = Math.floor(rnd(0.15, 0.7) * n);
      const sx = b.path[i * 3];
      const sy = b.path[i * 3 + 1];
      const sz = b.path[i * 3 + 2];
      const fl = len * rnd(0.15, 0.32);
      const tx = (b.bx - sx) / len + rnd(-0.9, 0.9);
      const ty = (b.by - sy) / len + rnd(-0.4, 0.3);
      const tz = (b.bz - sz) / len + rnd(-0.9, 0.9);
      const tl = Math.hypot(tx, ty, tz) || 1;
      const ex = sx + (tx / tl) * fl;
      const ey = Math.max(0.02, sy + (ty / tl) * fl);
      const ez = sz + (tz / tl) * fl;
      b.forks.push(this.jagged(sx, sy, sz, ex, ey, ez, b.jag * 1.3, Math.max(2, levels - 2)));
    }
  }

  bolt(ax: number, ay: number, az: number, bx: number, by: number, bz: number, o: Partial<Pick<Bolt, 'life' | 'every' | 'jag' | 'forkN' | 'r' | 'g' | 'b' | 'px' | 'hold' | 'flk' | 'glow'>> = {}) {
    if (this.bolts.length > 96) this.bolts.shift();
    const b: Bolt = { ax, ay, az, bx, by, bz, path: [], forks: [], t: 0, life: 0.25, every: 0.045, next: 0, jag: 0.12, forkN: 2, r: 0.45, g: 0.7, b: 1.6, px: 1.5, hold: 0, flk: 0.25, glow: false, ...o };
    b.next = b.every;
    this.form(b);
    this.bolts.push(b);
    return b;
  }

  strike(x: number, z: number, size = 1) {
    const top = 15;
    const ox = rnd(-2.5, 2.5);
    const oz = rnd(-2.5, 2.5);
    this.bolt(x + ox, top, z + oz, x, 0.02, z, { life: 0.34, every: 0.05, jag: 0.075, forkN: 3, px: 2.6 * size });
    this.bolt(x + ox * 0.6 + rnd(-1, 1), top * 0.6, z + oz * 0.6 + rnd(-1, 1), x + rnd(-0.6, 0.6), 0.02, z + rnd(-0.6, 0.6), { life: 0.22, every: 0.06, jag: 0.1, forkN: 1, px: 1.5 * size });
    this.flash(x, 1.5, z, 0.65, 0.85, 1.45, 6 * size, 0.24);
    this.flash(x, 0.4, z, 0.5, 0.65, 1.1, 2.6 * size, 0.1);
    this.sparks(x, 0.1, z, 0, 1, 0, 16, 8);
    this.scar(x, z, 1.7 * size, CRATER, [0.85, 1.05, 1.9], 0.55, 0.45);
    const f = this.tones.floor ?? GREY;
    this.debris(x, 0.1, z, 5, [f, GREY], 0.09 * size);
    this.dust(x, z, 6, 0.32 * size, 3.5);
    for (let i = 0; i < 3; i++) {
      this.puff(SMOKE, x + rnd(-0.3, 0.3), 0.3, z + rnd(-0.3, 0.3), {
        vy: rnd(1, 2),
        size: rnd(0.25, 0.4) * size,
        grow: 0.5 * size,
        life: rnd(1, 1.6),
        delay: rnd(0.05, 0.2),
        buoy: 0.6,
        drag: 1.5,
        r: 0.2,
        g: 0.2,
        b: 0.22,
        heat: 0.9,
      });
    }
    this.crawl(x, 0.05, z, 0.8 * size, 0.15, 0.45);
    this.shake(0.007 * size, 0.3);
  }

  arc(ax: number, ay: number, az: number, bx: number, by: number, bz: number, life = 0.24) {
    this.bolt(ax, ay, az, bx, by, bz, { life, every: 0.035, jag: 0.16, forkN: 1, px: 3.8, r: 0.35, g: 0.95, b: 1.5, glow: true });
    this.flash(bx, by, bz, 0.3, 0.75, 1.0, 3, 0.15);
  }

  chain(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    this.bolt(ax, ay, az, bx, by, bz, { life: 0.75, hold: 0.55, every: 0.05, jag: 0.12, forkN: 2, px: 6.5, r: 0.4, g: 0.85, b: 1.9, flk: 0.55, glow: true });
    this.bolt(ax, ay, az, bx, by, bz, { life: 0.5, hold: 0.35, every: 0.04, jag: 0.17, forkN: 0, px: 3.0, r: 0.4, g: 0.8, b: 1.6, flk: 0.35, glow: true });
    this.flash(bx, by, bz, 0.45, 0.8, 1.5, 4, 0.45);
    this.sparks(bx, by, bz, 0, 1, 0, 10, 6);
  }

  crawl(x: number, y: number, z: number, rad: number, h: number, life: number, follow?: Crawl['follow']) {
    if (this.crawls.length > 24) this.crawls.shift();
    this.crawls.push({ x, y, z, rad, h, t: 0, life, follow });
  }

  debris(x: number, y: number, z: number, n: number, cols: [number, number, number][], size: number, px = 0, pz = 0) {
    for (let i = 0; i < n; i++) {
      this.room(DEBRIS);
      const a = Math.random() * Math.PI * 2;
      const sp = 1.6 + Math.random() * 3.6;
      const c = cols[i % cols.length];
      const k = size * (0.55 + Math.random() * 0.7);
      const plate = Math.random() < 0.4;
      const s0: [number, number, number] = plate ? [k * 1.3, k * 0.32, k * (0.8 + Math.random() * 0.4)] : [k, k * (0.7 + Math.random() * 0.5), k * (0.7 + Math.random() * 0.5)];
      const w = 6 + Math.random() * 12;
      _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const shade = 0.85 + Math.random() * 0.25;
      this.pieces.push({
        x: x + Math.cos(a) * 0.2,
        y: y + (Math.random() - 0.5) * 0.4,
        z: z + Math.sin(a) * 0.2,
        q: new THREE.Quaternion().setFromAxisAngle(_v, Math.random() * 6.28),
        sx: s0[0],
        sy: s0[1],
        sz: s0[2],
        r: c[0] * shade,
        g: c[1] * shade,
        b: c[2] * shade,
        vx: Math.cos(a) * sp + px * 2.2,
        vy: 2.2 + Math.random() * 3.6,
        vz: Math.sin(a) * sp + pz * 2.2,
        wx: _v.x * w,
        wy: _v.y * w,
        wz: _v.z * w,
        s0,
        t: 0,
        life: 3.2 + Math.random() * 2.2,
        kind: DEBRIS,
        shape: SHARD,
      });
    }
  }

  private room(kind: number) {
    let n = 0;
    let first = -1;
    for (let i = 0; i < this.pieces.length; i++) {
      if (this.pieces[i].kind !== kind) continue;
      if (first < 0) first = i;
      n++;
    }
    if (n >= CAP[kind] && first >= 0) this.pieces.splice(first, 1);
    else if (this.pieces.length >= DEBRIS_MAX) this.pieces.shift();
  }

  casing(x: number, y: number, z: number, fx: number, fz: number, shell = false) {
    this.room(SPENT);
    const rx = -fz;
    const rz = fx;
    const out = 2.0 + Math.random() * 1.3;
    const back = -0.3 - Math.random() * 0.6;
    const d = shell ? 0.085 : 0.06;
    const s0: [number, number, number] = [d, d * (shell ? 2.3 : 2.1), d];
    _v.set(fx + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.4, fz + (Math.random() - 0.5) * 0.5).normalize();
    const w = 16 + Math.random() * 12;
    const c = shell ? HULL : BRASS;
    const shade = 0.9 + Math.random() * 0.2;
    this.pieces.push({
      x: x + rx * 0.1,
      y,
      z: z + rz * 0.1,
      q: new THREE.Quaternion().setFromUnitVectors(_up, new THREE.Vector3(fx, 0, fz).normalize()),
      sx: s0[0],
      sy: s0[1],
      sz: s0[2],
      r: c[0] * shade,
      g: c[1] * shade,
      b: c[2] * shade,
      vx: rx * out + fx * back,
      vy: 2.6 + Math.random() * 1.4,
      vz: rz * out + fz * back,
      wx: _v.x * w,
      wy: _v.y * w,
      wz: _v.z * w,
      s0,
      t: 0,
      life: 2.6 + Math.random() * 0.9,
      kind: SPENT,
      shape: CASING,
    });
  }

  chips(x: number, y: number, z: number, nx: number, ny: number, nz: number, what: string) {
    const tone = this.tones[what] ?? GREY;
    const n = 2 + (Math.random() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      this.room(CHIP);
      const ux = nx + (Math.random() - 0.5) * 1.3;
      const uz = nz + (Math.random() - 0.5) * 1.3;
      const sp = 1.4 + Math.random() * 2.4;
      const k = 0.045 + Math.random() * 0.04;
      const s0: [number, number, number] = [k * 1.2, k * (0.5 + Math.random() * 0.4), k];
      _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      const w = 8 + Math.random() * 14;
      const c = i === 0 || Math.random() < 0.5 ? tone : GREY;
      const shade = 0.75 + Math.random() * 0.35;
      this.pieces.push({
        x: x + nx * 0.08,
        y: y + ny * 0.08,
        z: z + nz * 0.08,
        q: new THREE.Quaternion().setFromAxisAngle(_v, Math.random() * 6.28),
        sx: s0[0],
        sy: s0[1],
        sz: s0[2],
        r: c[0] * shade,
        g: c[1] * shade,
        b: c[2] * shade,
        vx: ux * sp,
        vy: ny * sp + 1.2 + Math.random() * 2.2,
        vz: uz * sp,
        wx: _v.x * w,
        wy: _v.y * w,
        wz: _v.z * w,
        s0,
        t: 0,
        life: 2.2 + Math.random() * 1.6,
        kind: CHIP,
        shape: SHARD,
      });
    }
  }

  splash(x: number, z: number, light: [number, number, number]) {
    const col: [number, number, number] = [0.62 * (0.35 + light[0]), 0.74 * (0.35 + light[1]), 0.76 * (0.35 + light[2])];
    for (let i = 0; i < 9; i++) {
      if (this.thrown.length > 220) this.thrown.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = 0.7 + Math.random() * 1.4;
      this.thrown.push({ x: x + Math.cos(a) * 0.15, y: 0.05, z: z + Math.sin(a) * 0.15, vx: Math.cos(a) * sp, vy: 2.2 + Math.random() * 1.8, vz: Math.sin(a) * sp, t: 0, life: 0.6, col });
    }
  }

  sparks(x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number, speed = 7, spread = 1.5, col?: [number, number, number]) {
    for (let i = 0; i < n; i++) {
      if (this.thrown.length > 220) this.thrown.shift();
      const ux = dx + (Math.random() - 0.5) * spread;
      const uy = dy + (Math.random() - 0.5) * spread + 0.45 * (spread / 1.5);
      const uz = dz + (Math.random() - 0.5) * spread;
      const l = Math.hypot(ux, uy, uz) || 1;
      const s = (speed * (0.45 + Math.random() * 0.8)) / l;
      this.thrown.push({ x, y, z, vx: ux * s, vy: uy * s, vz: uz * s, t: 0, life: 0.14 + Math.random() * 0.2, col });
    }
  }

  spawn(key: string, x: number, y: number, z: number, o: Partial<Pick<SpriteFx, 'vy' | 'rate' | 'scale' | 'alpha' | 'blend' | 'lit' | 'tint'>> = {}) {
    if (!this.atlas.anims[key]) return;
    if (this.sprites.length > 160) this.sprites.shift();
    this.sprites.push({ key, x, y, z, vy: o.vy ?? 0, t: 0, rate: o.rate ?? 1, scale: o.scale ?? 1, alpha: o.alpha ?? 1, blend: o.blend ?? false, lit: o.lit ?? false, tint: o.tint });
  }

  tracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: [number, number, number], life = 0.07, a = 0.9, px = 1.4) {
    if (this.tracers.length > 120) this.tracers.shift();
    this.tracers.push({ ax, ay, az, bx, by, bz, t: 0, life, r: color[0], g: color[1], b: color[2], a, px });
  }

  gunTracer(ax: number, ay: number, az: number, dx: number, dz: number, len: number, da: number, color: [number, number, number], life: number, a: number, px: number) {
    this.tracer(ax, ay, az, ax + dx * len, ay, az + dz * len, color, life, a, px);
    const t = this.tracers[this.tracers.length - 1];
    t.da = da;
    t.len = len;
  }

  muzzle(gun: string, seed: number) {
    const look = MUZZLE[gun];
    if (look) this.flare = { look, t: 0, seed };
  }

  flash(x: number, y: number, z: number, r: number, g: number, b: number, radius: number, life: number) {
    if (this.flashes.length > 24) this.flashes.shift();
    this.flashes.push({ x, y, z, r, g, b, radius, t: 0, life, k: 1 });
  }

  glitch(x: number, z: number, h: number, color: [number, number, number] = [0.45, 1.0, 0.92], life = 0.6, y0 = 0) {
    this.glitches.push({ x, z, y0, h, t: 0, life, r: color[0], g: color[1], b: color[2], seed: Math.random() * 1000 });
  }

  shake(amp: number, life = 0.35) {
    if (amp * (1 - this.shakeT / Math.max(this.shakeLife, 1e-3)) > this.shakeAmp * (1 - this.shakeT / Math.max(this.shakeLife, 1e-3)) || this.shakeT >= this.shakeLife) {
      this.shakeAmp = amp;
      this.shakeLife = life;
      this.shakeT = 0;
    }
  }

  update(dt: number) {
    const A = this.atlas.anims;
    let n = 0;
    for (const s of this.sprites) {
      s.t += dt * s.rate;
      s.y += s.vy * dt;
      const a = A[s.key];
      if (a.loop || s.t < a.dur) this.sprites[n++] = s;
    }
    this.sprites.length = n;
    n = 0;
    for (const t of this.tracers) {
      t.t += dt;
      if (t.t < t.life) this.tracers[n++] = t;
    }
    this.tracers.length = n;
    if (this.flare && (this.flare.t += dt) >= this.flare.look.life) this.flare = null;
    n = 0;
    for (const f of this.flashes) {
      f.t += dt;
      if (f.t < f.life) this.flashes[n++] = f;
    }
    this.flashes.length = n;
    n = 0;
    for (const g of this.glitches) {
      g.t += dt;
      if (g.t < g.life) this.glitches[n++] = g;
    }
    this.glitches.length = n;
    n = 0;
    const drag = Math.pow(0.15, dt);
    const airy = Math.pow(0.35, dt);
    for (const s of this.thrown) {
      s.t += dt;
      if (s.ember) {
        s.vy -= 2.2 * dt;
        s.vx = s.vx * airy + Math.sin(s.t * 7 + s.life * 40) * 1.5 * dt;
        s.vy *= airy;
        s.vz = s.vz * airy + Math.cos(s.t * 6 + s.life * 31) * 1.5 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        if (s.t < s.life) this.thrown[n++] = s;
        continue;
      }
      s.vy -= 15 * dt;
      s.vx *= drag;
      s.vy *= drag;
      s.vz *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.col && s.y < 0.03 && s.vy < 0) s.t = s.life;
      else if (s.y < 0.02 && s.vy < 0) {
        s.y = 0.02;
        s.vy *= -0.3;
        s.vx *= 0.6;
        s.vz *= 0.6;
      }
      if (s.t < s.life) this.thrown[n++] = s;
    }
    this.thrown.length = n;
    n = 0;
    for (const p of this.pieces) {
      p.t += dt;
      if (p.t >= p.life) continue;
      this.pieces[n++] = p;
      const low = Math.min(p.s0[0], p.s0[1], p.s0[2]) * 0.42;
      const resting = p.y <= low + 0.002 && Math.abs(p.vy) < 0.01;
      if (!resting) {
        p.vy -= 18 * dt;
        const nx = p.x + p.vx * dt;
        const nz = p.z + p.vz * dt;
        if (this.solid && this.solid(nx, p.z)) p.vx *= -0.35;
        else p.x = nx;
        if (this.solid && this.solid(p.x, nz)) p.vz *= -0.35;
        else p.z = nz;
        p.y += p.vy * dt;
        if (p.y < low) {
          p.y = low;
          if (p.vy < -1.2) {
            p.vy *= -BOUNCE[p.kind];
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.wx *= 0.5;
            p.wy *= 0.5;
            p.wz *= 0.5;
          } else p.vy = 0;
        }
      } else {
        const f = Math.pow(0.004, dt);
        p.vx *= f;
        p.vz *= f;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.wx *= f;
        p.wy *= f;
        p.wz *= f;
        let best = 0;
        let bd = 0;
        for (let a = 0; a < 3; a++) {
          _v.set(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0).applyQuaternion(p.q);
          const d = Math.abs(_v.y) / Math.max(0.2, p.s0[a] / Math.max(p.s0[0], p.s0[1], p.s0[2]));
          if (d > bd) {
            bd = d;
            best = a;
          }
        }
        _v.set(best === 0 ? 1 : 0, best === 1 ? 1 : 0, best === 2 ? 1 : 0).applyQuaternion(p.q);
        if (_v.y < 0) _v.negate();
        _q.setFromUnitVectors(_v, _up);
        _q2.copy(_q).multiply(p.q);
        p.q.slerp(_q2, Math.min(1, dt * 9));
        p.y += (p.s0[best] * 0.45 - p.y) * Math.min(1, dt * 9);
      }
      const w = Math.hypot(p.wx, p.wy, p.wz);
      if (w > 1e-3) p.q.premultiply(_q.setFromAxisAngle(_v.set(p.wx / w, p.wy / w, p.wz / w), w * dt));
      const k = Math.min(1, (p.life - p.t) / 0.45);
      p.sx = p.s0[0] * k;
      p.sy = p.s0[1] * k;
      p.sz = p.s0[2] * k;
    }
    this.pieces.length = n;
    if (this.shakeT < this.shakeLife) {
      this.shakeT += dt;
      const k = Math.max(0, 1 - this.shakeT / this.shakeLife);
      const e = k * k * this.shakeAmp;
      this.shakeX = Math.sin(this.shakeT * 37) * e;
      this.shakeY = Math.cos(this.shakeT * 29) * e * 0.8;
    } else {
      this.shakeX = this.shakeY = 0;
    }
    this.updatePuffs(dt);
    n = 0;
    for (const b of this.bolts) {
      b.t += dt;
      if (b.t >= b.life) continue;
      b.next -= dt;
      if (b.next <= 0) {
        b.next = b.every;
        this.form(b);
      }
      this.bolts[n++] = b;
    }
    this.bolts.length = n;
    n = 0;
    for (const c of this.crawls) {
      c.t += dt;
      if (c.follow) {
        if (!c.follow.alive) c.t = c.life;
        c.x = c.follow.x;
        c.z = c.follow.z;
      }
      if (c.t < c.life) this.crawls[n++] = c;
    }
    this.crawls.length = n;
    n = 0;
    for (const sc of this.scars) {
      sc.t += dt;
      sc.fade = Math.min(1, (sc.life - sc.t) / 3);
      if (sc.t < sc.life) this.scars[n++] = sc;
    }
    this.scars.length = n;
    this.updateFires(dt);
    if (this.shards && dt > 0) this.shards.update(dt, (x, z) => !this.solid || !this.solid(x, z));
    this.lights.length = 0;
    for (const f of this.flashes) {
      const k = 1 - f.t / f.life;
      this.lights.push({ x: f.x, y: f.y, z: f.z, r: f.r * k, g: f.g * k, b: f.b * k, radius: f.radius });
    }
    for (const f of this.fires) {
      const k = Math.min(1, f.t * 4, (f.life - f.t) / 1.2) * (0.8 + 0.2 * Math.sin(f.t * 23 + f.x) * Math.sin(f.t * 13.7 + f.z));
      this.lights.push({ x: f.x, y: 0.7, z: f.z, r: 1.5 * k, g: 0.62 * k, b: 0.2 * k, radius: 2.4 + f.r * 2.2 });
    }
  }

  private updatePuffs(dt: number) {
    let n = 0;
    for (const p of this.puffs) {
      p.t += dt;
      if (p.t < p.delay) {
        this.puffs[n++] = p;
        continue;
      }
      const lt = p.t - p.delay;
      p.age = lt / p.life;
      if (p.age >= 1) {
        if (p.smokes && this.puffs.length < PUFF_MAX - 4) {
          this.puffs.push({
            ...p,
            kind: SMOKE,
            t: 0,
            delay: 0,
            age: 0,
            life: rnd(0.6, 1.0),
            size: p.size * 0.75,
            grow: p.size * 0.4,
            vx: p.vx * 0.3,
            vy: Math.max(0.6, p.vy * 0.3),
            vz: p.vz * 0.3,
            buoy: 0.7,
            drag: 1.4,
            r: 0.12,
            g: 0.11,
            b: 0.105,
            heat: 0.8,
            smokes: false,
            seed: Math.random() * 100,
          });
        }
        continue;
      }
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr;
      p.vy *= dr;
      p.vz *= dr;
      p.vy += p.buoy * dt;
      const nx = p.x + p.vx * dt;
      const nz = p.z + p.vz * dt;
      if (this.solid && this.solid(nx, p.z)) p.vx *= -0.2;
      else p.x = nx;
      if (this.solid && this.solid(p.x, nz)) p.vz *= -0.2;
      else p.z = nz;
      p.y += p.vy * dt;
      p.size += p.grow * dt * (1 - p.age * 0.8);
      p.rot += p.spin * dt;
      const low = p.size * 0.42;
      if (p.y < low) {
        p.y = low;
        if (p.vy < 0) p.vy = 0;
      }
      this.puffs[n++] = p;
    }
    this.puffs.length = n;
  }

  private updateFires(dt: number) {
    let n = 0;
    for (const f of this.fires) {
      f.t += dt;
      if (f.t >= f.life) continue;
      this.fires[n++] = f;
      const k = Math.min(1, f.t * 5, (f.life - f.t) / 1.0);
      f.owe += dt * (18 + f.r * f.r * 22) * k;
      while (f.owe >= 1) {
        f.owe -= 1;
        const a = Math.random() * Math.PI * 2;
        const d = Math.sqrt(Math.random()) * f.r;
        this.puff(FIRE, f.x + Math.cos(a) * d, 0.12, f.z + Math.sin(a) * d, {
          vx: rnd(-0.2, 0.2),
          vy: rnd(1.8, 3.0),
          vz: rnd(-0.2, 0.2),
          size: rnd(0.17, 0.3) * (0.6 + 0.4 * k) * (1 - (d / f.r) * 0.35),
          grow: 0.04,
          life: rnd(0.26, 0.48),
          heat: rnd(0.5, 0.72),
          buoy: 2.0,
          drag: 2.0,
          smokes: Math.random() < 0.08,
          r: 1,
          rot: rnd(-0.12, 0.12),
          spin: 0,
        });
      }
      f.oweSmoke += dt * (1.2 + f.r * 1.2) * k;
      while (f.oweSmoke >= 1) {
        f.oweSmoke -= 1;
        this.puff(SMOKE, f.x + rnd(-0.5, 0.5) * f.r, 0.8 + rnd(0, 0.4), f.z + rnd(-0.5, 0.5) * f.r, {
          vx: rnd(-0.25, 0.25),
          vy: rnd(0.8, 1.5),
          vz: rnd(-0.25, 0.25),
          size: rnd(0.18, 0.28),
          grow: rnd(0.22, 0.36),
          life: rnd(1.0, 1.6),
          buoy: 0.4,
          drag: 1,
          r: 0.14,
          g: 0.13,
          b: 0.125,
          heat: 0.6,
        });
      }
      if (Math.random() < dt * 6 * k) this.embers(f.x + rnd(-0.5, 0.5) * f.r, 0.4, f.z + rnd(-0.5, 0.5) * f.r, 1, 0.5);
    }
    this.fires.length = n;
  }

  private puffList: Puff[] = [];

  draw(r: Renderer, cx: number, cy: number, cz: number) {
    r.debris.set(this.pieces);
    const pl = this.puffList;
    pl.length = 0;
    for (const p of this.puffs) if (p.t >= p.delay) pl.push(p);
    r.puffs.set(pl, r.camera.position);
    r.scars.set(this.scars);
    this.drawBolts(r);
    const A = this.atlas.anims;
    for (const s of this.sprites) {
      const a = A[s.key];
      const n = a.frames.length;
      const i = a.loop ? Math.floor((s.t / a.dur) * n) % n : Math.min(n - 1, Math.floor((s.t / a.dur) * n));
      const fr = a.frames[i];
      const fade = s.blend ? Math.min(1, (1 - s.t / a.dur) * 2.5) : 1;
      const d = { x: s.x, y: s.y, z: s.z, frame: fr, scale: s.scale, alpha: s.alpha * fade, lit: s.lit, sphere: true, tint: s.tint };
      if (s.blend) r.sprites.drawFx(d, Math.hypot(s.x - cx, s.y - cy, s.z - cz));
      else r.sprites.draw(d);
    }
    const cam = r.camera.position;
    for (const s of this.thrown) {
      if (s.ember) {
        const k = 1 - s.t / s.life;
        const wink = 0.55 + 0.45 * Math.sin(s.t * 31 + s.life * 97);
        const tl = 0.03;
        r.lines.add(cam, s.x, s.y, s.z, s.x - s.vx * tl, s.y - s.vy * tl - 0.02, s.z - s.vz * tl, 1.6, 1.3, 0.45 + 0.45 * k, 0.12 + 0.3 * k * k, Math.min(1, k * 2) * wink, 0);
        continue;
      }
      if (s.col) {
        const tl = 0.05;
        r.lines.add(cam, s.x, s.y, s.z, s.x - s.vx * tl, s.y - s.vy * tl, s.z - s.vz * tl, 2.2, s.col[0], s.col[1], s.col[2], 0.9);
        continue;
      }
      const k = 1 - s.t / s.life;
      const tl = 0.028;
      r.lines.add(cam, s.x, s.y, s.z, s.x - s.vx * tl, s.y - s.vy * tl, s.z - s.vz * tl, 1.7, 1.25, 0.62 + 0.5 * k, 0.22 + 0.7 * k * k, Math.min(1, k * 1.6), 0);
    }
    const G = this.gun;
    for (const t of this.tracers) {
      if (t.len !== undefined && G.on && t.t < 0.1) {
        const c = Math.cos(t.da ?? 0);
        const sn = Math.sin(t.da ?? 0);
        t.ax = G.x;
        t.ay = G.y;
        t.az = G.z;
        t.bx = G.x + (G.dx * c + G.dz * sn) * t.len;
        t.by = G.y + G.dy * t.len;
        t.bz = G.z + (G.dz * c - G.dx * sn) * t.len;
      }
      const k = 1 - t.t / t.life;
      r.lines.add(cam, t.ax, t.ay, t.az, t.bx, t.by, t.bz, t.px, t.r, t.g, t.b, t.a * k * 0.6, t.a * k);
    }
    const F = this.flare;
    if (F && G.on) {
      const L = F.look;
      const u = F.t / L.life;
      const fade = 1 - u * u;
      const h = (i: number) => {
        const v = Math.sin(F.seed * 91.7 + i * 47.3) * 43758.5453;
        return v - Math.floor(v);
      };
      const len = L.len * (0.8 + 0.35 * u) * (0.85 + 0.3 * h(0));
      for (let i = 0; i < L.petals; i++) {
        const inner = i >= 2;
        const ang = (i % 2 === 0 ? 1 : -1) * L.fan * (0.55 + 0.45 * h(i + 1)) * (inner ? 0.5 : 1);
        const pl = len * (0.42 + 0.24 * h(i + 7)) * (inner ? 1.3 : 1);
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        r.lines.add(cam, G.x, G.y, G.z, G.x + (G.dx * c + G.dz * sn) * pl, G.y + G.dy * pl, G.z + (G.dz * c - G.dx * sn) * pl, L.px * 0.55, L.rim[0], L.rim[1], L.rim[2], fade * 0.9, 0, L.px * 0.08);
      }
      r.lines.add(cam, G.x - G.dx * 0.02, G.y - G.dy * 0.02, G.z - G.dz * 0.02, G.x + G.dx * len, G.y + G.dy * len, G.z + G.dz * len, L.px, L.core[0], L.core[1], L.core[2], fade, fade * 0.25, L.px * 0.12);
      r.lines.add(cam, G.x - G.dx * 0.04, G.y - G.dy * 0.04, G.z - G.dz * 0.04, G.x + G.dx * 0.07, G.y + G.dy * 0.07, G.z + G.dz * 0.07, L.px * 1.6, L.core[0], L.core[1], L.core[2], fade * 0.85, fade * 0.85);
    }
    for (const g of this.glitches) {
      const p = g.t / g.life;
      const spread = 0.55 * (1 - p * 0.8);
      for (let i = 0; i < 7; i++) {
        const h = Math.sin(g.seed + i * 12.9898 + Math.floor(g.t * 30) * 78.233) * 43758.5453;
        const rnd = h - Math.floor(h);
        if (rnd < 0.3) continue;
        const ang = (i / 7) * Math.PI * 2 + g.seed;
        const ox = Math.cos(ang) * spread * (0.4 + (i % 3) * 0.3);
        const oz = Math.sin(ang) * spread * (0.4 + (i % 3) * 0.3);
        const y0 = g.y0 + g.h * rnd * 0.25;
        const y1 = g.y0 + g.h * (0.7 + rnd * 0.3);
        const a = (1 - p) * 0.85 * rnd;
        r.lines.add(cam, g.x + ox, y0, g.z + oz, g.x + ox, y1, g.z + oz, 1.3, g.r, g.g, g.b, a * 0.3, a);
      }
    }
  }

  private drawBolts(r: Renderer) {
    const cam = r.camera.position;
    const seg = (pts: number[], px: number, cr: number, cg: number, cb: number, a: number, er: number, eg: number, eb: number, ea: number) => {
      for (let i = 0; i + 5 < pts.length; i += 3) {
        r.lines.add(cam, pts[i], pts[i + 1], pts[i + 2], pts[i + 3], pts[i + 4], pts[i + 5], px * 3, er, eg, eb, ea);
      }
      for (let i = 0; i + 5 < pts.length; i += 3) {
        r.lines.add(cam, pts[i], pts[i + 1], pts[i + 2], pts[i + 3], pts[i + 4], pts[i + 5], px, cr, cg, cb, a);
      }
    };
    const fat = (pts: number[], px: number, k: number, cr: number, cg: number, cb: number) => {
      const strip = (w: number, r0: number, g0: number, b0: number, a: number, soft: number) => {
        for (let i = 0; i + 5 < pts.length; i += 3) r.lines.add(cam, pts[i], pts[i + 1], pts[i + 2], pts[i + 3], pts[i + 4], pts[i + 5], w, r0, g0, b0, a, a, w, soft);
      };
      strip(px * 8, cr * 0.8, cg * 0.8, cb * 0.8, 0.3 * k, 1);
      strip(px * 2.6, cr * 1.4, cg * 1.3, cb * 1.15, 0.75 * k, 1);
      strip(px, 1.7, 1.8, 2.0, k, 0.35);
    };
    for (const b of this.bolts) {
      const p = b.t / b.life;
      const q = b.hold ? Math.max(0, (p - b.hold) / (1 - b.hold)) : p;
      const flick = p < 0.12 ? 1 : Math.sin(b.t * 70 + b.ax) > -0.3 ? 1 - q * 0.6 : b.flk;
      const k = flick * (1 - q * q);
      if (k <= 0.02) continue;
      if (b.glow) {
        fat(b.path, b.px, k, b.r, b.g, b.b);
        for (const f of b.forks) fat(f, b.px * 0.55, k * 0.8, b.r, b.g, b.b);
        continue;
      }
      seg(b.path, b.px, 1.5, 1.6, 1.8, k, b.r, b.g, b.b, 0.28 * k);
      for (const f of b.forks) seg(f, b.px * 0.65, 1.3, 1.45, 1.7, k * 0.85, b.r, b.g, b.b, 0.2 * k);
    }
    for (const c of this.crawls) {
      const k = 1 - c.t / c.life;
      const n = 2 + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        if (Math.random() < 0.25) continue;
        const a = Math.random() * Math.PI * 2;
        const a2 = a + rnd(0.6, 1.6) * (Math.random() < 0.5 ? -1 : 1);
        const y0 = c.y + Math.random() * c.h;
        const y1 = c.y + Math.random() * c.h;
        const pts = this.jagged(c.x + Math.cos(a) * c.rad, y0, c.z + Math.sin(a) * c.rad, c.x + Math.cos(a2) * c.rad, y1, c.z + Math.sin(a2) * c.rad, 0.22, 3);
        seg(pts, 1.2, 1.4, 1.6, 1.8, k, 0.35, 0.9, 1.5, 0.25 * k);
      }
    }
  }
}
