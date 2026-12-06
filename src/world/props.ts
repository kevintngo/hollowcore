import * as THREE from 'three';
import { Rng, hashSeed } from '../core/rng';
import { CELL, type FloorPlan } from './types';

export const PROP_TEX = ['crate', 'box', 'drum', 'drumTop', 'vending', 'console', 'rack', 'locker', 'ticket', 'barrier', 'plants', 'cabinet', 'electric', 'metal', 'pipe', 'seat'] as const;
type TexName = (typeof PROP_TEX)[number];
const T = {} as Record<TexName, number>;
PROP_TEX.forEach((k, i) => (T[k] = i));

type V3 = [number, number, number];
export type RGB = [number, number, number];

interface Mat {
  l: number;
  r?: [number, number, number, number];
  rep?: [number, number];
  t?: RGB;
  p?: number;
  g?: number;
  ink?: boolean;
}

const WHITE: RGB = [1, 1, 1];
const FULL: [number, number, number, number] = [0, 0, 1, 1];
const metal = (t: RGB, p = 0.75, rep = 0.9): Mat => ({ l: T.metal, rep: [rep, rep], t, p });
const flat = (t: RGB, g = 0): Mat => ({ l: T.metal, t, p: 2, g, ink: false });
const pipeMat: Mat = { l: T.pipe, rep: [1, 1] };

interface Faces {
  f?: Mat;
  b?: Mat;
  l?: Mat;
  r?: Mat;
  t?: Mat;
  u?: Mat;
}
const sides = (m: Mat, top: Mat = m): Faces => ({ f: m, b: m, l: m, r: m, t: top });

class PropBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  lay: number[] = [];
  tint: number[] = [];
  edge: number[] = [];
  glow: number[] = [];
  idx: number[] = [];
  private tx = 0;
  private tz = 0;
  private c = 1;
  private s = 0;
  private stack: [number, number, number, number][] = [];
  uo = 0;
  vo = 0;
  shade = 1;
  explosive = false;

  at(x: number, z: number, rot: number) {
    this.tx = x;
    this.tz = z;
    this.c = Math.cos(rot);
    this.s = Math.sin(rot);
    this.stack.length = 0;
  }

  push(x: number, z: number, yaw: number) {
    this.stack.push([this.tx, this.tz, this.c, this.s]);
    const c2 = Math.cos(yaw);
    const s2 = Math.sin(yaw);
    const { tx, tz, c, s } = this;
    this.tx = tx + x * c - z * s;
    this.tz = tz + x * s + z * c;
    this.c = c * c2 - s * s2;
    this.s = s * c2 + c * s2;
  }

  pop() {
    const f = this.stack.pop()!;
    [this.tx, this.tz, this.c, this.s] = f;
  }

  private vert(p: V3, n: V3, u: number, v: number, m: Mat, e0: number, e1: number, e2: number, e3: number): number {
    const { tx, tz, c, s } = this;
    this.pos.push(tx + p[0] * c - p[2] * s, p[1], tz + p[0] * s + p[2] * c);
    this.nor.push(n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c);
    this.uv.push(u, v);
    this.lay.push(m.l);
    const t = m.t ?? WHITE;
    const k = (m.p ?? 0) > 1.5 ? 1 : this.shade;
    this.tint.push(t[0] * k, t[1] * k, t[2] * k, m.p ?? 0);
    if (m.ink === false) this.edge.push(0.5, 0.5, 1e3, 1e3);
    else this.edge.push(e0, e1, e2, e3);
    this.glow.push(m.g ?? 0);
    return this.pos.length / 3 - 1;
  }

  private rect(m: Mat, fw: number, fh: number): [number, number, number, number] {
    if (m.rep) return [this.uo, this.vo, this.uo + fw * m.rep[0], this.vo + fh * m.rep[1]];
    return m.r ?? FULL;
  }

  quad(a: V3, b: V3, c: V3, d: V3, n: V3 | null, m: Mat, fw: number, fh: number, flip = false) {
    const nn = n ?? normal(a, b, c);
    let [u0, v0, u1, v1] = this.rect(m, fw, fh);
    if (flip) [u0, v0, u1, v1] = [u1, v1, u0, v0];
    const i0 = this.vert(a, nn, u0, v0, m, 0, 0, fw, fh);
    const i1 = this.vert(b, nn, u1, v0, m, 1, 0, fw, fh);
    const i2 = this.vert(c, nn, u1, v1, m, 1, 1, fw, fh);
    const i3 = this.vert(d, nn, u0, v1, m, 0, 1, fw, fh);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, m: Faces, yaw = 0) {
    const hw = w / 2;
    const hd = d / 2;
    const y1 = y0 + h;
    this.push(cx, cz, yaw);
    if (m.f) this.quad([-hw, y0, hd], [hw, y0, hd], [hw, y1, hd], [-hw, y1, hd], [0, 0, 1], m.f, w, h);
    if (m.b) this.quad([hw, y0, -hd], [-hw, y0, -hd], [-hw, y1, -hd], [hw, y1, -hd], [0, 0, -1], m.b, w, h);
    if (m.r) this.quad([hw, y0, hd], [hw, y0, -hd], [hw, y1, -hd], [hw, y1, hd], [1, 0, 0], m.r, d, h);
    if (m.l) this.quad([-hw, y0, -hd], [-hw, y0, hd], [-hw, y1, hd], [-hw, y1, -hd], [-1, 0, 0], m.l, d, h);
    if (m.t) this.quad([-hw, y1, hd], [hw, y1, hd], [hw, y1, -hd], [-hw, y1, -hd], [0, 1, 0], m.t, w, d);
    if (m.u) this.quad([-hw, y0, -hd], [hw, y0, -hd], [hw, y0, hd], [-hw, y0, hd], [0, -1, 0], m.u, w, d);
    this.pop();
  }

  prism(P: [number, number][], x0: number, x1: number, edge: (Mat | null)[], ends: Mat | null, flip: boolean[] = []) {
    const n = P.length;
    for (let i = 0; i < n; i++) {
      const m = edge[i];
      if (!m) continue;
      const [za, ya] = P[i];
      const [zb, yb] = P[(i + 1) % n];
      const len = Math.hypot(zb - za, yb - ya);
      const nrm: V3 = [0, -(zb - za) / len, (yb - ya) / len];
      this.quad([x0, ya, za], [x1, ya, za], [x1, yb, zb], [x0, yb, zb], nrm, m, x1 - x0, len, flip[i]);
    }
    if (ends) {
      let zmin = Infinity;
      let zmax = -Infinity;
      let ymin = Infinity;
      let ymax = -Infinity;
      for (const [z, y] of P) {
        zmin = Math.min(zmin, z);
        zmax = Math.max(zmax, z);
        ymin = Math.min(ymin, y);
        ymax = Math.max(ymax, y);
      }
      this.fan(
        P.map(([z, y]) => [x0, y, z] as V3),
        [-1, 0, 0],
        ends,
        P.map(([z, y]) => [(z - zmin) / (zmax - zmin), (y - ymin) / (ymax - ymin)] as [number, number]),
      );
      const rev = P.slice().reverse();
      this.fan(
        rev.map(([z, y]) => [x1, y, z] as V3),
        [1, 0, 0],
        ends,
        rev.map(([z, y]) => [(zmax - z) / (zmax - zmin), (y - ymin) / (ymax - ymin)] as [number, number]),
      );
    }
  }

  fan(pts: V3[], n: V3, m: Mat, uvs: [number, number][]) {
    const [u0, v0, u1, v1] = m.rep ? [0, 0, 1, 1] : (m.r ?? FULL);
    const k = pts.length;
    const c: V3 = [0, 0, 0];
    let cu = 0;
    let cv = 0;
    for (let i = 0; i < k; i++) {
      c[0] += pts[i][0] / k;
      c[1] += pts[i][1] / k;
      c[2] += pts[i][2] / k;
      cu += uvs[i][0] / k;
      cv += uvs[i][1] / k;
    }
    const U = (u: number) => u0 + (u1 - u0) * u;
    const V = (v: number) => v0 + (v1 - v0) * v;
    for (let i = 0; i < k; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % k];
      const ap = distToLine(c, a, b) * 2;
      const i0 = this.vert(c, n, U(cu), V(cv), m, 0.5, 0.5, ap, ap);
      const i1 = this.vert(a, n, U(uvs[i][0]), V(uvs[i][1]), m, 0.5, 0, ap, ap);
      const i2 = this.vert(b, n, U(uvs[(i + 1) % k][0]), V(uvs[(i + 1) % k][1]), m, 0.5, 0, ap, ap);
      this.idx.push(i0, i1, i2);
    }
  }

  cyl(a: V3, b: V3, r0: number, r1: number, segs: number, side: Mat | null, capA: Mat | null, capB: Mat | null, turns = 1, rot0 = 0) {
    const k = sub(b, a);
    const L = len(k);
    k[0] /= L;
    k[1] /= L;
    k[2] /= L;
    const e1: V3 = Math.abs(k[1]) > 0.9 ? [1, 0, 0] : norm(cross([0, 1, 0], k));
    const e2 = cross(k, e1);
    const ring = (th: number, r: number, base: V3): V3 => [base[0] + (e1[0] * Math.cos(th) + e2[0] * Math.sin(th)) * r, base[1] + (e1[1] * Math.cos(th) + e2[1] * Math.sin(th)) * r, base[2] + (e1[2] * Math.cos(th) + e2[2] * Math.sin(th)) * r];
    if (side) {
      const [u0, v0, u1, v1] = side.rep ? [this.uo, this.vo, this.uo + Math.PI * (r0 + r1) * side.rep[0], this.vo + L * side.rep[1]] : (side.r ?? FULL);
      const base = this.pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        const f = i / segs;
        const th = rot0 + f * Math.PI * 2;
        const rad: V3 = [e1[0] * Math.cos(th) + e2[0] * Math.sin(th), e1[1] * Math.cos(th) + e2[1] * Math.sin(th), e1[2] * Math.cos(th) + e2[2] * Math.sin(th)];
        const nn = norm([rad[0] * L + k[0] * (r0 - r1), rad[1] * L + k[1] * (r0 - r1), rad[2] * L + k[2] * (r0 - r1)]);
        const u = side.rep ? u0 + (u1 - u0) * f : u0 + (u1 - u0) * f * turns;
        this.vert(ring(th, r0, a), nn, u, v0, side, 0.5, 0, 1e3, L);
        this.vert(ring(th, r1, b), nn, u, v1, side, 0.5, 1, 1e3, L);
      }
      for (let i = 0; i < segs; i++) {
        const p = base + i * 2;
        this.idx.push(p, p + 2, p + 3, p, p + 3, p + 1);
      }
    }
    for (const [m, at, r, out] of [
      [capB, b, r1, 1],
      [capA, a, r0, -1],
    ] as const) {
      if (!m || r < 1e-3) continue;
      const [u0, v0, u1, v1] = m.rep ? [0, 0, 1, 1] : (m.r ?? FULL);
      const nn: V3 = [k[0] * out, k[1] * out, k[2] * out];
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      const c0 = this.vert(at, nn, cu, cv, m, 0.5, 0.5, r * 2, r * 2);
      const first = this.pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        const th = rot0 + (i / segs) * Math.PI * 2;
        this.vert(ring(th, r, at), nn, cu + ((u1 - u0) / 2) * Math.cos(th), cv + ((v1 - v0) / 2) * Math.sin(th) * out, m, 0.5, 0, r * 2, r * 2);
      }
      for (let i = 0; i < segs; i++) {
        if (out > 0) this.idx.push(c0, first + i, first + i + 1);
        else this.idx.push(c0, first + i + 1, first + i);
      }
    }
  }

  ball(c: V3, rx: number, ry: number, rz: number, m: Mat, segs = 10, rings = 7) {
    const base = this.pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const ph = (i / rings) * Math.PI;
      for (let j = 0; j <= segs; j++) {
        const th = (j / segs) * Math.PI * 2;
        const x = Math.sin(ph) * Math.cos(th);
        const y = -Math.cos(ph);
        const z = Math.sin(ph) * Math.sin(th);
        const n = norm([x / rx, y / ry, z / rz]);
        this.vert([c[0] + x * rx, c[1] + y * ry, c[2] + z * rz], n, this.uo + j / segs, this.vo + i / rings, { ...m, ink: false }, 0, 0, 0, 0);
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const p = base + i * (segs + 1) + j;
        const q = p + segs + 1;
        this.idx.push(p, q + 1, q, p, p + 1, q + 1);
      }
    }
  }

  tube(path: V3[], r: number, m: Mat, sides = 6) {
    const base = this.pos.length / 3;
    let along = 0;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const q = path[Math.min(path.length - 1, i + 1)];
      const o = path[Math.max(0, i - 1)];
      const k = norm(sub(q, o));
      const e1 = Math.abs(k[1]) > 0.9 ? ([1, 0, 0] as V3) : norm(cross([0, 1, 0], k));
      const e2 = cross(k, e1);
      if (i > 0) along += len(sub(p, path[i - 1]));
      for (let j = 0; j <= sides; j++) {
        const th = (j / sides) * Math.PI * 2;
        const n: V3 = [e1[0] * Math.cos(th) + e2[0] * Math.sin(th), e1[1] * Math.cos(th) + e2[1] * Math.sin(th), e1[2] * Math.cos(th) + e2[2] * Math.sin(th)];
        this.vert([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, this.uo + j / sides, this.vo + along * 2, { ...m, ink: false }, 0, 0, 0, 0);
      }
    }
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = 0; j < sides; j++) {
        const p = base + i * (sides + 1) + j;
        const q = p + sides + 1;
        this.idx.push(p, p + 1, q + 1, p, q + 1, q);
      }
    }
  }

  torus(c: V3, axis: 'x' | 'z', R: number, r: number, m: Mat, segs = 18, sides = 6) {
    const base = this.pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const ring: V3 = axis === 'z' ? [Math.cos(th), Math.sin(th), 0] : [0, Math.sin(th), Math.cos(th)];
      const ax: V3 = axis === 'z' ? [0, 0, 1] : [1, 0, 0];
      for (let j = 0; j <= sides; j++) {
        const ph = (j / sides) * Math.PI * 2;
        const n: V3 = [ring[0] * Math.cos(ph) + ax[0] * Math.sin(ph), ring[1] * Math.cos(ph) + ax[1] * Math.sin(ph), ring[2] * Math.cos(ph) + ax[2] * Math.sin(ph)];
        this.vert([c[0] + ring[0] * R + n[0] * r, c[1] + ring[1] * R + n[1] * r, c[2] + ring[2] * R + n[2] * r], n, this.uo + i / segs, j / sides, { ...m, ink: false }, 0, 0, 0, 0);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < sides; j++) {
        const p = base + i * (sides + 1) + j;
        const q = p + sides + 1;
        if (axis === 'z') this.idx.push(p, q, q + 1, p, q + 1, p + 1);
        else this.idx.push(p, q + 1, q, p, p + 1, q + 1);
      }
    }
  }

  gem(c: V3, r: number, h: number, m: Mat) {
    const top: V3 = [c[0], c[1] + h, c[2]];
    const bot: V3 = [c[0], c[1] - h * 0.5, c[2]];
    const ring: V3[] = [0, 1, 2, 3].map((i) => [c[0] + Math.cos((i * Math.PI) / 2) * r, c[1], c[2] + Math.sin((i * Math.PI) / 2) * r]);
    for (let i = 0; i < 4; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % 4];
      this.tri(top, b, a, m);
      this.tri(bot, a, b, m);
    }
  }

  tri(a: V3, b: V3, c: V3, m: Mat) {
    const n = normal(a, b, c);
    const i0 = this.vert(a, n, 0.5, 1, { ...m, ink: false }, 0, 0, 0, 0);
    const i1 = this.vert(b, n, 0, 0, { ...m, ink: false }, 0, 0, 0, 0);
    const i2 = this.vert(c, n, 1, 0, { ...m, ink: false }, 0, 0, 0, 0);
    this.idx.push(i0, i1, i2);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('layer', new THREE.Float32BufferAttribute(this.lay, 1));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 4));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(this.edge, 4));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const normal = (a: V3, b: V3, c: V3) => norm(cross(sub(b, a), sub(c, a)));
function distToLine(p: V3, a: V3, b: V3) {
  const ab = sub(b, a);
  const l = len(ab) || 1;
  return len(cross(sub(p, a), ab)) / l;
}

export interface Foot {
  hw: number;
  hd: number;
  h: number;
  round?: number;
}

export interface PropLight {
  c: RGB;
  r: number;
  y: number;
  fwd: number;
}

interface Kit {
  n: number;
  wall?: boolean;
  clutter?: boolean;
  foot(v: number): Foot;
  light?(v: number): PropLight | null;
  build(b: PropBuilder, v: number, R: Rng, ceil: number): void;
}

const CRATE_TINTS: RGB[] = [
  [1, 1, 1],
  [0.86, 0.9, 0.94],
  [1.06, 1.03, 0.96],
  [0.78, 0.82, 0.8],
];
const BOX_TINTS: RGB[] = [
  [1, 1, 1],
  [0.9, 0.88, 0.86],
  [1.05, 1.02, 0.98],
];

const RED_DRUM: RGB = [0.66, 0.17, 0.11];

function drumPaint(R: Rng): { t: RGB; p: number } {
  const x = R.next();
  if (x < 0.4) return { t: WHITE, p: 0 };
  if (x < 0.6) return { t: RED_DRUM, p: 0.85 };
  if (x < 0.8) return { t: [0.82, 0.58, 0.13], p: 0.85 };
  return { t: [0.34, 0.42, 0.34], p: 0.75 };
}

function drum(b: PropBuilder, R: Rng, x: number, z: number, lying = false) {
  const paint = drumPaint(R);
  if (paint.t === RED_DRUM) b.explosive = true;
  const side: Mat = { l: T.drum, ...paint };
  const top: Mat = { l: T.drumTop, ...paint };
  const hoop: Mat = { l: T.drum, r: [0, 0.45, 1, 0.55], ...paint };
  const rot0 = R.range(0, Math.PI * 2);
  if (lying) {
    b.cyl([x - 0.45, 0.3, z], [x + 0.45, 0.3, z], 0.3, 0.3, 18, side, top, top, 1, rot0);
    for (const o of [-0.15, 0.15]) b.cyl([x + o - 0.012, 0.3, z], [x + o + 0.012, 0.3, z], 0.307, 0.307, 18, hoop, null, null, 1, rot0);
    return;
  }
  b.cyl([x, 0, z], [x, 0.9, z], 0.3, 0.3, 18, side, null, top, 1, rot0);
  for (const y of [0.3, 0.6]) b.cyl([x, y - 0.012, z], [x, y + 0.012, z], 0.307, 0.307, 18, hoop, null, null, 1, rot0);
}

const KITS: Record<string, Kit> = {
  crate: {
    n: 3,
    foot: (v) => (v === 2 ? { hw: 1.3, hd: 0.58, h: 1.3 } : { hw: 0.72, hd: 0.58, h: v === 1 ? 1.95 : 1.3 }),
    build(b, v, R) {
      const one = (x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) => {
        const m: Mat = { l: T.crate, t: R.pick(CRATE_TINTS) };
        b.box(x, y, z, w, h, d, sides(m), yaw);
      };
      if (v === 0) one(0, 0, 0, 1.4, 1.3, 1.1, 0);
      else if (v === 1) {
        one(0, 0, 0, 1.4, 1.1, 1.1, 0);
        one(R.range(-0.12, 0.12), 1.1, R.range(-0.06, 0.06), 1.05, 0.85, 0.9, R.range(-0.4, 0.4));
      } else {
        one(-0.55, 0, 0, 1.3, 1.3, 1.1, R.range(-0.05, 0.05));
        one(0.75, 0, R.range(-0.05, 0.05), 0.95, 0.9, 0.95, R.range(-0.25, 0.25));
      }
    },
  },

  boxes: {
    n: 2,
    foot: (v) => (v === 0 ? { hw: 0.78, hd: 0.45, h: 1.25 } : { hw: 0.62, hd: 0.52, h: 1.4 }),
    build(b, v, R) {
      const one = (x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) => {
        const m: Mat = { l: T.box, t: R.pick(BOX_TINTS) };
        b.box(x, y, z, w, h, d, sides(m), yaw);
      };
      if (v === 0) {
        one(-0.3, 0, 0, 0.75, 0.7, 0.65, R.range(-0.08, 0.08));
        one(0.42, 0, 0.05, 0.6, 0.5, 0.55, R.range(-0.3, 0.3));
        one(-0.28, 0.7, 0, 0.6, 0.55, 0.55, R.range(-0.35, 0.35));
      } else {
        const wood: Mat = { l: T.crate, r: [0.1, 0.12, 0.9, 0.3], t: [0.5, 0.38, 0.26], p: 1 };
        b.box(0, 0, 0, 1.2, 0.14, 1.0, sides(wood));
        for (let i = 0; i < 4; i++) one(i % 2 ? 0.29 : -0.29, 0.14, i < 2 ? -0.24 : 0.24, 0.56, 0.52, 0.46, R.range(-0.05, 0.05));
        for (let i = 0; i < 2; i++) if (R.chance(0.8)) one(i ? 0.28 : -0.26, 0.66, R.range(-0.2, 0.2), 0.55, 0.5, 0.45, R.range(-0.25, 0.25));
      }
    },
  },

  drum: {
    n: 3,
    foot: (v) => (v === 0 ? { hw: 0.3, hd: 0.3, h: 0.9, round: 0.31 } : v === 1 ? { hw: 0.66, hd: 0.34, h: 0.9 } : { hw: 0.68, hd: 0.68, h: 0.9 }),
    build(b, v, R) {
      if (v === 0) drum(b, R, 0, 0);
      else if (v === 1) {
        drum(b, R, -0.33, 0);
        drum(b, R, 0.33, R.range(-0.04, 0.04));
      } else {
        drum(b, R, -0.33, -0.35);
        drum(b, R, 0.33, -0.33);
        drum(b, R, R.range(-0.1, 0.1), 0.36, true);
      }
    },
  },

  vending: {
    n: 2,
    wall: true,
    foot: (v) => ({ hw: v ? 1.02 : 0.5, hd: 0.4, h: 1.95 }),
    light: () => ({ c: [0.42, 0.56, 0.8], r: 3.6, y: 1.3, fwd: 0.7 }),
    build(b, v, R) {
      const one = (x: number) => {
        const side = metal(R.pick<RGB>([[0.3, 0.37, 0.45], [0.42, 0.18, 0.16], [0.38, 0.4, 0.42]]), 0.7);
        b.box(x, 0, 0, 1.0, 1.95, 0.8, { f: { l: T.vending, g: 0.16 }, b: side, l: side, r: side, t: side });
      };
      if (v) {
        one(-0.51);
        one(0.51);
      } else one(0);
    },
  },

  ticket: {
    n: 2,
    wall: true,
    foot: (v) => ({ hw: v ? 0.85 : 0.4, hd: 0.28, h: 1.8 }),
    build(b, v) {
      const side = metal([0.2, 0.36, 0.38], 0.7);
      const one = (x: number) => b.box(x, 0, 0, 0.8, 1.8, 0.55, { f: { l: T.ticket, g: 0.08 }, b: side, l: side, r: side, t: side });
      if (v) {
        one(-0.43);
        one(0.43);
      } else one(0);
    },
  },

  locker: {
    n: 3,
    wall: true,
    foot: (v) => ({ hw: (2 + v) * 0.25 + 0.03, hd: 0.26, h: 1.92 }),
    build(b, v, R) {
      const n = 2 + v;
      const W = n * 0.5 + 0.04;
      const body = metal(R.pick<RGB>([[0.42, 0.46, 0.5], [0.3, 0.38, 0.44], [0.5, 0.48, 0.42]]), 0.6);
      const dark = metal([0.12, 0.13, 0.14], 0.8);
      b.box(0, 0, -0.02, W, 1.92, 0.48, { f: dark, b: body, l: body, r: body, t: body });
      for (let i = 0; i < n; i++) {
        const k = R.range(0.88, 1.08);
        b.box(-W / 2 + 0.02 + 0.5 * (i + 0.5), 0.04, 0.23, 0.48, 1.84, 0.02, { f: { l: T.locker, t: [k, k, k] } });
      }
    },
  },

  cabinet: {
    n: 2,
    wall: true,
    foot: (v) => ({ hw: v ? 1.22 : 0.6, hd: 0.26, h: 2.0 }),
    build(b, v) {
      const side = metal([0.74, 0.76, 0.78], 0.85);
      const one = (x: number) => b.box(x, 0, 0, 1.2, 2.0, 0.5, { f: { l: T.cabinet }, b: side, l: side, r: side, t: side });
      if (v) {
        one(-0.61);
        one(0.61);
      } else one(0);
    },
  },

  electric: {
    n: 1,
    wall: true,
    foot: () => ({ hw: 0.52, hd: 0.23, h: 1.8 }),
    build(b, _v, _R, ceil) {
      const side = metal([0.34, 0.42, 0.48], 0.7);
      const plinth = metal([0.12, 0.13, 0.14], 0.8);
      b.box(0, 0, 0, 1.04, 0.08, 0.44, { f: plinth, l: plinth, r: plinth });
      b.box(0, 0.08, 0, 1.0, 1.7, 0.4, { f: { l: T.electric }, b: side, l: side, r: side, t: side });
      b.cyl([0.3, 1.78, -0.08], [0.3, ceil, -0.08], 0.045, 0.045, 8, metal([0.2, 0.21, 0.22], 0.8), null, null);
      b.cyl([-0.25, 1.78, -0.08], [-0.25, ceil, -0.08], 0.03, 0.03, 8, metal([0.2, 0.21, 0.22], 0.8), null, null);
    },
  },

  rack: {
    n: 3,
    wall: true,
    foot: (v) => ({ hw: (v + 1) * 0.36, hd: 0.48, h: 2.1 }),
    build(b, v, _R, ceil) {
      const n = v + 1;
      const side = metal([0.14, 0.16, 0.18], 0.85);
      const lid = metal([0.34, 0.37, 0.4], 0.75);
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.72;
        b.box(x, 0, 0, 0.7, 2.1, 0.95, { f: { l: T.rack, g: 0.28 }, b: { l: T.rack, g: 0.28 }, l: side, r: side, t: lid });
      }
      if (n > 1) b.box(0, 2.1, -0.3, 0.3, ceil - 2.1, 0.12, sides(metal([0.1, 0.11, 0.12], 0.85)));
    },
  },

  console: {
    n: 2,
    foot: (v) => ({ hw: 0.82, hd: v ? 0.84 : 0.42, h: 1.3 }),
    build(b, v, R) {
      const body = metal(R.pick<RGB>([[0.52, 0.52, 0.46], [0.4, 0.44, 0.46]]), 0.75);
      const panel: Mat = { l: T.console, g: 0.1 };
      const P: [number, number][] = [
        [-0.4, 0],
        [0.4, 0],
        [0.4, 0.82],
        [-0.12, 1.3],
        [-0.4, 1.3],
      ];
      const one = (z: number, yaw: number) => {
        b.push(0, z, yaw);
        b.prism(P, -0.8, 0.8, [null, body, panel, body, body], body, [false, false, false, false, true]);
        b.pop();
      };
      if (v) {
        one(0.42, 0);
        one(-0.42, Math.PI);
      } else one(0, 0);
    },
  },

  barrier: {
    n: 2,
    foot: (v) => ({ hw: v ? 0.7 : 1.0, hd: 0.33, h: 1.3 }),
    build(b, v) {
      const w = v ? 1.4 : 2.0;
      const P: [number, number][] = [
        [-0.32, 0],
        [0.32, 0],
        [0.32, 0.28],
        [0.14, 1.3],
        [-0.14, 1.3],
        [-0.32, 0.28],
      ];
      const u1 = w / 2;
      const lo: Mat = { l: T.barrier, r: [0, 0, u1, 0.2] };
      const slope: Mat = { l: T.barrier, r: [0, 0.2, u1, 1] };
      const top: Mat = { l: T.barrier, r: [0, 0.02, u1, 0.1] };
      const end: Mat = { l: T.barrier, r: [0, 0, 0.3, 0.55] };
      b.prism(P, -w / 2, w / 2, [null, lo, slope, top, slope, lo], end, [false, false, false, false, true, true]);
    },
  },

  valve: {
    n: 2,
    wall: true,
    foot: (v) => ({ hw: v ? 0.55 : 0.28, hd: 0.3, h: 2.2 }),
    build(b, v, R, ceil) {
      const flange = metal([0.3, 0.32, 0.33], 0.8);
      const red = metal([0.62, 0.1, 0.08], 0.9, 3);
      const xs = v ? [-0.3, 0.3] : [0];
      for (const x of xs) {
        b.cyl([x, 0, -0.08], [x, ceil, -0.08], 0.16, 0.16, 14, pipeMat, null, null);
        b.cyl([x, 0, -0.08], [x, 0.08, -0.08], 0.22, 0.22, 14, flange, null, flange);
        const fy = R.range(1.9, 2.3);
        b.cyl([x, fy, -0.08], [x, fy + 0.07, -0.08], 0.21, 0.21, 14, flange, flange, flange);
      }
      const vx = xs[0];
      b.cyl([vx, 1.15, -0.08], [vx, 1.15, 0.24], 0.09, 0.09, 10, pipeMat, null, null);
      b.cyl([vx, 1.15, 0.18], [vx, 1.15, 0.28], 0.13, 0.13, 12, flange, null, flange);
      b.torus([vx, 1.15, 0.32], 'z', 0.22, 0.024, red, 20, 6);
      b.box(vx, 1.15 - 0.012, 0.32, 0.44, 0.024, 0.024, sides(red));
      b.box(vx, 1.15 - 0.22, 0.32, 0.024, 0.44, 0.024, sides(red));
    },
  },

  cart: {
    n: 1,
    foot: () => ({ hw: 0.58, hd: 0.33, h: 1.2 }),
    build(b, _v, R) {
      const fr = metal([0.45, 0.47, 0.5], 0.8);
      const tyre = metal([0.06, 0.06, 0.07], 0.9, 3);
      for (const [x, z] of [
        [-0.52, -0.27],
        [0.52, -0.27],
        [-0.52, 0.27],
        [0.52, 0.27],
      ]) {
        b.box(x, 0.1, z, 0.04, x > 0 ? 0.95 : 0.85, 0.04, sides(fr));
        b.cyl([x - 0.025, 0.06, z], [x + 0.025, 0.06, z], 0.06, 0.06, 10, tyre, tyre, tyre);
      }
      for (const y of [0.28, 0.9]) b.box(0, y, 0, 1.1, 0.04, 0.6, { ...sides(fr), u: fr });
      b.box(0.52, 1.03, 0, 0.04, 0.04, 0.58, sides(fr));
      const card = (x: number, y: number, z: number, w: number, h: number, d: number) => b.box(x, y, z, w, h, d, sides({ l: T.box, t: R.pick(BOX_TINTS) }), R.range(-0.2, 0.2));
      card(-0.22, 0.94, 0, 0.5, 0.3, 0.4);
      if (R.chance(0.6)) card(0.25, 0.94, 0.02, 0.36, 0.24, 0.32);
      card(0.1, 0.32, 0, 0.55, 0.36, 0.45);
    },
  },

  seat: {
    n: 2,
    wall: true,
    foot: (v) => ({ hw: (3 + v) * 0.25 + 0.05, hd: 0.27, h: 0.95 }),
    build(b, v) {
      const n = 3 + v;
      const W = n * 0.5;
      const frame = metal([0.55, 0.57, 0.6], 0.8);
      const shell: Mat = { l: T.seat, r: [0.08, 0.55, 0.26, 0.8] };
      b.box(0, 0.36, -0.04, W, 0.06, 0.08, sides(frame));
      for (const x of [-W / 2 + 0.14, W / 2 - 0.14]) {
        b.box(x, 0, -0.04, 0.06, 0.36, 0.06, sides(frame));
        b.box(x, 0, -0.04, 0.08, 0.02, 0.42, sides(frame));
      }
      for (let i = 0; i < n; i++) {
        const x = -W / 2 + 0.25 + i * 0.5;
        b.box(x, 0.42, 0.02, 0.46, 0.05, 0.42, { ...sides(shell), u: shell });
        b.box(x, 0.47, -0.2, 0.46, 0.46, 0.05, sides(shell));
      }
    },
  },

  plants: {
    n: 1,
    foot: () => ({ hw: 1.22, hd: 0.52, h: 1.4 }),
    light: () => ({ c: [0.85, 0.3, 0.78], r: 4.6, y: 1.5, fwd: 0 }),
    build(b, _v, R) {
      const frame = metal([0.78, 0.8, 0.8], 0.85);
      const leaves: Mat = { l: T.plants, r: [0, 0.4, 1, 0.6] };
      const lamp = flat([1.0, 0.42, 0.9], 1);
      for (const [x, z] of [
        [-1.17, -0.47],
        [1.17, -0.47],
        [-1.17, 0.47],
        [1.17, 0.47],
      ]) {
        b.box(x, 0, z, 0.05, 2.0, 0.05, sides(frame));
      }
      for (const y of [0.5, 1.2]) {
        b.box(0, y, 0, 2.4, 0.07, 1.0, { ...sides(frame), u: frame });
        b.box(0, y + 0.07, 0, 2.3, 0.13, 0.9, { f: leaves, b: leaves, l: leaves, r: leaves, t: { l: T.plants } });
        for (let i = 0; i < 8; i++) {
          for (const z of [-0.22, 0.22]) {
            if (R.chance(0.12)) continue;
            const g = R.range(0.8, 1.1);
            const leaf: Mat = { l: T.plants, rep: [1, 1], t: [0.42 * g, 0.86 * g, 0.34 * g], p: 1 };
            const r = R.range(0.1, 0.14);
            b.ball([-1.0 + i * 0.286 + R.range(-0.03, 0.03), y + 0.2 + r * 0.45, z + R.range(-0.04, 0.04)], r, r * 0.7, r, leaf, 7, 5);
          }
        }
      }
      for (const z of [-0.22, 0.22]) b.box(0, 1.15, z, 2.2, 0.03, 0.07, { u: lamp, f: frame, b: frame });
      b.box(0, 1.95, 0, 2.4, 0.05, 0.12, sides(frame));
      b.box(0, 1.93, 0, 2.3, 0.02, 0.08, { u: lamp });
    },
  },

  tank: {
    n: 2,
    foot: () => ({ hw: 0.76, hd: 0.76, h: 2.7, round: 0.77 }),
    build(b, v, _R, ceil) {
      const shell = metal(v ? [0.48, 0.44, 0.4] : [0.42, 0.58, 0.56], 0.75, 0.6);
      const band = metal([0.16, 0.17, 0.18], 0.85);
      b.cyl([0, 0, 0], [0, 0.12, 0], 0.8, 0.8, 24, band, null, band);
      b.cyl([0, 0.12, 0], [0, 2.3, 0], 0.72, 0.72, 24, shell, null, null);
      b.cyl([0, 2.3, 0], [0, 2.7, 0], 0.72, 0.22, 24, shell, null, band);
      for (const y of [0.55, 1.7]) b.cyl([0, y, 0], [0, y + 0.07, 0], 0.735, 0.735, 24, band, null, null);
      b.cyl([0, 2.6, 0], [0, ceil, 0], 0.11, 0.11, 10, pipeMat, null, null);
      b.box(0, 0.4, 0.72, 0.06, 1.45, 0.025, { f: flat([0.25, 0.75, 0.62], 0.45), l: band, r: band });
    },
  },

  specimen: {
    n: 1,
    foot: () => ({ hw: 0.56, hd: 0.56, h: 2.25, round: 0.57 }),
    light: () => ({ c: [0.18, 0.7, 0.58], r: 4.2, y: 1.2, fwd: 0 }),
    build(b, _v, _R, ceil) {
      const dark = metal([0.17, 0.19, 0.21], 0.85);
      const fluid: Mat = { l: T.metal, rep: [0.45, 0.45], t: [0.2, 0.82, 0.68], p: 1, g: 0.55, ink: false };
      b.cyl([0, 0, 0], [0, 0.42, 0], 0.56, 0.56, 24, dark, null, dark);
      b.cyl([0, 0.42, 0], [0, 1.95, 0], 0.46, 0.46, 24, fluid, null, null);
      b.cyl([0, 1.95, 0], [0, 2.25, 0], 0.56, 0.5, 24, dark, dark, dark);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        b.box(Math.cos(a) * 0.5, 0.42, Math.sin(a) * 0.5, 0.035, 1.53, 0.035, sides(dark), -a);
      }
      b.cyl([0, 2.25, 0], [0, ceil, 0], 0.08, 0.08, 10, pipeMat, null, null);
    },
  },

  candles: {
    n: 1,
    foot: () => ({ hw: 0.38, hd: 0.26, h: 0.35 }),
    light: () => ({ c: [1.0, 0.52, 0.22], r: 3.2, y: 0.6, fwd: 0 }),
    build(b, _v, R) {
      b.box(0, 0, 0, 0.76, 0.12, 0.5, sides(metal([0.2, 0.18, 0.17], 0.85)));
      const wax: Mat = { l: T.metal, rep: [3, 3], t: [0.95, 0.9, 0.8], p: 1 };
      const flame = flat([1.0, 0.72, 0.38], 1);
      for (let i = 0; i < 9; i++) {
        const x = R.range(-0.3, 0.3);
        const z = R.range(-0.18, 0.18);
        const r = R.range(0.02, 0.035);
        const h = R.range(0.06, 0.24);
        b.cyl([x, 0.12, z], [x, 0.12 + h, z], r, r, 8, wax, null, wax);
        b.gem([x, 0.12 + h + 0.03, z], 0.012, 0.03, flame);
      }
    },
  },

  cone: {
    n: 2,
    clutter: true,
    foot: () => ({ hw: 0.2, hd: 0.2, h: 0.62 }),
    build(b, v) {
      const orange: Mat = { l: T.metal, rep: [2, 2], t: [0.95, 0.36, 0.08], p: 1 };
      const white: Mat = { l: T.metal, rep: [2, 2], t: [0.9, 0.9, 0.88], p: 1 };
      const one = (x: number, z: number) => {
        b.box(x, 0, z, 0.36, 0.035, 0.36, sides(orange));
        b.cyl([x, 0.035, z], [x, 0.3, z], 0.15, 0.1, 12, orange, null, null);
        b.cyl([x, 0.3, z], [x, 0.4, z], 0.1, 0.075, 12, white, null, null);
        b.cyl([x, 0.4, z], [x, 0.62, z], 0.075, 0.022, 12, orange, null, orange);
      };
      if (v) {
        one(-0.25, 0);
        one(0.25, 0.1);
      } else one(0, 0);
    },
  },

  cables: {
    n: 1,
    clutter: true,
    foot: () => ({ hw: 1.0, hd: 0.6, h: 0.1 }),
    build(b, _v, R) {
      const n = R.int(2, 3);
      for (let i = 0; i < n; i++) {
        const t: RGB = i === 0 && R.chance(0.6) ? [0.72, 0.36, 0.08] : i === 1 && R.chance(0.5) ? [0.16, 0.3, 0.55] : [0.2, 0.21, 0.22];
        const m: Mat = { l: T.metal, rep: [3, 3], t, p: 1 };
        const z0 = R.range(-0.3, 0.3);
        const L = R.range(1.4, 2.0);
        const amp = R.range(0.06, 0.18);
        const ph = R.range(0, 6);
        const r = R.range(0.05, 0.065);
        const pts: V3[] = [];
        for (let k = 0; k <= 14; k++) {
          const f = k / 14;
          pts.push([(f - 0.5) * L, r + i * 0.006, z0 + Math.sin(f * 5 + ph) * amp]);
        }
        b.tube(pts, r, m, 6);
      }
    },
  },

  bags: {
    n: 1,
    clutter: true,
    foot: () => ({ hw: 0.6, hd: 0.5, h: 0.5 }),
    build(b, _v, R) {
      const n = R.int(3, 5);
      for (let i = 0; i < n; i++) {
        const t: RGB = R.pick<RGB>([
          [0.2, 0.3, 0.2],
          [0.2, 0.27, 0.4],
          [0.32, 0.33, 0.33],
          [0.36, 0.3, 0.2],
        ]);
        const m: Mat = { l: T.metal, rep: [1.5, 1.5], t, p: 1 };
        const rx = R.range(0.26, 0.36);
        const ry = R.range(0.2, 0.28);
        const x = R.range(-0.35, 0.35);
        const z = R.range(-0.25, 0.25);
        b.ball([x, ry * 0.92, z], rx, ry, R.range(0.24, 0.32), m);
        b.cyl([x, ry * 1.75, z], [x, ry * 1.75 + 0.1, z], 0.06, 0.02, 6, { ...m, ink: false }, null, null);
      }
    },
  },

  stool: {
    n: 1,
    clutter: true,
    foot: () => ({ hw: 0.2, hd: 0.2, h: 0.72 }),
    build(b) {
      const vinyl = metal([0.55, 0.1, 0.08], 0.9, 2);
      const chrome = metal([0.55, 0.57, 0.6], 0.6, 2);
      b.cyl([0, 0, 0], [0, 0.04, 0], 0.21, 0.21, 14, chrome, null, chrome);
      b.cyl([0, 0.04, 0], [0, 0.66, 0], 0.025, 0.025, 8, chrome, null, null);
      b.cyl([0, 0.66, 0], [0, 0.72, 0], 0.19, 0.19, 16, vinyl, null, vinyl);
    },
  },

  foodcart: {
    n: 2,
    foot: () => ({ hw: 0.85, hd: 0.5, h: 1.0 }),
    build(b, v, R) {
      const steel = metal([0.62, 0.64, 0.66], 0.7);
      const dark = metal([0.16, 0.17, 0.18], 0.85);
      const tyre = metal([0.06, 0.06, 0.07], 0.9, 3);
      const pole = metal([0.5, 0.52, 0.55], 0.8, 2);
      b.box(0, 0.22, 0, 1.6, 0.78, 0.9, sides(steel));
      b.box(0, 1.0, 0, 1.66, 0.04, 0.96, sides(dark));
      for (const z of [-0.45, 0.45]) b.cyl([-0.35, 0.3, z], [-0.35, 0.3, z + Math.sign(z) * 0.08], 0.3, 0.3, 14, tyre, tyre, tyre);
      for (const z of [-0.3, 0.3]) b.box(-0.98, 0.84, z, 0.36, 0.04, 0.04, sides(dark));
      for (const [x, z, r] of [
        [0.42, -0.12, 0.2],
        [-0.12, 0.16, 0.16],
      ] as V3[]) {
        b.cyl([x, 1.04, z], [x, 1.26, z], r, r, 16, steel, null, null);
        b.cyl([x, 1.2, z], [x, 1.21, z], r * 0.94, r * 0.94, 16, null, null, flat([0.32, 0.18, 0.08]));
      }
      if (R.chance(0.7)) b.box(-0.5, 1.04, -0.1, 0.42, 0.04, 0.3, sides(metal([0.55, 0.38, 0.2], 1, 1.5)));
      for (const [x, z] of [
        [-0.76, -0.43],
        [0.76, -0.43],
        [-0.76, 0.43],
        [0.76, 0.43],
      ])
        b.box(x, 1.04, z, 0.04, z < 0 ? 1.08 : 0.94, 0.04, sides(pole));
      const cA: RGB = v ? [0.08, 0.42, 0.44] : [0.64, 0.13, 0.1];
      const cB: RGB = [0.86, 0.82, 0.7];
      const N = 7;
      const W = 1.95;
      const P: [number, number][] = [
        [-0.66, 2.1],
        [0.66, 1.96],
        [0.66, 2.0],
        [-0.66, 2.14],
      ];
      for (let i = 0; i < N; i++) {
        const m: Mat = { l: T.metal, rep: [1.2, 1.2], t: i % 2 ? cB : cA, p: 1 };
        const x0 = -W / 2 + (i * W) / N;
        b.prism(P, x0, x0 + W / N, [m, m, m, m], m);
        b.box(x0 + W / N / 2, 1.86, 0.665, W / N, 0.12, 0.012, { f: m, b: m });
      }
    },
  },

  diner: {
    n: 2,
    foot: () => ({ hw: 0.45, hd: 0.45, h: 0.78, round: 0.46 }),
    build(b, v, R) {
      const plastic = R.pick<RGB>([
        [0.72, 0.16, 0.12],
        [0.1, 0.46, 0.5],
        [0.85, 0.55, 0.12],
      ]);
      const top: Mat = { l: T.metal, rep: [0.8, 0.8], t: plastic, p: 1 };
      const chrome = metal([0.55, 0.57, 0.6], 0.6, 2);
      b.cyl([0, 0, 0], [0, 0.03, 0], 0.26, 0.26, 14, chrome, null, chrome);
      b.cyl([0, 0.03, 0], [0, 0.72, 0], 0.035, 0.035, 8, chrome, null, null);
      b.cyl([0, 0.72, 0], [0, 0.77, 0], 0.46, 0.45, 22, top, top, top);
      const white = metal([0.9, 0.88, 0.84], 0.6);
      for (let i = 0, n = R.int(1, 3); i < n; i++) {
        const a = R.range(0, Math.PI * 2);
        const r = R.range(0.08, 0.26);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        b.cyl([x, 0.77, z], [x, 0.85, z], 0.06, 0.095, 12, white, white, null);
        b.cyl([x, 0.83, z], [x, 0.835, z], 0.085, 0.085, 12, null, null, flat(R.pick<RGB>([[0.55, 0.3, 0.1], [0.7, 0.55, 0.3], [0.3, 0.2, 0.12]])));
      }
      const ns = v ? 4 : 3;
      for (let i = 0; i < ns; i++) {
        const a = (i / ns) * Math.PI * 2 + R.range(-0.35, 0.35);
        const d = R.range(0.62, 0.82);
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        b.cyl([x, 0, z], [x, 0.03, z], 0.15, 0.15, 12, chrome, null, chrome);
        b.cyl([x, 0.03, z], [x, 0.42, z], 0.025, 0.025, 6, chrome, null, null);
        b.cyl([x, 0.42, z], [x, 0.46, z], 0.17, 0.16, 14, top, top, top);
      }
    },
  },

  bench: {
    n: 2,
    foot: (v) => ({ hw: v ? 1.25 : 0.95, hd: 0.34, h: 0.55 }),
    build(b, v) {
      const W = v ? 2.5 : 1.9;
      const frame = metal([0.2, 0.22, 0.24], 0.85);
      const wood: Mat = { l: T.metal, rep: [1.4, 1.4], t: [0.56, 0.36, 0.2], p: 1 };
      for (const x of [-W / 2 + 0.18, W / 2 - 0.18]) {
        b.box(x, 0, 0, 0.07, 0.42, 0.62, sides(frame));
        b.box(x, 0.42, 0, 0.07, 0.46, 0.06, sides(frame));
      }
      for (const side of [-1, 1]) for (let i = 0; i < 3; i++) b.box(0, 0.42, side * (0.09 + i * 0.1), W, 0.045, 0.085, sides(wood));
      for (const y of [0.56, 0.72]) b.box(0, y, 0, W - 0.1, 0.11, 0.05, sides(wood));
      b.box(0, 0.86, 0, W, 0.04, 0.09, sides(frame));
    },
  },

  luggage: {
    n: 1,
    clutter: true,
    foot: () => ({ hw: 0.5, hd: 0.42, h: 0.6 }),
    build(b, _v, R) {
      const pick = () => R.pick<RGB>([
        [0.58, 0.14, 0.12],
        [0.14, 0.2, 0.38],
        [0.58, 0.44, 0.26],
        [0.22, 0.38, 0.32],
        [0.62, 0.62, 0.6],
      ]);
      const trim = metal([0.12, 0.12, 0.13], 0.9);
      const c1 = metal(pick(), 0.9, 1.5);
      const yaw = R.range(-0.5, 0.5);
      b.box(-0.12, 0, 0.08, 0.72, 0.22, 0.48, sides(c1), yaw);
      b.box(-0.12, 0.22, 0.08, 0.3, 0.035, 0.05, sides(trim), yaw);
      const c2 = metal(pick(), 0.9, 1.5);
      b.box(0.3, 0, -0.22, 0.42, 0.62, 0.22, sides(c2), R.range(-0.4, 0.4));
      b.box(0.3, 0.62, -0.22, 0.04, 0.1, 0.04, sides(trim));
      if (R.chance(0.6)) b.ball([-0.28, 0.14, -0.26], 0.34, 0.15, 0.17, metal(pick(), 0.9, 1.5));
    },
  },

  cooler: {
    n: 1,
    wall: true,
    foot: () => ({ hw: 0.95, hd: 0.48, h: 1.9 }),
    build(b) {
      const body = metal([0.74, 0.76, 0.74], 0.7);
      const grille = metal([0.12, 0.13, 0.14], 0.9, 4);
      const band = metal([0.2, 0.5, 0.42], 0.8);
      const blade = metal([0.5, 0.53, 0.56], 0.7, 2);
      b.box(0, 0, 0, 1.9, 1.85, 0.95, sides(body));
      for (let i = 0; i < 6; i++) b.box(0, 0.22 + i * 0.13, 0.476, 1.6, 0.06, 0.012, { f: grille, t: grille });
      b.box(0, 1.52, 0.476, 1.9, 0.09, 0.014, { f: band, t: band });
      for (const x of [-0.48, 0.48]) {
        b.cyl([x, 1.85, 0], [x, 1.92, 0], 0.4, 0.4, 24, body, null, grille);
        b.cyl([x, 1.92, 0], [x, 1.95, 0], 0.08, 0.08, 10, body, null, body);
        for (let k = 0; k < 5; k++) {
          const a = (k * Math.PI * 2) / 5;
          b.box(x + Math.cos(a) * 0.2, 1.925, Math.sin(a) * 0.2, 0.3, 0.012, 0.1, sides(blade), a + 0.25);
        }
        b.box(x, 1.95, 0, 0.8, 0.016, 0.03, sides(body));
        b.box(x, 1.95, 0, 0.03, 0.016, 0.8, sides(body));
      }
    },
  },

  reel: {
    n: 2,
    foot: () => ({ hw: 0.62, hd: 0.62, h: 0.8, round: 0.63 }),
    build(b, v) {
      const wood: Mat = { l: T.metal, rep: [1.2, 1.2], t: [0.5, 0.34, 0.2], p: 1 };
      const cable: Mat = { l: T.metal, rep: [6, 6], t: v ? [0.75, 0.38, 0.08] : [0.2, 0.21, 0.22], p: 1 };
      const iron = metal([0.25, 0.26, 0.28], 0.85);
      b.cyl([0, 0, 0], [0, 0.06, 0], 0.62, 0.62, 22, wood, wood, wood);
      b.cyl([0, 0.06, 0], [0, 0.72, 0], 0.47, 0.47, 22, cable, null, null);
      b.cyl([0, 0.72, 0], [0, 0.78, 0], 0.62, 0.62, 22, wood, wood, wood);
      b.cyl([0, 0.78, 0], [0, 0.8, 0], 0.11, 0.11, 10, iron, null, iron);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        b.cyl([Math.cos(a) * 0.36, 0.78, Math.sin(a) * 0.36], [Math.cos(a) * 0.36, 0.795, Math.sin(a) * 0.36], 0.03, 0.03, 6, iron, null, iron);
      }
      b.tube([[0.42, 0.66, 0.16], [0.6, 0.5, 0.3], [0.72, 0.1, 0.42], [0.92, 0.05, 0.7], [1.15, 0.05, 0.95]], 0.04, cable, 6);
    },
  },

  pump: {
    n: 1,
    foot: () => ({ hw: 0.88, hd: 0.45, h: 1.0 }),
    build(b) {
      const base = metal([0.3, 0.32, 0.33], 0.85);
      const motor = metal([0.16, 0.38, 0.52], 0.85);
      const casing = metal([0.22, 0.44, 0.34], 0.85);
      const flange = metal([0.3, 0.32, 0.33], 0.8);
      const red = metal([0.66, 0.12, 0.09], 0.9, 3);
      b.box(0, 0, 0, 1.75, 0.12, 0.82, sides(base));
      b.cyl([-0.78, 0.46, 0], [0.04, 0.46, 0], 0.3, 0.3, 18, motor, motor, motor);
      for (let i = 0; i < 5; i++) {
        const x = -0.66 + i * 0.15;
        b.cyl([x - 0.018, 0.46, 0], [x + 0.018, 0.46, 0], 0.33, 0.33, 18, motor, motor, motor);
      }
      b.box(-0.38, 0.12, 0, 0.6, 0.2, 0.42, sides(base));
      b.cyl([0.08, 0.46, 0], [0.44, 0.46, 0], 0.38, 0.38, 20, casing, casing, casing);
      b.cyl([0.26, 0.8, 0], [0.26, 1.12, 0], 0.12, 0.12, 12, pipeMat, null, null);
      b.cyl([0.26, 1.12, 0], [0.88, 1.12, 0], 0.12, 0.12, 12, pipeMat, pipeMat, pipeMat);
      b.cyl([0.44, 0.46, 0], [0.88, 0.46, 0], 0.12, 0.12, 12, pipeMat, null, pipeMat);
      for (const [a, c] of [
        [[0.26, 0.96, 0], [0.26, 1.02, 0]],
        [[0.6, 1.12, 0], [0.66, 1.12, 0]],
        [[0.62, 0.46, 0], [0.68, 0.46, 0]],
      ] as [V3, V3][])
        b.cyl(a, c, 0.17, 0.17, 14, flange, flange, flange);
      b.cyl([0.63, 1.24, 0], [0.63, 1.36, 0], 0.03, 0.03, 6, flange, null, null);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.box(0.63 + Math.cos(a) * 0.17, 1.36, Math.sin(a) * 0.17, 0.035, 0.03, 0.14, sides(red), a);
      }
      b.box(0.63, 1.36, 0, 0.34, 0.025, 0.03, sides(red));
      b.box(0.63, 1.36, 0, 0.03, 0.025, 0.34, sides(red));
    },
  },

  hose: {
    n: 1,
    clutter: true,
    foot: () => ({ hw: 0.55, hd: 0.55, h: 0.12 }),
    build(b, _v, R) {
      const m: Mat = { l: T.metal, rep: [3, 3], t: R.pick<RGB>([[0.78, 0.6, 0.1], [0.2, 0.5, 0.26], [0.66, 0.2, 0.12]]), p: 1 };
      const pts: V3[] = [];
      const turns = 2.6;
      for (let k = 0; k <= 64; k++) {
        const f = k / 64;
        const a = f * Math.PI * 2 * turns;
        const r = 0.2 + f * 0.2;
        pts.push([Math.cos(a) * r, 0.045 + f * 0.03, Math.sin(a) * r]);
      }
      const [ex, , ez] = pts[pts.length - 1];
      pts.push([ex + 0.25, 0.045, ez + 0.2], [ex + 0.55, 0.045, ez + 0.28]);
      b.tube(pts, 0.042, m, 6);
    },
  },

  gurney: {
    n: 2,
    foot: () => ({ hw: 1.0, hd: 0.38, h: 0.95 }),
    build(b, v) {
      const fr = metal([0.7, 0.72, 0.75], 0.6, 2);
      const pad: Mat = { l: T.metal, rep: [1, 1], t: [0.34, 0.5, 0.58], p: 1 };
      const sheet: Mat = { l: T.metal, rep: [0.8, 0.8], t: [0.86, 0.87, 0.84], p: 1 };
      const tyre = metal([0.06, 0.06, 0.07], 0.9, 3);
      for (const x of [-0.88, 0.88])
        for (const z of [-0.28, 0.28]) {
          b.box(x, 0.1, z, 0.04, 0.68, 0.04, sides(fr));
          b.cyl([x - 0.02, 0.06, z], [x + 0.02, 0.06, z], 0.06, 0.06, 8, tyre, tyre, tyre);
        }
      b.box(0, 0.78, 0, 1.95, 0.05, 0.7, sides(fr));
      b.box(0, 0.83, 0, 1.85, 0.09, 0.62, sides(pad));
      b.box(0.74, 0.92, 0, 0.32, 0.07, 0.5, sides(sheet));
      if (v) b.ball([-0.12, 0.92, 0], 0.78, 0.13, 0.25, sheet, 12, 6);
      else b.box(-0.68, 0.92, 0, 0.42, 0.06, 0.6, sides(sheet));
      for (const z of [-0.36, 0.36]) b.box(-0.2, 0.98, z, 1.1, 0.03, 0.03, sides(fr));
      b.cyl([0.96, 0.83, -0.32], [0.96, 1.95, -0.32], 0.015, 0.015, 6, fr, null, fr);
      b.box(0.96, 1.62, -0.32, 0.16, 0.24, 0.06, sides(flat([0.8, 0.86, 0.6], 0.25)));
    },
  },

  cryo: {
    n: 1,
    foot: () => ({ hw: 1.15, hd: 0.55, h: 1.1 }),
    light: () => ({ c: [0.3, 0.72, 0.85], r: 3.4, y: 1.3, fwd: 0 }),
    build(b) {
      const shell = metal([0.84, 0.85, 0.83], 0.65);
      const dark = metal([0.18, 0.2, 0.22], 0.85);
      const glass = flat([0.4, 0.82, 0.9], 0.6);
      const panel: Mat = { l: T.console, g: 0.12 };
      b.box(0, 0, 0, 2.0, 0.34, 0.8, sides(dark));
      for (const x of [-0.6, 0.6]) b.box(x, 0.34, 0, 0.18, 0.12, 0.7, sides(dark));
      b.cyl([-0.84, 0.76, 0], [0.84, 0.76, 0], 0.42, 0.42, 24, shell, null, null);
      b.cyl([0.84, 0.76, 0], [1.06, 0.76, 0], 0.42, 0.18, 24, shell, null, shell);
      b.cyl([-0.84, 0.76, 0], [-1.06, 0.76, 0], 0.42, 0.18, 24, shell, null, shell);
      for (const x of [-0.84, 0.84]) b.cyl([x - 0.03, 0.76, 0], [x + 0.03, 0.76, 0], 0.44, 0.44, 24, dark, dark, dark);
      b.box(-0.05, 1.12, 0, 1.3, 0.07, 0.34, { t: glass, f: dark, b: dark, l: dark, r: dark });
      b.box(1.0, 0.34, 0.42, 0.3, 0.5, 0.05, { f: panel, t: dark, l: dark, r: dark });
      for (const z of [-0.18, 0.18]) b.cyl([-1.0, 0.8, z], [-1.25, 0.8, z], 0.05, 0.05, 8, pipeMat, null, null);
    },
  },

  bollards: {
    n: 2,
    foot: (v) => ({ hw: v ? 1.3 : 0.9, hd: 0.2, h: 1.0 }),
    build(b, v) {
      const n = v ? 4 : 3;
      const yel = metal([0.86, 0.62, 0.1], 0.85);
      const blk = metal([0.08, 0.08, 0.09], 0.9);
      const chain: Mat = { l: T.metal, rep: [4, 4], t: [0.5, 0.5, 0.52], p: 1 };
      const xs = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * 0.8);
      for (const x of xs) {
        b.cyl([x, 0, 0], [x, 0.06, 0], 0.2, 0.2, 16, blk, null, blk);
        b.cyl([x, 0.06, 0], [x, 0.92, 0], 0.13, 0.13, 16, yel, null, null);
        for (const y of [0.3, 0.62]) b.cyl([x, y, 0], [x, y + 0.1, 0], 0.134, 0.134, 16, blk, null, null);
        b.cyl([x, 0.92, 0], [x, 0.99, 0], 0.13, 0.09, 16, yel, null, yel);
      }
      for (let i = 0; i < n - 1; i++) {
        const a = xs[i];
        const pts: V3[] = [];
        for (let k = 0; k <= 8; k++) {
          const f = k / 8;
          pts.push([a + 0.13 + f * 0.54, 0.82 - Math.sin(f * Math.PI) * 0.16, 0]);
        }
        b.tube(pts, 0.018, chain, 5);
      }
    },
  },

  canisters: {
    n: 2,
    wall: true,
    foot: (v) => ({ hw: v ? 1.05 : 0.65, hd: 0.3, h: 1.6 }),
    build(b, v, R) {
      const n = v ? 5 : 3;
      const W = n * 0.4 + 0.1;
      const frame = metal([0.3, 0.32, 0.34], 0.85);
      const brass = metal([0.62, 0.48, 0.22], 0.7, 2);
      const label = metal([0.86, 0.86, 0.82], 0.6);
      for (const x of [-W / 2, W / 2]) b.box(x, 0, -0.16, 0.05, 1.4, 0.05, sides(frame));
      for (const y of [0.55, 1.05]) b.box(0, y, -0.16, W, 0.06, 0.05, sides(frame));
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.4;
        const c = metal(R.pick<RGB>([[0.2, 0.4, 0.64], [0.24, 0.5, 0.3], [0.62, 0.14, 0.1], [0.72, 0.72, 0.7]]), 0.85);
        b.cyl([x, 0, 0.02], [x, 1.3, 0.02], 0.16, 0.16, 16, c, null, null);
        b.cyl([x, 1.3, 0.02], [x, 1.42, 0.02], 0.16, 0.08, 16, c, null, c);
        b.cyl([x, 1.42, 0.02], [x, 1.52, 0.02], 0.045, 0.045, 8, brass, null, brass);
        b.cyl([x, 0.82, 0.02], [x, 0.94, 0.02], 0.163, 0.163, 16, label, null, null);
      }
      b.box(0, 1.0, 0.19, W, 0.03, 0.02, sides(metal([0.5, 0.5, 0.52], 0.8, 4)));
    },
  },
};

export function propKit(key: string) {
  return KITS[key];
}

export function propFoot(key: string, v: number): Foot {
  return KITS[key].foot(v);
}

export function propLight(key: string, v: number): PropLight | null {
  return KITS[key].light?.(v) ?? null;
}

export function buildProps(plan: FloorPlan, top = Infinity): THREE.BufferGeometry {
  const b = new PropBuilder();
  const ranges = new Int32Array(plan.props.length * 2);
  const explosive = new Uint8Array(plan.props.length);
  plan.props.forEach((p, i) => {
    const kit = KITS[p.key];
    if (!kit) return;
    const start = b.idx.length;
    b.explosive = false;
    const R = new Rng(hashSeed(plan.seed, plan.depth, i * 7919 + 17));
    b.at(p.x, p.z, p.rot ?? 0);
    b.uo = R.next();
    b.vo = R.next();
    b.shade = R.range(0.9, 1.06);
    const cx = Math.floor(p.x / CELL);
    const cz = Math.floor(p.z / CELL);
    const ceil = Math.min(top, cx >= 0 && cz >= 0 && cx < plan.w && cz < plan.h ? plan.ceil[cz * plan.w + cx] : 3.2);
    kit.build(b, p.v ?? 0, R, ceil);
    ranges[i * 2] = start;
    ranges[i * 2 + 1] = b.idx.length - start;
    explosive[i] = b.explosive ? 1 : 0;
  });
  const g = b.build();
  g.userData.ranges = ranges;
  g.userData.explosive = explosive;
  return g;
}

export type PropStuff = 'wood' | 'metal' | 'glass' | 'soft' | 'heavy';
const STUFF: Record<string, PropStuff> = {
  crate: 'wood',
  boxes: 'wood',
  stool: 'wood',
  luggage: 'soft',
  diner: 'wood',
  foodcart: 'wood',
  bench: 'wood',
  drum: 'metal',
  locker: 'metal',
  cabinet: 'metal',
  barrier: 'metal',
  cart: 'metal',
  seat: 'metal',
  bollards: 'metal',
  canisters: 'metal',
  reel: 'wood',
  pump: 'metal',
  gurney: 'metal',
  cooler: 'metal',
  valve: 'metal',
  rack: 'heavy',
  vending: 'glass',
  ticket: 'glass',
  console: 'glass',
  cryo: 'glass',
  specimen: 'glass',
  tank: 'glass',
  electric: 'glass',
  plants: 'soft',
  bags: 'soft',
  cone: 'soft',
  cables: 'soft',
  hose: 'soft',
  candles: 'soft',
};
export function propStuff(key: string): PropStuff {
  return STUFF[key] ?? 'metal';
}
