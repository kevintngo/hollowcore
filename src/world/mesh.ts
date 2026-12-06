import * as THREE from 'three';
import { L, type Theme } from '../data/themes';
import { C, CELL, CORRIDOR_H, type FloorPlan } from './types';

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  layer: number[] = [];
  ceil: number[] = [];
  wet: number[] = [];
  alt: number[] = [];
  deep: number[] = [];
  idx: number[] = [];

  quad(p: number[][], n: number[], uv: number[][], layer: number, ceilH: number, wet: number, alt = -1, deep: number[] = [0, 0, 0, 0]) {
    const base = this.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.nor.push(n[0], n[1], n[2]);
      this.uv.push(uv[i][0], uv[i][1]);
      this.layer.push(layer);
      this.ceil.push(ceilH);
      this.wet.push(wet);
      this.alt.push(alt);
      this.deep.push(deep[i]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('layer', new THREE.Float32BufferAttribute(this.layer, 1));
    g.setAttribute('ceilH', new THREE.Float32BufferAttribute(this.ceil, 1));
    g.setAttribute('wet', new THREE.Float32BufferAttribute(this.wet, 1));
    g.setAttribute('alt', new THREE.Float32BufferAttribute(this.alt, 1));
    g.setAttribute('deep', new THREE.Float32BufferAttribute(this.deep, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

interface Surf {
  wall: number;
  wallUp: number;
  floor: number;
  ceil: number;
  alt: number;
}

const FLOOR_SPAN = CELL * 2;

function edgeMask(inside: (cx: number, cz: number) => boolean, cx: number, cz: number): number {
  const e = inside(cx + 1, cz);
  const wv = inside(cx - 1, cz);
  const so = inside(cx, cz + 1);
  const no = inside(cx, cz - 1);
  let m = (e ? 0 : 1) | (wv ? 0 : 2) | (so ? 0 : 4) | (no ? 0 : 8);
  if (e && so && !inside(cx + 1, cz + 1)) m |= 16;
  if (wv && so && !inside(cx - 1, cz + 1)) m |= 32;
  if (e && no && !inside(cx + 1, cz - 1)) m |= 64;
  if (wv && no && !inside(cx - 1, cz - 1)) m |= 128;
  return m;
}

function rockDepth(plan: FloorPlan): Float32Array {
  const { w, h, cell } = plan;
  const W = w + 1;
  const H = h + 1;
  const d = new Float32Array(W * H).fill(1e9);
  const open = (cx: number, cz: number) => cx >= 0 && cz >= 0 && cx < w && cz < h && cell[cz * w + cx] !== C.Solid;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++)
      if (open(i - 1, j - 1) || open(i, j - 1) || open(i - 1, j) || open(i, j)) d[j * W + i] = 0;
  const R2 = Math.SQRT2;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      let v = d[j * W + i];
      if (i > 0) v = Math.min(v, d[j * W + i - 1] + 1);
      if (j > 0) v = Math.min(v, d[(j - 1) * W + i] + 1);
      if (i > 0 && j > 0) v = Math.min(v, d[(j - 1) * W + i - 1] + R2);
      if (i < W - 1 && j > 0) v = Math.min(v, d[(j - 1) * W + i + 1] + R2);
      d[j * W + i] = v;
    }
  for (let j = H - 1; j >= 0; j--)
    for (let i = W - 1; i >= 0; i--) {
      let v = d[j * W + i];
      if (i < W - 1) v = Math.min(v, d[j * W + i + 1] + 1);
      if (j < H - 1) v = Math.min(v, d[(j + 1) * W + i] + 1);
      if (i < W - 1 && j < H - 1) v = Math.min(v, d[(j + 1) * W + i + 1] + R2);
      if (i > 0 && j < H - 1) v = Math.min(v, d[(j + 1) * W + i - 1] + R2);
      d[j * W + i] = v;
    }
  const comp = new Int32Array(w * h).fill(-1);
  const stack: number[] = [];
  for (let q0 = 0; q0 < w * h; q0++) {
    if (cell[q0] !== C.Solid || comp[q0] >= 0) continue;
    const members: number[] = [];
    let edge = false;
    comp[q0] = q0;
    stack.push(q0);
    while (stack.length) {
      const q = stack.pop()!;
      members.push(q);
      const x = q % w;
      const z = (q - x) / w;
      if (x === 0 || z === 0 || x === w - 1 || z === h - 1) edge = true;
      for (const [nx, nz] of [
        [x + 1, z],
        [x - 1, z],
        [x, z + 1],
        [x, z - 1],
      ]) {
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const nq = nz * w + nx;
        if (cell[nq] === C.Solid && comp[nq] < 0) {
          comp[nq] = q0;
          stack.push(nq);
        }
      }
    }
    if (edge) continue;
    const inRoom = plan.rooms.some(
      (r) =>
        r.kind !== 'corridor' &&
        members.every((q) => {
          const x = q % w;
          const z = (q - x) / w;
          return x > r.x && z > r.z && x < r.x + r.w - 1 && z < r.z + r.h - 1;
        }),
    );
    if (!inRoom) continue;
    for (const q of members) {
      const x = q % w;
      const z = (q - x) / w;
      for (const k of [z * W + x, z * W + x + 1, (z + 1) * W + x, (z + 1) * W + x + 1]) d[k] = Math.min(d[k], 0.35);
    }
  }
  return d;
}

function wallFace(b: Builder, ax: number, az: number, bx: number, bz: number, y0: number, y1: number, nx: number, nz: number, layer: number, v0: number, v1: number, ceilH: number) {
  const rx = bx - ax;
  const rz = bz - az;
  const len = Math.hypot(rx, rz);
  const ux = rx / len;
  const uz = rz / len;
  const ua = (ax * ux + az * uz) / CELL;
  const ub = ua + len / CELL;
  b.quad(
    [
      [ax, y0, az],
      [bx, y0, bz],
      [bx, y1, bz],
      [ax, y1, az],
    ],
    [nx, 0, nz],
    [
      [ua, v0],
      [ub, v0],
      [ub, v1],
      [ua, v1],
    ],
    layer,
    ceilH,
    0,
  );
}

export interface WorldOpts {
  wallH?: number;
  ceilings?: boolean;
}

export function buildWorld(plan: FloorPlan, theme: Theme, opts: WorldOpts = {}): THREE.BufferGeometry {
  const b = new Builder();
  const { w, h, cell, region, blockH, floorTex, water } = plan;
  const onlyCeil = !!opts.ceilings;
  const top = onlyCeil ? Infinity : (opts.wallH ?? Infinity);
  const ceil = top === Infinity ? plan.ceil : plan.ceil.map((c) => Math.min(c, top));
  const idx = (x: number, z: number) => z * w + x;
  const isBlock = (x: number, z: number) => x >= 0 && z >= 0 && x < w && z < h && cell[idx(x, z)] === C.Block;
  const isRock = (x: number, z: number) => x < 0 || z < 0 || x >= w || z >= h || cell[idx(x, z)] === C.Solid;
  const depth = top !== Infinity ? rockDepth(plan) : null;
  const surf = (q: number): Surf => {
    if (floorTex[q] === 255) return { wall: L.elev, wallUp: L.elev, floor: L.cFloor, ceil: L.ceil, alt: -1 };
    const r = region[q] >= 0 ? plan.rooms[region[q]] : null;
    if (!r || r.kind === 'corridor') return { wall: L.cWall, wallUp: L.wallUp, floor: L.cFloor, ceil: L.ceil, alt: -1 };
    const st = theme.styles[r.style];
    // a train's lane is laid in the other floor, so it reads as a track bed
    if (floorTex[q] === 254) return { wall: st.wall, wallUp: st.wallUp, floor: st.floor === L.floor2 ? L.floor : L.floor2, ceil: st.ceil, alt: -1 };
    const alt = theme.patch > 0 ? (st.floor === L.floor2 ? L.floor : L.floor2) : -1;
    return { wall: st.wall, wallUp: st.wallUp, floor: st.floor, ceil: st.ceil, alt };
  };
  const DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  const strip = (q: number, cx: number, cz: number, d: number, y0: number, y1: number, lower: number, upper: number) => {
    const x0 = cx * CELL;
    const z0 = cz * CELL;
    const x1 = x0 + CELL;
    const z1 = z0 + CELL;
    let ax: number;
    let az: number;
    let bx: number;
    let bz: number;
    let nx: number;
    let nz: number;
    if (d === 0) [ax, az, bx, bz, nx, nz] = [x1, z0, x1, z1, -1, 0];
    else if (d === 1) [ax, az, bx, bz, nx, nz] = [x0, z1, x0, z0, 1, 0];
    else if (d === 2) [ax, az, bx, bz, nx, nz] = [x1, z1, x0, z1, 0, -1];
    else [ax, az, bx, bz, nx, nz] = [x0, z0, x1, z0, 0, 1];
    const ch = ceil[q];
    const split = CORRIDOR_H;
    if (y0 < split) {
      const top = Math.min(y1, split);
      wallFace(b, ax, az, bx, bz, y0, top, nx, nz, lower, y0 / split, top / split, ch);
    }
    if (y1 > split) {
      const bot = Math.max(y0, split);
      wallFace(b, ax, az, bx, bz, bot, y1, nx, nz, upper, (bot - split) / 3, (y1 - split) / 3, ch);
    }
  };

  for (let cz = 0; cz < h; cz++) {
    for (let cx = 0; cx < w; cx++) {
      const q = idx(cx, cz);
      const c = cell[q];
      if (c === C.Open || c === C.Door) {
        const s = surf(q);
        const ch = ceil[q];
        const x0 = cx * CELL;
        const z0 = cz * CELL;
        const x1 = x0 + CELL;
        const z1 = z0 + CELL;
        const S = CELL;
        const wet = water[q] ? 1 : theme.wet;
        if (!onlyCeil) b.quad(
          [
            [x0, 0, z0],
            [x0, 0, z1],
            [x1, 0, z1],
            [x1, 0, z0],
          ],
          [0, 1, 0],
          [
            [x0 / FLOOR_SPAN, z0 / FLOOR_SPAN],
            [x0 / FLOOR_SPAN, z1 / FLOOR_SPAN],
            [x1 / FLOOR_SPAN, z1 / FLOOR_SPAN],
            [x1 / FLOOR_SPAN, z0 / FLOOR_SPAN],
          ],
          s.floor,
          ch,
          wet,
          s.alt,
        );
        if (top === Infinity) b.quad(
          [
            [x0, ch, z0],
            [x1, ch, z0],
            [x1, ch, z1],
            [x0, ch, z1],
          ],
          [0, -1, 0],
          [
            [x0 / S, z0 / S],
            [x1 / S, z0 / S],
            [x1 / S, z1 / S],
            [x0 / S, z1 / S],
          ],
          s.ceil,
          ch,
          0,
        );
        for (let d = 0; d < 4 && !onlyCeil; d++) {
          const nxc = cx + DIRS[d][0];
          const nzc = cz + DIRS[d][1];
          const inb = nxc >= 0 && nzc >= 0 && nxc < w && nzc < h;
          const nq = inb ? idx(nxc, nzc) : -1;
          const nc = inb ? cell[nq] : C.Solid;
          if (nc === C.Solid) {
            const pillar = inb && region[nq] >= 0;
            strip(q, cx, cz, d, 0, ch, pillar ? L.pillar : s.wall, pillar ? L.pillar : s.wallUp);
          } else if (nc === C.Block) {
            const bh = Math.min(blockH[nq], top);
            strip(q, cx, cz, d, 0, Math.min(bh, ch), L.block, L.block);
          } else if (ceil[nq] < ch - 0.01) {
            strip(q, cx, cz, d, ceil[nq], ch, s.wallUp, s.wallUp);
          }
        }
      } else if (onlyCeil) {
        continue;
      } else if (c === C.Block) {
        const bh = Math.min(blockH[q], top);
        const x0 = cx * CELL;
        const z0 = cz * CELL;
        const x1 = x0 + CELL;
        const z1 = z0 + CELL;
        const alongZ = !isBlock(cx + 1, cz) && !isBlock(cx - 1, cz) && (isBlock(cx, cz + 1) || isBlock(cx, cz - 1));
        b.quad(
          [
            [x0, bh, z0],
            [x0, bh, z1],
            [x1, bh, z1],
            [x1, bh, z0],
          ],
          [0, 1, 0],
          [
            [0, 0],
            [0, 1],
            [1, 1],
            [1, 0],
          ],
          L.blockTop,
          bh,
          -2,
          edgeMask(isBlock, cx, cz) | (alongZ ? 256 : 0),
        );
      } else if (top !== Infinity) {
        const x0 = cx * CELL;
        const z0 = cz * CELL;
        const x1 = x0 + CELL;
        const z1 = z0 + CELL;
        b.quad(
          [
            [x0, top, z0],
            [x0, top, z1],
            [x1, top, z1],
            [x1, top, z0],
          ],
          [0, 1, 0],
          [
            [0, 0],
            [0, 1],
            [1, 1],
            [1, 0],
          ],
          L.wallUp,
          top,
          -1,
          edgeMask((x, z) => isRock(x, z), cx, cz),
          depth ? [depth[cz * (w + 1) + cx], depth[(cz + 1) * (w + 1) + cx], depth[(cz + 1) * (w + 1) + cx + 1], depth[cz * (w + 1) + cx + 1]] : undefined,
        );
      }
    }
  }
  return b.build();
}

export function buildFixtures(plan: FloorPlan): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const f of plan.fixtures) {
    const hw = f.len / 2;
    const hd = 0.2;
    const [ex, ez] = f.axis === 'x' ? [hw, hd] : [hd, hw];
    const y = f.y;
    const base = pos.length / 3;
    const pts = [
      [f.x - ex, y, f.z - ez],
      [f.x + ex, y, f.z - ez],
      [f.x + ex, y, f.z + ez],
      [f.x - ex, y, f.z + ez],
    ];
    const uvs = f.axis === 'x' ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
    for (let i = 0; i < 4; i++) {
      pos.push(pts[i][0], pts[i][1], pts[i][2]);
      col.push(f.r, f.g, f.b);
      uv.push(uvs[i][0], uvs[i][1]);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export interface DecalRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export function buildDecals(plan: FloorPlan, rects: Record<string, DecalRect>, maxY = Infinity): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const glow: number[] = [];
  const idx: number[] = [];
  for (const d of plan.decals) {
    const r = rects[d.key];
    if (!r) continue;
    const y = Math.min(d.y, maxY - d.h / 2 - 0.12);
    if (y - d.h / 2 < 0.2) continue;
    const fx = -d.nx;
    const fz = -d.nz;
    const rx = -fz;
    const rz = fx;
    const off = 0.03;
    const cx = d.x + d.nx * off;
    const cz = d.z + d.nz * off;
    const hw = d.w / 2;
    const hh = d.h / 2;
    const base = pos.length / 3;
    const pts = [
      [cx - rx * hw, y - hh, cz - rz * hw],
      [cx + rx * hw, y - hh, cz + rz * hw],
      [cx + rx * hw, y + hh, cz + rz * hw],
      [cx - rx * hw, y + hh, cz - rz * hw],
    ];
    const uvs = [
      [r.u0, r.v1],
      [r.u1, r.v1],
      [r.u1, r.v0],
      [r.u0, r.v0],
    ];
    const h = Math.sin(d.x * 12.9898 + d.z * 78.233 + d.y * 37.719) * 43758.5453;
    const hf = h - Math.floor(h);
    const gl = d.glow > 0.5 && hf < 0.22 ? 2 + (hf / 0.22) * 0.98 : d.glow;
    for (let i = 0; i < 4; i++) {
      pos.push(pts[i][0], pts[i][1], pts[i][2]);
      nor.push(d.nx, 0, d.nz);
      uv.push(uvs[i][0], uvs[i][1]);
      glow.push(gl);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
