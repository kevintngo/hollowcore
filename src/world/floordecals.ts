import { Rng } from '../core/rng';
import { C, CELL, type FloorPlan } from './types';

export interface FloorDecal {
  key: string;
  x: number;
  z: number;
  rot: number;
  size: number;
  a: number;
  patch: boolean;
}

export const DECAL_SIZE: Record<string, number> = {
  crack_a: 1.9,
  crack_b: 0.5,
  stain_oil: 1.5,
  stain_rust: 1.3,
  stain_dry: 2.0,
  drain: 0.75,
  manhole: 1.05,
  arrow: 1.3,
  scorch: 2.0,
  oil_splat: 1.4,
  litter: 1.5,
  spill: 1.5,
  footprints: 1.7,
  hazard: 2.6,
};

export const DECAL_ALPHA: Record<string, number> = { stain_dry: 0.55, stain_oil: 0.8, stain_rust: 0.7, spill: 0.7, crack_b: 0.85, scorch: 0.9, footprints: 0.8 };

type Weights = Partial<Record<string, number>>;

const ZONES: Record<string, { w: Weights; per: number; drains: number; manholes: number; hazard: number; arrows: number }> = {
  market: { w: { crack_a: 1, crack_b: 0.5, stain_dry: 1.2, stain_rust: 0.6, litter: 1.6, footprints: 0.3, stain_oil: 0.3 }, per: 0.85, drains: 2, manholes: 0.5, hazard: 0, arrows: 0 },
  transit: { w: { crack_a: 1, crack_b: 0.35, stain_oil: 0.8, stain_dry: 0.8, litter: 1.2, footprints: 0.4, stain_rust: 0.4 }, per: 0.7, drains: 1, manholes: 0.4, hazard: 0.35, arrows: 0.5 },
  servers: { w: { stain_oil: 0.6, crack_a: 0.4, footprints: 0.3, stain_dry: 0.3, scorch: 0.15 }, per: 0.35, drains: 0, manholes: 0, hazard: 0.5, arrows: 0.6 },
  hydro: { w: { stain_dry: 1.4, stain_rust: 1.2, crack_a: 0.6, crack_b: 0.3, spill: 0.5, litter: 0.3 }, per: 0.65, drains: 3, manholes: 0.3, hazard: 0.15, arrows: 0.2 },
  labs: { w: { spill: 1.4, footprints: 0.5, crack_a: 0.3, stain_dry: 0.5, stain_oil: 0.2 }, per: 0.4, drains: 1, manholes: 0, hazard: 0.4, arrows: 0.6 },
  core: { w: { stain_oil: 1.5, scorch: 0.8, crack_a: 0.8, crack_b: 0.3, stain_rust: 0.7, footprints: 0.2 }, per: 0.75, drains: 1, manholes: 0.6, hazard: 0.6, arrows: 0.4 },
};

export function placeFloorDecals(plan: FloorPlan, zone: string): FloorDecal[] {
  const Z = ZONES[zone] ?? ZONES.core;
  const rng = new Rng((plan.seed * 7919 + plan.depth * 104729 + 17) >>> 0);
  const out: FloorDecal[] = [];
  const W = plan.w;
  const cellAt = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= W || cz >= plan.h ? C.Solid : plan.cell[cz * W + cx]);
  const floor = (cx: number, cz: number) => {
    const c = cellAt(cx, cz);
    return (c === C.Open || c === C.Door) && !plan.water[cz * W + cx];
  };
  const keys = Object.keys(Z.w);
  const weights = keys.map((k) => Z.w[k] ?? 0);
  const add = (key: string, x: number, z: number, rot: number, k = 1, a = 1, patch = true) => {
    out.push({ key, x, z, rot, size: DECAL_SIZE[key] * k, a: a * (DECAL_ALPHA[key] ?? 1), patch });
  };

  for (const r of plan.rooms) {
    const room = r.kind !== 'corridor';
    const open = r.cells.filter((q) => plan.cell[q] === C.Open && !plan.water[q]);
    if (!open.length) continue;
    const n = Math.round(open.length * Z.per * (room ? 1 : 0.6) * rng.range(0.7, 1.3));
    for (let i = 0; i < n && keys.length; i++) {
      const q = rng.pick(open);
      const x = ((q % W) + rng.range(0.1, 0.9)) * CELL;
      const z = (Math.floor(q / W) + rng.range(0.1, 0.9)) * CELL;
      const key = rng.weighted(keys, weights);
      add(key, x, z, rng.range(0, Math.PI * 2), rng.range(0.75, 1.3), rng.range(0.7, 1), room);
    }
    const nd = room ? Math.round(Z.drains * rng.range(0.4, 1.2) * Math.min(1.5, open.length / 30)) : 0;
    for (let i = 0; i < nd; i++) {
      const q = rng.pick(open);
      const cx = q % W;
      const cz = Math.floor(q / W);
      const sides = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).filter(([ox, oz]) => cellAt(cx + ox, cz + oz) === C.Solid);
      if (!sides.length) continue;
      const [ox, oz] = rng.pick(sides);
      const along = rng.range(-0.8, 0.8);
      const x = (cx + 0.5) * CELL + ox * 1.05 + (oz !== 0 ? along : 0);
      const z = (cz + 0.5) * CELL + oz * 1.05 + (ox !== 0 ? along : 0);
      add('drain', x, z, (rng.int(0, 3) * Math.PI) / 2, rng.range(0.9, 1.1), 1, room);
    }
    if (room && rng.chance(Z.manholes)) {
      const inner = open.filter((q) => {
        const cx = q % W;
        const cz = Math.floor(q / W);
        return floor(cx + 1, cz) && floor(cx - 1, cz) && floor(cx, cz + 1) && floor(cx, cz - 1);
      });
      if (inner.length) {
        const q = rng.pick(inner);
        add('manhole', ((q % W) + 0.5) * CELL + rng.range(-0.6, 0.6), (Math.floor(q / W) + 0.5) * CELL + rng.range(-0.6, 0.6), rng.range(0, Math.PI * 2), 1, 1, room);
      }
    }
    if (Z.hazard > 0) {
      for (const q of r.cells) {
        if (plan.cell[q] !== C.Block) continue;
        const cx = q % W;
        const cz = Math.floor(q / W);
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          if (!floor(cx + ox, cz + oz) || !rng.chance(Z.hazard)) continue;
          const x = (cx + 0.5 + ox * 0.5) * CELL + ox * 0.22;
          const z = (cz + 0.5 + oz * 0.5) * CELL + oz * 0.22;
          add('hazard', x, z, ox !== 0 ? Math.PI / 2 : 0, CELL / DECAL_SIZE.hazard * 0.98, rng.range(0.8, 1), room);
        }
      }
    }
    if (Z.hazard > 0 && room) {
      for (const p of plan.props) {
        if (!p.box || p.wall || Math.max(p.box[0], p.box[1]) < 0.75) continue;
        if (Math.floor(p.x / CELL) < r.x || Math.floor(p.x / CELL) >= r.x + r.w || Math.floor(p.z / CELL) < r.z || Math.floor(p.z / CELL) >= r.z + r.h) continue;
        const [hw, hd, turn] = p.box;
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        for (const side of [-1, 1]) {
          if (!rng.chance(Z.hazard * 0.8)) continue;
          const long = hw >= hd;
          const off = (long ? hd : hw) + 0.22;
          const len = (long ? hw : hd) * 2;
          const x = p.x + (long ? -sn : c) * off * side;
          const z = p.z + (long ? c : sn) * off * side;
          if (!floor(Math.floor(x / CELL), Math.floor(z / CELL))) continue;
          add('hazard', x, z, long ? turn : turn + Math.PI / 2, Math.min(1.4, len / DECAL_SIZE.hazard), rng.range(0.8, 1), true);
        }
      }
    }
    if (!room && rng.chance(Z.arrows)) {
      let k = rng.int(0, 3);
      for (const q of open) {
        if (k++ % 4 !== 0) continue;
        const cx = q % W;
        const cz = Math.floor(q / W);
        const ew = floor(cx + 1, cz) || floor(cx - 1, cz);
        const dir = ew ? (floor(cx + 1, cz) ? Math.PI / 2 : -Math.PI / 2) : floor(cx, cz + 1) ? Math.PI : 0;
        add('arrow', (cx + 0.5) * CELL, (cz + 0.5) * CELL, dir, rng.range(0.9, 1.05), rng.range(0.6, 0.85), false);
      }
    }
    if (rng.chance(room ? 0.25 : 0.15) && Z.w.footprints) {
      const q = rng.pick(open);
      add('footprints', ((q % W) + 0.5) * CELL, (Math.floor(q / W) + 0.5) * CELL, rng.range(0, Math.PI * 2), rng.range(0.9, 1.1), rng.range(0.6, 0.85), room);
    }
  }
  for (const d of plan.doors) {
    if (!(d as { lift?: string }).lift) continue;
    for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (cellAt(d.cx + ox, d.cz + oz) !== C.Open) continue;
      const x = (d.cx + 0.5 + ox * 0.62) * CELL;
      const z = (d.cz + 0.5 + oz * 0.62) * CELL;
      add('hazard', x, z, ox !== 0 ? Math.PI / 2 : 0, CELL / DECAL_SIZE.hazard * 0.98, 1, false);
    }
  }
  return out;
}
