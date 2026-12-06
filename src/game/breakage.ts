import type * as THREE from 'three';
import type { Level } from '../world/level';
import { propKit, propStuff, type PropStuff } from '../world/props';
import type { FloorPlan, PropSpot } from '../world/types';
import type { Fx } from './fx';

const HP: Record<PropStuff, number> = { wood: 55, soft: 20, glass: 70, metal: 150, heavy: 280 };
const SHOT: Record<PropStuff, number> = { wood: 1, soft: 1, glass: 0.85, metal: 0.35, heavy: 0.2 };
const PIECES: Record<PropStuff, number> = { wood: 10, soft: 5, glass: 13, metal: 6, heavy: 9 };
const GRAIN: Record<PropStuff, number> = { wood: 0.03, soft: 0.05, glass: 0.016, metal: 0.05, heavy: 0.06 };

const WOOD: [number, number, number][] = [
  [0.36, 0.22, 0.11],
  [0.24, 0.15, 0.08],
  [0.5, 0.36, 0.2],
];
const STEEL: [number, number, number][] = [
  [0.3, 0.31, 0.33],
  [0.18, 0.18, 0.2],
];
const GLASS: [number, number, number][] = [
  [0.55, 0.78, 0.82],
  [0.38, 0.6, 0.66],
  [0.8, 0.92, 0.95],
];
const WET = new Set(['tank', 'cryo', 'specimen', 'cooler', 'pump']);

export interface BreakWorld {
  fx: Fx;
  level: Level;
  plan: FloorPlan;
  propHost: { geo: THREE.BufferGeometry | null; hide: (i: number) => void } | null;
  sfx(name: string, x?: number, z?: number, vol?: number): void;
  opened(): void;
  boom(x: number, z: number): void;
  /** called once a prop has come apart, for the ones that do something when they go */
  broke?(p: PropSpot): void;
}

/** server racks are cover that does not last: a firefight chews through them */
const RACK_HP = 110;
const RACK_SHOT = 0.55;

export class Breakage {
  private hp: Float32Array;
  private broken: Uint8Array;
  private fuse: { i: number; t: number }[] = [];
  private loud = 0;

  constructor(private readonly w: BreakWorld) {
    const n = w.plan.props.length;
    this.hp = new Float32Array(n);
    this.broken = new Uint8Array(n);
    w.plan.props.forEach((p, i) => {
      this.hp[i] = (p.key === 'rack' ? RACK_HP : HP[propStuff(p.key)]) * (0.85 + 0.3 * ((i * 0.618) % 1));
      if (p.hang || p.fixed) this.broken[i] = 2;
    });
  }

  isBroken(i: number) {
    return this.broken[i] === 1;
  }

  explosive(i: number): boolean {
    const e = this.w.propHost?.geo?.userData.explosive as Uint8Array | undefined;
    return !!e?.[i] && !this.broken[i];
  }

  drumsNear(x: number, z: number, r: number): number[] {
    const out: number[] = [];
    this.w.plan.props.forEach((p, i) => {
      if (this.explosive(i) && Math.hypot(p.x - x, p.z - z) < r) out.push(i);
    });
    return out;
  }

  shot(i: number, dmg: number, x: number, y: number, z: number, dx: number, dz: number) {
    if (this.broken[i]) return;
    const key = this.w.plan.props[i].key;
    this.hp[i] -= dmg * (key === 'rack' ? RACK_SHOT : SHOT[propStuff(key)]);
    if (this.hp[i] <= 0) this.break(i, x - dx * 0.6, y, z - dz * 0.6, 4 + Math.min(4, dmg * 0.05));
  }

  blast(x: number, y: number, z: number, r: number, dmg: number, power: number, only?: string) {
    const props = this.w.plan.props;
    for (let i = 0; i < props.length; i++) {
      if (this.broken[i]) continue;
      const p = props[i];
      if (only && p.key !== only) continue;
      const ext = p.box ? Math.min(p.box[0], p.box[1]) : Math.max(p.solid, 0.25);
      const d = Math.max(0, Math.hypot(p.x - x, p.z - z) - ext);
      if (d > r) continue;
      const k = 1 - (d / r) * 0.5;
      this.hp[i] -= dmg * k;
      if (this.hp[i] <= 0) this.break(i, x, y, z, power * k);
    }
  }

  ring(x: number, z: number, r0: number, r1: number, dmg: number, power: number) {
    const props = this.w.plan.props;
    for (let i = 0; i < props.length; i++) {
      if (this.broken[i]) continue;
      const p = props[i];
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < r0 || d >= r1) continue;
      this.hp[i] -= dmg;
      if (this.hp[i] <= 0) this.break(i, x, 0.2, z, power);
    }
  }

  break(i: number, fx: number, fy: number, fz: number, power: number) {
    if (this.broken[i]) return;
    const w = this.w;
    const p = w.plan.props[i];
    const explosive = this.explosive(i);
    this.broken[i] = 1;
    const stuff = propStuff(p.key);
    const geo = w.propHost?.geo;
    if (geo && w.fx.shards) {
      const r = geo.userData.ranges as Int32Array;
      const start = r[i * 2];
      const count = r[i * 2 + 1];
      if (count > 0) {
        const kit = propKit(p.key);
        const o = { fromX: fx, fromY: fy, fromZ: fz, power, pieces: PIECES[stuff], grain: GRAIN[stuff] };
        if (kit?.clutter && count < 400 && stuff !== 'glass') w.fx.shards.fling(geo, start, count, o);
        else w.fx.shards.shatter(geo, start, count, o);
      }
    }
    w.propHost?.hide(i);
    w.level.removeProp(p);
    w.opened();
    const y = Math.min(1.2, p.h * 0.5);
    const big = p.h > 1.4 || (p.box ? p.box[0] * p.box[1] > 0.5 : p.solid > 0.6);
    const ax = p.x - fx;
    const az = p.z - fz;
    const al = Math.hypot(ax, az) || 1;
    const px = ax / al;
    const pz = az / al;
    const fx_ = w.fx;
    switch (stuff) {
      case 'wood':
        fx_.dust(p.x, p.z, big ? 7 : 4, big ? 0.4 : 0.28, 2.6, px * 1.2, pz * 1.2);
        fx_.debris(p.x, y, p.z, big ? 9 : 6, WOOD, 0.07, px, pz);
        break;
      case 'soft':
        fx_.dust(p.x, p.z, 4, 0.26, 2, px, pz);
        break;
      case 'glass':
        fx_.debris(p.x, y, p.z, big ? 12 : 7, GLASS, 0.06, px, pz);
        fx_.sparks(p.x, y, p.z, px, 0.6, pz, 12, 7);
        fx_.crawl(p.x, 0.1, p.z, 0.5, Math.min(1.6, p.h), 0.55);
        fx_.flash(p.x, y, p.z, 0.4, 0.9, 1.2, 3.5, 0.18);
        if (WET.has(p.key)) fx_.steam(p.x, y, p.z, 7, 0.32);
        break;
      case 'metal':
      case 'heavy':
        fx_.sparks(p.x, y, p.z, px, 0.7, pz, big ? 16 : 10, 7.5);
        fx_.dust(p.x, p.z, big ? 7 : 4, big ? 0.42 : 0.3, 2.4, px, pz);
        fx_.debris(p.x, y, p.z, big ? 6 : 4, STEEL, 0.08, px, pz);
        if (WET.has(p.key)) fx_.steam(p.x, y, p.z, 5, 0.3);
        if (stuff === 'heavy') fx_.shake(0.005, 0.25);
        break;
    }
    if (this.loud < 3) {
      this.loud++;
      w.sfx(stuff === 'heavy' ? 'break_metal' : 'break_' + stuff, p.x, p.z, big ? 1 : 0.8);
    }
    if (explosive) this.fuse.push({ i, t: 0.12 + Math.random() * 0.1 });
    w.broke?.(p);
  }

  update(dt: number) {
    this.loud = 0;
    let n = 0;
    for (const f of this.fuse) {
      f.t -= dt;
      if (f.t > 0) {
        this.fuse[n++] = f;
        continue;
      }
      const p = this.w.plan.props[f.i];
      this.w.boom(p.x, p.z);
    }
    this.fuse.length = n;
  }
}
