import { wrapAngle } from '../core/math';
import type { Level } from '../world/level';

export type BulletKind = 'orb' | 'bolt' | 'needle' | 'slug';

export const BULLET_COLORS: [number, number, number][] = [
  [1.0, 0.3, 0.16],
  [1.0, 0.74, 0.22],
  [1.0, 0.5, 0.14],
  [1.0, 0.26, 0.68],
  [0.3, 0.92, 1.0],
  [0.68, 0.42, 1.0],
  [0.9, 0.95, 1.0],
];

export const LANE = 1.15;

export interface BulletSpec {
  speed: number;
  dmg: number;
  color: number;
  kind?: BulletKind;
  r?: number;
  accel?: number;
  minSpeed?: number;
  maxSpeed?: number;
  turn?: number;
  home?: number;
  homeFor?: number;
  wave?: [number, number];
  burst?: { at: number; n: number; speed: number; color?: number; r?: number; dmg?: number };
  lob?: number;
  life?: number;
  lane?: number;
}

export function paced(s: BulletSpec, k: number): BulletSpec {
  const o: BulletSpec = { ...s, speed: s.speed * k };
  if (s.accel !== undefined) o.accel = s.accel * k * k;
  if (s.minSpeed !== undefined) o.minSpeed = s.minSpeed * k;
  if (s.maxSpeed !== undefined) o.maxSpeed = s.maxSpeed * k;
  if (s.turn !== undefined) o.turn = s.turn * k;
  if (s.home !== undefined) o.home = s.home * k;
  if (s.homeFor !== undefined) o.homeFor = s.homeFor / k;
  if (s.wave) o.wave = [s.wave[0], s.wave[1] * k];
  if (s.burst) o.burst = { ...s.burst, at: s.burst.at / k, speed: s.burst.speed * k };
  if (s.life !== undefined) o.life = s.life / k;
  return o;
}

export interface Bullet {
  x: number;
  y: number;
  z: number;
  a: number;
  v: number;
  vx: number;
  vz: number;
  age: number;
  life: number;
  r: number;
  dmg: number;
  color: number;
  kind: BulletKind;
  accel: number;
  minV: number;
  maxV: number;
  turn: number;
  home: number;
  homeFor: number;
  waveA: number;
  waveF: number;
  wavePh: number;
  burstAt: number;
  burstN: number;
  burstV: number;
  burstColor: number;
  burstR: number;
  burstDmg: number;
  lane: number;
  lob: number;
  y0: number;
  tx: number;
  tz: number;
  dead: boolean;
}

export interface BulletWorld {
  level: Level;
  px: number;
  pz: number;
  hittable: boolean;
  hitPlayer(b: Bullet): void;
  impact(b: Bullet, x: number, y: number, z: number): void;
  landed(b: Bullet, x: number, z: number): void;
}

const HIT_R = 0.3;
const MAX = 700;

export class Bullets {
  readonly list: Bullet[] = [];
  private pool: Bullet[] = [];

  clear() {
    for (const b of this.list) this.pool.push(b);
    this.list.length = 0;
  }

  get count() {
    return this.list.length;
  }

  spawn(x: number, y: number, z: number, a: number, s: BulletSpec): Bullet | null {
    if (this.list.length >= MAX) return null;
    const b = this.pool.pop() ?? ({} as Bullet);
    const kind = s.kind ?? 'orb';
    b.x = x;
    b.y = y;
    b.z = z;
    b.a = a;
    b.v = s.speed;
    b.vx = Math.cos(a) * s.speed;
    b.vz = Math.sin(a) * s.speed;
    b.age = 0;
    b.life = s.life ?? 7;
    b.r = s.r ?? (kind === 'needle' ? 0.085 : kind === 'bolt' ? 0.15 : kind === 'slug' ? 0.36 : 0.2);
    b.dmg = s.dmg;
    b.color = s.color;
    b.kind = kind;
    b.accel = s.accel ?? 0;
    b.minV = s.minSpeed ?? 0;
    b.maxV = s.maxSpeed ?? 60;
    b.turn = s.turn ?? 0;
    b.home = s.home ?? 0;
    b.homeFor = s.homeFor ?? 0;
    b.waveA = s.wave ? s.wave[0] : 0;
    b.waveF = s.wave ? s.wave[1] : 0;
    b.wavePh = 0;
    const bu = s.burst;
    b.burstAt = bu ? bu.at : -1;
    b.burstN = bu ? bu.n : 0;
    b.burstV = bu ? bu.speed : 0;
    b.burstColor = bu?.color ?? s.color;
    b.burstR = bu?.r ?? 0.18;
    b.burstDmg = bu?.dmg ?? s.dmg * 0.6;
    b.lane = s.lane ?? LANE;
    b.lob = s.lob && bu ? s.lob : 0;
    b.y0 = y;
    b.tx = x + Math.cos(a) * s.speed * (bu ? bu.at : 0);
    b.tz = z + Math.sin(a) * s.speed * (bu ? bu.at : 0);
    b.dead = false;
    this.list.push(b);
    return b;
  }

  private burst(b: Bullet, x: number, z: number) {
    const n = b.burstN;
    const off = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      this.spawn(x, b.y, z, off + (i / n) * Math.PI * 2, { speed: b.burstV, dmg: b.burstDmg, color: b.burstColor, r: b.burstR, life: 4, lane: b.lane });
    }
  }

  update(dt: number, w: BulletWorld) {
    const lv = w.level;
    const list = this.list;
    const count = list.length;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (b.dead) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.dead = true;
        continue;
      }
      if (b.lob > 0) {
        const s = Math.min(1, b.age / b.burstAt);
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.y = b.y0 * (1 - s) + 0.2 * s + 4 * b.lob * s * (1 - s);
        if (s >= 1) {
          b.x = b.tx;
          b.z = b.tz;
          b.y = b.lane;
          w.landed(b, b.x, b.z);
          this.burst(b, b.x, b.z);
          b.dead = true;
        }
        continue;
      }
      b.v = Math.min(b.maxV, Math.max(b.minV, b.v + b.accel * dt));
      if (b.home > 0 && b.age < b.homeFor) {
        const want = Math.atan2(w.pz - b.z, w.px - b.x);
        const d = wrapAngle(want - b.a);
        const m = b.home * dt;
        b.a += d > m ? m : d < -m ? -m : d;
      }
      b.a += b.turn * dt;
      const ca = Math.cos(b.a);
      const sa = Math.sin(b.a);
      let vx = ca * b.v;
      let vz = sa * b.v;
      if (b.waveA > 0) {
        const k = Math.PI * 2 * b.waveF;
        const lat = b.waveA * k * Math.cos(k * b.age + b.wavePh);
        vx -= sa * lat;
        vz += ca * lat;
      }
      b.vx = vx;
      b.vz = vz;
      b.y += (b.lane - b.y) * Math.min(1, dt * 5);
      const len = Math.hypot(vx, vz) * dt;
      const steps = Math.max(1, Math.ceil(len / 0.16));
      const sx = (vx * dt) / steps;
      const sz = (vz * dt) / steps;
      for (let s = 0; s < steps && !b.dead; s++) {
        const ox = b.x;
        const oz = b.z;
        const nx = ox + sx;
        const nz = oz + sz;
        if (lv.bulletBlocked(nx, b.y, nz)) {
          w.impact(b, ox, b.y, oz);
          if (b.burstN > 0) this.burst(b, ox - sx * 2, oz - sz * 2);
          b.dead = true;
          break;
        }
        if (w.hittable) {
          const ddx = nx - ox;
          const ddz = nz - oz;
          const l2 = ddx * ddx + ddz * ddz;
          let t = l2 > 1e-10 ? ((w.px - ox) * ddx + (w.pz - oz) * ddz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const cx = ox + ddx * t - w.px;
          const cz = oz + ddz * t - w.pz;
          const rr = HIT_R + b.r * 0.7;
          if (cx * cx + cz * cz < rr * rr) {
            w.hitPlayer(b);
            b.dead = true;
            break;
          }
        }
        b.x = nx;
        b.z = nz;
      }
      if (!b.dead && b.burstAt > 0 && b.age >= b.burstAt) {
        this.burst(b, b.x, b.z);
        b.dead = true;
      }
    }
    let n = 0;
    for (const b of list) {
      if (b.dead) this.pool.push(b);
      else list[n++] = b;
    }
    list.length = n;
  }
}
