import { C, CELL, type FloorPlan } from './types';

export const LM_RES = 2;

export interface Lightmap {
  w: number;
  h: number;
  data: Float32Array;
}

export function bakeLightmap(plan: FloorPlan): Lightmap {
  const W = plan.w * CELL * LM_RES;
  const H = plan.h * CELL * LM_RES;
  const data = new Float32Array(W * H * 4);
  const open = new Uint8Array(W * H);
  const { cell, w: gw } = plan;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const cx = Math.floor(i / (CELL * LM_RES));
      const cz = Math.floor(j / (CELL * LM_RES));
      const c = cell[cz * gw + cx];
      open[j * W + i] = c === C.Open || c === C.Door ? 1 : c === C.Block ? 2 : 0;
    }
  }

  for (const p of plan.props) {
    if (p.solid <= 0) continue;
    const c = Math.cos(p.box ? p.box[2] : 0);
    const sn = Math.sin(p.box ? p.box[2] : 0);
    const hw = (p.box ? p.box[0] : p.solid) - 0.1;
    const hd = (p.box ? p.box[1] : p.solid) - 0.1;
    const R = Math.hypot(hw, hd);
    const i0 = Math.max(0, Math.floor((p.x - R) * LM_RES));
    const i1 = Math.min(W - 1, Math.ceil((p.x + R) * LM_RES));
    const j0 = Math.max(0, Math.floor((p.z - R) * LM_RES));
    const j1 = Math.min(H - 1, Math.ceil((p.z + R) * LM_RES));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * W + i;
        if (open[k] !== 1) continue;
        const ux = (i + 0.5) / LM_RES - p.x;
        const uz = (j + 0.5) / LM_RES - p.z;
        const inside = p.box ? Math.abs(ux * c + uz * sn) < hw && Math.abs(-ux * sn + uz * c) < hd : ux * ux + uz * uz < hw * hw;
        if (inside) open[k] = 3;
      }
    }
  }

  const SY = 1.1;
  const vis = (lx: number, lz: number, x: number, z: number): number => {
    let cx = Math.floor(lx / CELL);
    let cz = Math.floor(lz / CELL);
    const tx = Math.floor(x / CELL);
    const tz = Math.floor(z / CELL);
    const dx = x - lx;
    const dz = z - lz;
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) < 1e-6 ? Infinity : CELL / Math.abs(dx);
    const tdz = Math.abs(dz) < 1e-6 ? Infinity : CELL / Math.abs(dz);
    let tmx = Math.abs(dx) < 1e-6 ? Infinity : (dx > 0 ? (cx + 1) * CELL - lx : lx - cx * CELL) / Math.abs(dx);
    let tmz = Math.abs(dz) < 1e-6 ? Infinity : (dz > 0 ? (cz + 1) * CELL - lz : lz - cz * CELL) / Math.abs(dz);
    let v = 1;
    for (let g = 0; g < 64; g++) {
      if (cx === tx && cz === tz) return v;
      if (tmx < tmz) {
        cx += stepX;
        tmx += tdx;
      } else {
        cz += stepZ;
        tmz += tdz;
      }
      if (cx < 0 || cz < 0 || cx >= plan.w || cz >= plan.h) return 0;
      const c = cell[cz * gw + cx];
      if (c === C.Solid) return 0;
      if (c === C.Block && !(cx === tx && cz === tz)) v *= 0.45;
    }
    return v;
  };

  for (const L of plan.lights) {
    if (L.flicker) continue;
    const R = L.radius;
    const i0 = Math.max(0, Math.floor((L.x - R) * LM_RES));
    const i1 = Math.min(W - 1, Math.ceil((L.x + R) * LM_RES));
    const j0 = Math.max(0, Math.floor((L.z - R) * LM_RES));
    const j1 = Math.min(H - 1, Math.ceil((L.z + R) * LM_RES));
    const dyy = (L.y - SY) * (L.y - SY);
    for (let j = j0; j <= j1; j++) {
      const z = (j + 0.5) / LM_RES;
      for (let i = i0; i <= i1; i++) {
        const k = j * W + i;
        if (!open[k]) continue;
        const x = (i + 0.5) / LM_RES;
        const dx = x - L.x;
        const dz = z - L.z;
        const d2h = dx * dx + dz * dz;
        if (d2h > R * R) continue;
        const d2 = d2h + dyy * 0.55;
        const f = 1 - d2h / (R * R);
        const att = (f * f) / (1 + d2 * 0.07);
        if (att < 0.002) continue;
        const v = vis(L.x, L.z, x, z);
        if (v <= 0) continue;
        const a = att * v;
        data[k * 4] += L.r * a;
        data[k * 4 + 1] += L.g * a;
        data[k * 4 + 2] += L.b * a;
      }
    }
  }

  const AO_R = 2;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!open[k]) continue;
      let n = 0;
      let o = 0;
      for (let b = -AO_R; b <= AO_R; b++) {
        for (let a = -AO_R; a <= AO_R; a++) {
          const ii = i + a;
          const jj = j + b;
          n++;
          if (ii >= 0 && jj >= 0 && ii < W && jj < H && open[jj * W + ii] === 1) o++;
        }
      }
      data[k * 4 + 3] = Math.min(1, (o / n) * 1.15);
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    const src = data.slice();
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        if (open[k] === 1 || open[k] === 3 || (pass === 1 && open[k] === 2)) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let n = 0;
        for (const [oa, ob] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + oa;
          const jj = j + ob;
          if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
          const kk = jj * W + ii;
          if (src[kk * 4 + 3] <= 0 && !(open[kk] === 1)) continue;
          r += src[kk * 4];
          g += src[kk * 4 + 1];
          b += src[kk * 4 + 2];
          a += src[kk * 4 + 3];
          n++;
        }
        if (n) {
          data[k * 4] = r / n;
          data[k * 4 + 1] = g / n;
          data[k * 4 + 2] = b / n;
          data[k * 4 + 3] = (a / n) * 0.9;
        }
      }
    }
  }
  return { w: W, h: H, data };
}

export function poolLights(plan: FloorPlan, reach = 0.47, gain = 1.4) {
  for (const L of plan.lights) {
    if (!L.pool) continue;
    const h = Math.sin(L.x * 12.9898 + L.z * 78.233) * 43758.5453;
    const k = gain * (0.82 + 0.3 * (h - Math.floor(h)));
    L.radius *= reach;
    L.r *= k;
    L.g *= k;
    L.b *= k;
  }
}

export function sampleLight(lm: Lightmap, x: number, z: number, out: [number, number, number]) {
  const i = Math.max(0, Math.min(lm.w - 1, Math.floor(x * LM_RES)));
  const j = Math.max(0, Math.min(lm.h - 1, Math.floor(z * LM_RES)));
  const k = (j * lm.w + i) * 4;
  out[0] = lm.data[k];
  out[1] = lm.data[k + 1];
  out[2] = lm.data[k + 2];
  return out;
}
