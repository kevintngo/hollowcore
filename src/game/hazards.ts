import { clamp } from '../core/math';
import type { Renderer } from '../render/renderer';
import type { Track, Vent } from '../world/types';
import type { Foe } from './foes';
import type { Game } from './game';

// The parts of a floor that hurt whoever stands in the wrong place, the player and the machines alike: trains that
// still run the old line through Rivergate Station, and the floor vents of the core.

const TRAIN_LEN = 11;
const TRAIN_V = 34;
/** half the width of what a train hits */
const TRAIN_HALF = 1.15;
const TRAIN_WARN = 1.7;
const TRAIN_H = 2.7;
const VENT_CYCLE = 5.6;
const VENT_WARN = 1.2;

const Run = { Wait: 0, Warn: 1, Go: 2 } as const;
type Run = (typeof Run)[keyof typeof Run];

interface Train {
  tr: Track;
  state: Run;
  t: number;
  dir: 1 | -1;
  head: number;
  hitPlayer: boolean;
  hit: Set<Foe>;
  fxT: number;
}

interface VentState {
  v: Vent;
  t: number;
  armed: boolean;
}

export class Hazards {
  private trains: Train[];
  private vents: VentState[];

  constructor(private readonly g: Game) {
    this.trains = g.plan.tracks.map((tr, i) => ({ tr, state: Run.Wait, t: 2.4 + ((i * 0.618) % 1) * 3, dir: i % 2 ? -1 : 1, head: 0, hitPlayer: false, hit: new Set<Foe>(), fxT: 0 }));
    this.vents = g.plan.vents.map((v) => ({ v, t: v.phase * (VENT_CYCLE - VENT_WARN - 0.2), armed: false }));
  }

  /** a room's hazards only run while someone is there to be hurt by them */
  private live(room: number) {
    const g = this.g;
    return g.plan.rooms[room].state === 'locked' || g.level.regionAt(g.player.x, g.player.z) === room;
  }

  update(dt: number) {
    if (dt <= 0) return;
    const g = this.g;
    const p = g.player;
    for (const T of this.trains) {
      const tr = T.tr;
      const x = tr.axis === 'x';
      const mid = (tr.a0 + tr.a1) / 2;
      const mx = x ? mid : tr.fixed;
      const mz = x ? tr.fixed : mid;
      if (T.state === Run.Wait) {
        if (!this.live(tr.room)) continue;
        T.t -= dt;
        if (T.t > 0) continue;
        T.state = Run.Warn;
        T.t = 0;
        T.dir = Math.random() < 0.5 ? 1 : -1;
        g.sfx('quake_rise', mx, mz, 1);
        g.tip('tip_transit');
        continue;
      }
      if (T.state === Run.Warn) {
        T.t += dt;
        if (T.t < TRAIN_WARN) continue;
        T.state = Run.Go;
        T.head = T.dir > 0 ? tr.a0 : tr.a1;
        T.hitPlayer = false;
        T.hit.clear();
        g.sfx('ram_rev', mx, mz, 1);
        g.sfx('quake', mx, mz, 0.7);
        if (Math.hypot(p.x - mx, p.z - mz) < 22) g.fx.shake(0.008, 0.5);
        continue;
      }
      T.head += T.dir * TRAIN_V * dt;
      const tail = T.head - T.dir * TRAIN_LEN;
      const lo = Math.max(tr.a0, Math.min(T.head, tail));
      const hi = Math.min(tr.a1, Math.max(T.head, tail));
      if (lo >= hi) {
        if ((T.dir > 0 && tail >= tr.a1) || (T.dir < 0 && tail <= tr.a0)) {
          T.state = Run.Wait;
          T.t = 6.5 + Math.random() * 4.5;
        }
        continue;
      }
      const on = (ox: number, oz: number, rad: number) => {
        const along = x ? ox : oz;
        const across = x ? oz : ox;
        return Math.abs(across - tr.fixed) < TRAIN_HALF + rad && along > lo - rad && along < hi + rad;
      };
      const kx = x ? T.dir : 0;
      const kz = x ? 0 : T.dir;
      if (!T.hitPlayer && p.alive && !g.pGhost && on(p.x, p.z, 0.3)) {
        T.hitPlayer = true;
        g.hurtPlayer(24 + g.depth * 2, p.x - kx * 3, p.z - kz * 3);
        p.vx += kx * 9;
        p.vz += kz * 9;
        g.fx.shake(0.014, 0.4);
      }
      for (const f of g.foes) {
        if (!f.alive || f.hidden || f.def.fly || f.kind === 'matriarch' || T.hit.has(f) || !on(f.x, f.z, f.radius * 0.6)) continue;
        T.hit.add(f);
        g.fx.sparks(f.x, f.cy, f.z, kx, 0.6, kz, 14, 9);
        if (f.damage(g, 260, kx * 2.5, kz * 2.5)) g.felled(f);
        else f.stun(1.2);
      }
      const front = clamp(T.head, tr.a0, tr.a1);
      const fx = x ? front : tr.fixed;
      const fz = x ? tr.fixed : front;
      g.breakage.blast(fx, 0.8, fz, 1.3, 500, 9);
      T.fxT -= dt;
      if (T.fxT <= 0) {
        T.fxT = 0.035;
        for (const s of [-1, 1]) {
          const sx = x ? front : tr.fixed + s * 0.8;
          const sz = x ? tr.fixed + s * 0.8 : front;
          g.fx.sparks(sx, 0.08, sz, -kx, 0.5, -kz, 3, 7);
        }
        g.fx.flash(fx, 1.3, fz, 1.3, 1.1, 0.75, 7, 0.09);
        g.fx.dust(x ? (lo + hi) / 2 : tr.fixed, x ? tr.fixed : (lo + hi) / 2, 1, 0.4, 2.5, kx * 2, kz * 2);
      }
    }
    for (const S of this.vents) {
      const v = S.v;
      if (g.plan.rooms[v.room].state !== 'locked') {
        if (!S.armed) continue;
      }
      S.t += dt;
      if (!S.armed && S.t >= VENT_CYCLE - VENT_WARN) {
        S.armed = true;
        g.warn(v.x, v.z, 1.5, VENT_WARN, 'fire');
        g.tip('tip_core');
      }
      if (S.t >= VENT_CYCLE) {
        S.t = 0;
        S.armed = false;
        g.blast(v.x, 0.3, v.z, { r: 1.6, dmg: 46 + g.depth * 2, rin: 8 + g.depth, burn: 1.3, burnFoes: false, props: 45, shake: 0, sound: 'fire_burst', scar: false });
      }
    }
  }

  draw(r: Renderer, visible: (x: number, z: number, rad: number) => boolean) {
    const g = this.g;
    const cam = r.camera.position;
    const L = r.lines;
    for (const T of this.trains) {
      const tr = T.tr;
      const x = tr.axis === 'x';
      const mid = (tr.a0 + tr.a1) / 2;
      if (!visible(x ? mid : tr.fixed, x ? tr.fixed : mid, (tr.a1 - tr.a0) / 2 + 2)) continue;
      // a line from (a, across offset o, height y) to the same further along the lane
      const ln = (a0: number, o0: number, y0: number, a1: number, o1: number, y1: number, px: number, cr: number, cg: number, cb: number, al: number, soft = 0) => {
        if (x) L.add(cam, a0, y0, tr.fixed + o0, a1, y1, tr.fixed + o1, px, cr, cg, cb, al, al, px, soft);
        else L.add(cam, tr.fixed + o0, y0, a0, tr.fixed + o1, y1, a1, px, cr, cg, cb, al, al, px, soft);
      };
      const warn = T.state === Run.Warn ? clamp(T.t / TRAIN_WARN, 0, 1) : 0;
      const going = T.state === Run.Go;
      const edge = TRAIN_HALF + 0.1;
      const base = going ? 0.75 : warn > 0 ? 0.3 + 0.55 * warn * (0.6 + 0.4 * Math.sin(g.time * (10 + warn * 22))) : 0.3;
      for (const s of [-1, 1]) ln(tr.a0, s * edge, 0.04, tr.a1, s * edge, 0.04, warn > 0 || going ? 2.2 : 1.4, 1.7, 0.62, 0.14, base);
      // sleepers, so the lane reads as a track when nothing is on it
      if (!going && warn === 0) for (let a = tr.a0 + 0.75; a < tr.a1; a += 1.5) ln(a, -edge, 0.035, a, edge, 0.035, 1.1, 1.7, 0.62, 0.14, 0.13);
      if (warn > 0) {
        const step = 2.2;
        const off = ((g.time * 9 * T.dir) % step + step) % step;
        for (let a = tr.a0 + off; a < tr.a1 - 0.6; a += step) {
          const tip = a + T.dir * 0.55;
          const al = (0.25 + 0.6 * warn) * clamp(Math.min(a - tr.a0, tr.a1 - a) / 1.5, 0, 1);
          ln(a, -edge * 0.8, 0.04, tip, 0, 0.04, 1.8, 1.7, 0.62, 0.14, al);
          ln(a, edge * 0.8, 0.04, tip, 0, 0.04, 1.8, 1.7, 0.62, 0.14, al);
        }
      }
      if (!going) continue;
      const tail = T.head - T.dir * TRAIN_LEN;
      const lo = Math.max(tr.a0, Math.min(T.head, tail));
      const hi = Math.min(tr.a1, Math.max(T.head, tail));
      if (lo >= hi) continue;
      const w = 1.05;
      const y0 = 0.3;
      const y1 = TRAIN_H;
      const c: [number, number, number] = [0.55, 1.15, 1.5];
      // the body: hard light, so wide soft strips for its mass and bright edges for its shape
      ln(lo, 0, y0, hi, 0, y0, 150, c[0] * 0.7, c[1] * 0.7, c[2] * 0.7, 0.5, 1);
      ln(lo, 0, y1, hi, 0, y1, 150, c[0], c[1], c[2], 0.42, 0.7);
      for (const s of [-1, 1]) {
        for (const y of [y0, y1]) {
          ln(lo, s * w, y, hi, s * w, y, 14, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.3, 1);
          ln(lo, s * w, y, hi, s * w, y, 3.4, c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, 0.95, 0.35);
        }
        ln(lo, s * w, 1.45, hi, s * w, 1.45, 1.8, c[0], c[1], c[2], 0.7);
        ln(lo, s * w, 2.2, hi, s * w, 2.2, 1.8, c[0], c[1], c[2], 0.7);
      }
      // ribs ride with the train, so it reads as moving even when it fills the room end to end
      for (let d = 0; d <= TRAIN_LEN + 0.01; d += TRAIN_LEN / 10) {
        const a = T.head - T.dir * d;
        if (a < lo - 0.01 || a > hi + 0.01) continue;
        const end = d < 0.01 || d > TRAIN_LEN - 0.01;
        const al = end ? 0.95 : 0.6;
        const px = end ? 3.2 : 1.7;
        for (const s of [-1, 1]) ln(a, s * w, y0, a, s * w, y1, px, c[0], c[1], c[2], al);
        ln(a, -w, y1, a, w, y1, px, c[0], c[1], c[2], al);
        if (end) ln(a, -w, y0, a, w, y0, px, c[0], c[1], c[2], al);
      }
      if (T.head >= tr.a0 && T.head <= tr.a1) {
        for (const s of [-1, 1]) {
          ln(T.head, s * 0.62 - 0.2, 0.95, T.head, s * 0.62 + 0.2, 0.95, 9, 1.8, 1.5, 0.9, 0.5, 1);
          ln(T.head, s * 0.62 - 0.2, 0.95, T.head, s * 0.62 + 0.2, 0.95, 3.4, 2.0, 1.9, 1.5, 1);
        }
        ln(T.head, -0.7, 1.9, T.head, 0.7, 1.9, 2.2, 1.6, 1.5, 1.1, 0.8);
      }
    }
    for (const S of this.vents) {
      const v = S.v;
      if (!visible(v.x, v.z, 1.5)) continue;
      const hot = S.armed ? clamp((S.t - (VENT_CYCLE - VENT_WARN)) / VENT_WARN, 0, 1) : 0;
      const on = g.plan.rooms[v.room].state === 'locked';
      const al = S.armed ? 0.5 + 0.45 * hot : on ? 0.3 + 0.08 * Math.sin(g.time * 3 + v.phase * 9) : 0.16;
      const k = 0.62;
      const px = S.armed ? 2.8 : 1.3;
      if (S.armed) L.add(cam, v.x - k, 0.03, v.z, v.x + k, 0.03, v.z, 70, 1.7, 0.5, 0.14, 0.25 + 0.35 * hot, 0.25 + 0.35 * hot, 70, 1);
      for (let i = 0; i < 4; i++) {
        const a0 = (i * Math.PI) / 2 + Math.PI / 4;
        const a1 = a0 + Math.PI / 2;
        L.add(cam, v.x + Math.cos(a0) * k, 0.035, v.z + Math.sin(a0) * k, v.x + Math.cos(a1) * k, 0.035, v.z + Math.sin(a1) * k, px, 1.7, 0.5, 0.14, al);
      }
      for (const o of [-0.2, 0.2]) L.add(cam, v.x - 0.4, 0.035, v.z + o, v.x + 0.4, 0.035, v.z + o, 1.1, 1.7, 0.5, 0.14, al * 0.8);
      if (S.armed && Math.random() < 0.3) g.fx.sparks(v.x, 0.05, v.z, 0, 1, 0, 1, 3);
    }
  }
}
