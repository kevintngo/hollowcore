import { C, CELL, DOOR_H, type Door, type FloorPlan, type PropSpot, type Room } from './types';

export interface RayHit {
  t: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  what: 'wall' | 'floor' | 'ceil' | 'block' | 'door' | 'prop' | 'none';
  prop?: number;
}

const EPS = 1e-6;

export class Level {
  readonly w: number;
  readonly h: number;
  readonly cell: Uint8Array;
  readonly ceil: Float32Array;
  readonly blockH: Float32Array;
  readonly region: Int16Array;
  readonly doors: Door[];
  readonly rooms: Room[];
  readonly doorAt: Int16Array;
  private propsAt = new Map<number, PropSpot[]>();
  cover = 0;
  readonly seen: Uint8Array;
  readonly navBlock: Uint8Array;
  private propId = new Map<PropSpot, number>();

  constructor(readonly plan: FloorPlan) {
    this.w = plan.w;
    this.h = plan.h;
    this.cell = plan.cell;
    this.ceil = plan.ceil;
    this.blockH = plan.blockH;
    this.region = plan.region;
    this.doors = plan.doors;
    this.rooms = plan.rooms;
    this.doorAt = new Int16Array(this.w * this.h).fill(-1);
    for (const d of plan.doors) this.doorAt[d.cz * this.w + d.cx] = d.id;
    this.seen = new Uint8Array(this.w * this.h);
    this.navBlock = new Uint8Array(this.w * this.h);
    plan.props.forEach((p, i) => this.propId.set(p, i));
    for (const p of plan.props) {
      if (p.solid <= 0) continue;
      const ext = p.box ? Math.hypot(p.box[0], p.box[1]) : p.solid;
      for (let cz = Math.floor((p.z - ext) / CELL); cz <= Math.floor((p.z + ext) / CELL); cz++) {
        for (let cx = Math.floor((p.x - ext) / CELL); cx <= Math.floor((p.x + ext) / CELL); cx++) {
          if (!this.inBounds(cx, cz)) continue;
          const q = this.idx(cx, cz);
          const list = this.propsAt.get(q) ?? [];
          list.push(p);
          this.propsAt.set(q, list);
        }
      }
      const area = p.box ? 4 * p.box[0] * p.box[1] : Math.PI * p.solid * p.solid;
      if (!p.wall && area >= 1.0) {
        const cx = Math.floor(p.x / CELL);
        const cz = Math.floor(p.z / CELL);
        if (this.inBounds(cx, cz)) this.navBlock[this.idx(cx, cz)] = 1;
      }
    }
  }

  removeProp(p: PropSpot) {
    for (const [q, list] of this.propsAt) {
      const i = list.indexOf(p);
      if (i < 0) continue;
      list.splice(i, 1);
      if (!list.length) this.propsAt.delete(q);
    }
    const cx = Math.floor(p.x / CELL);
    const cz = Math.floor(p.z / CELL);
    if (!this.inBounds(cx, cz)) return;
    const q = this.idx(cx, cz);
    let still = false;
    for (const o of this.propsAt.get(q) ?? []) {
      const area = o.box ? 4 * o.box[0] * o.box[1] : Math.PI * o.solid * o.solid;
      if (!o.wall && area >= 1.0 && Math.floor(o.x / CELL) === cx && Math.floor(o.z / CELL) === cz) still = true;
    }
    this.navBlock[q] = still ? 1 : 0;
  }

  idx(cx: number, cz: number) {
    return cz * this.w + cx;
  }
  idxAt(x: number, z: number) {
    return Math.floor(z / CELL) * this.w + Math.floor(x / CELL);
  }
  inBounds(cx: number, cz: number) {
    return cx >= 0 && cz >= 0 && cx < this.w && cz < this.h;
  }
  regionAt(x: number, z: number): number {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (!this.inBounds(cx, cz)) return -1;
    return this.region[this.idx(cx, cz)];
  }
  ceilAt(x: number, z: number): number {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (!this.inBounds(cx, cz)) return 3;
    return this.ceil[this.idx(cx, cz)];
  }
  walkable(cx: number, cz: number): boolean {
    if (!this.inBounds(cx, cz)) return false;
    const c = this.cell[this.idx(cx, cz)];
    return c === C.Open || c === C.Door;
  }
  doorPassable(d: Door) {
    return d.open > 0.82;
  }

  private blockRect(cx: number, cz: number, out: number[]): boolean {
    if (!this.inBounds(cx, cz)) {
      out[0] = cx * CELL;
      out[1] = cz * CELL;
      out[2] = cx * CELL + CELL;
      out[3] = cz * CELL + CELL;
      return true;
    }
    const q = this.idx(cx, cz);
    const c = this.cell[q];
    if (c === C.Solid || c === C.Block) {
      out[0] = cx * CELL;
      out[1] = cz * CELL;
      out[2] = cx * CELL + CELL;
      out[3] = cz * CELL + CELL;
      return true;
    }
    if (c === C.Door) {
      const d = this.doors[this.doorAt[q]];
      if (this.doorPassable(d)) return false;
      const mx = cx * CELL + CELL / 2;
      const mz = cz * CELL + CELL / 2;
      const th = 0.22;
      if (d.axis === 'x') {
        out[0] = cx * CELL;
        out[2] = cx * CELL + CELL;
        out[1] = mz - th;
        out[3] = mz + th;
      } else {
        out[1] = cz * CELL;
        out[3] = cz * CELL + CELL;
        out[0] = mx - th;
        out[2] = mx + th;
      }
      return true;
    }
    return false;
  }

  private rect = [0, 0, 0, 0];

  move(x: number, z: number, dx: number, dz: number, r: number, out: { x: number; z: number }, props = true) {
    const len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / (r * 0.8)));
    let px = x;
    let pz = z;
    for (let s = 0; s < steps; s++) {
      px += dx / steps;
      pz += dz / steps;
      for (let it = 0; it < 3; it++) {
        let pushed = false;
        const c0x = Math.floor((px - r) / CELL);
        const c1x = Math.floor((px + r) / CELL);
        const c0z = Math.floor((pz - r) / CELL);
        const c1z = Math.floor((pz + r) / CELL);
        for (let cz = c0z; cz <= c1z; cz++) {
          for (let cx = c0x; cx <= c1x; cx++) {
            if (this.blockRect(cx, cz, this.rect)) {
              const [x0, z0, x1, z1] = this.rect;
              const nx = Math.max(x0, Math.min(px, x1));
              const nz = Math.max(z0, Math.min(pz, z1));
              let ddx = px - nx;
              let ddz = pz - nz;
              const d2 = ddx * ddx + ddz * ddz;
              if (d2 < r * r) {
                if (d2 < EPS) {
                  const l = px - x0;
                  const rr = x1 - px;
                  const t = pz - z0;
                  const b = z1 - pz;
                  const m = Math.min(l, rr, t, b);
                  if (m === l) px = x0 - r;
                  else if (m === rr) px = x1 + r;
                  else if (m === t) pz = z0 - r;
                  else pz = z1 + r;
                } else {
                  const d = Math.sqrt(d2);
                  ddx /= d;
                  ddz /= d;
                  px = nx + ddx * r;
                  pz = nz + ddz * r;
                }
                pushed = true;
              }
            }
            if (props) {
              const list = this.inBounds(cx, cz) ? this.propsAt.get(this.idx(cx, cz)) : undefined;
              if (list) {
                for (const p of list) {
                  if (p.solid <= 0) continue;
                  if (p.box) {
                    const c0 = Math.cos(p.box[2]);
                    const s0 = Math.sin(p.box[2]);
                    const ux = px - p.x;
                    const uz = pz - p.z;
                    const lx = ux * c0 + uz * s0;
                    const lz = -ux * s0 + uz * c0;
                    const hx = p.box[0];
                    const hz = p.box[1];
                    const qx = Math.max(-hx, Math.min(lx, hx));
                    const qz = Math.max(-hz, Math.min(lz, hz));
                    let ex = lx - qx;
                    let ez = lz - qz;
                    const d2 = ex * ex + ez * ez;
                    if (d2 < r * r) {
                      let ox: number;
                      let oz: number;
                      if (d2 < EPS) {
                        const m = Math.min(hx - lx, lx + hx, hz - lz, lz + hz);
                        if (m === hx - lx) [ox, oz] = [hx + r, lz];
                        else if (m === lx + hx) [ox, oz] = [-hx - r, lz];
                        else if (m === hz - lz) [ox, oz] = [lx, hz + r];
                        else [ox, oz] = [lx, -hz - r];
                      } else {
                        const d = Math.sqrt(d2);
                        ex /= d;
                        ez /= d;
                        ox = qx + ex * r;
                        oz = qz + ez * r;
                      }
                      px = p.x + ox * c0 - oz * s0;
                      pz = p.z + ox * s0 + oz * c0;
                      pushed = true;
                    }
                    continue;
                  }
                  const ddx = px - p.x;
                  const ddz = pz - p.z;
                  const rr = r + p.solid;
                  const d2 = ddx * ddx + ddz * ddz;
                  if (d2 < rr * rr && d2 > EPS) {
                    const d = Math.sqrt(d2);
                    px = p.x + (ddx / d) * rr;
                    pz = p.z + (ddz / d) * rr;
                    pushed = true;
                  }
                }
              }
            }
          }
        }
        if (!pushed) break;
      }
    }
    out.x = px;
    out.z = pz;
  }

  bulletBlocked(x: number, y: number, z: number): boolean {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (!this.inBounds(cx, cz)) return true;
    const q = this.idx(cx, cz);
    const c = this.cell[q];
    if (c === C.Solid) return true;
    if (c === C.Block) return y < Math.max(this.blockH[q], this.cover);
    if (y > this.ceil[q]) return true;
    if (c === C.Door) {
      const d = this.doors[this.doorAt[q]];
      if (y > d.open * DOOR_H) {
        const m = d.axis === 'x' ? z - (cz * CELL + CELL / 2) : x - (cx * CELL + CELL / 2);
        if (Math.abs(m) < 0.2) return true;
      }
    }
    const list = this.propsAt.get(q);
    if (list) {
      for (const p of list) {
        if (y > Math.max(p.h, this.cover)) continue;
        if (p.box) {
          const ux = x - p.x;
          const uz = z - p.z;
          const c0 = Math.cos(p.box[2]);
          const s0 = Math.sin(p.box[2]);
          const lx = ux * c0 + uz * s0;
          const lz = -ux * s0 + uz * c0;
          if (Math.abs(lx) < p.box[0] && Math.abs(lz) < p.box[1]) return true;
        } else if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.solid * p.solid) return true;
      }
    }
    return false;
  }

  free(x: number, z: number, r: number): boolean {
    const c0x = Math.floor((x - r) / CELL);
    const c1x = Math.floor((x + r) / CELL);
    const c0z = Math.floor((z - r) / CELL);
    const c1z = Math.floor((z + r) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        if (this.blockRect(cx, cz, this.rect)) {
          const [x0, z0, x1, z1] = this.rect;
          const nx = Math.max(x0, Math.min(x, x1));
          const nz = Math.max(z0, Math.min(z, z1));
          if ((x - nx) ** 2 + (z - nz) ** 2 < r * r) return false;
        }
      }
    }
    return true;
  }

  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, hit: RayHit): RayHit {
    this.walkN = 0;
    this.rayGrid(ox, oy, oz, dx, dy, dz, maxT, hit);
    let best = hit.t;
    let found: PropSpot | null = null;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    const n = this.pn;
    for (let i = 0; i < this.walkN; i++) {
      const list = this.propsAt.get(this.walk[i]);
      if (!list) continue;
      for (const p of list) {
        const t = this.rayProp(p, ox, oy, oz, dx, dy, dz, best, n);
        if (t >= 0 && t < best) {
          best = t;
          found = p;
          nx = n[0];
          ny = n[1];
          nz = n[2];
        }
      }
    }
    hit.prop = undefined;
    if (found) {
      this.put(hit, ox, oy, oz, dx, dy, dz, best, nx, ny, nz, 'prop');
      hit.prop = this.propId.get(found);
    }
    return hit;
  }

  private walk = new Int32Array(300);
  private walkN = 0;
  private pn = [0, 0, 0];

  private rayProp(p: PropSpot, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, n: number[]): number {
    const h = Math.max(p.h, this.cover);
    const ux = ox - p.x;
    const uz = oz - p.z;
    if (p.box) {
      const c = Math.cos(p.box[2]);
      const s = Math.sin(p.box[2]);
      const o = [ux * c + uz * s, oy, -ux * s + uz * c];
      const d = [dx * c + dz * s, dy, -dx * s + dz * c];
      const lo = [-p.box[0], 0, -p.box[1]];
      const hi = [p.box[0], h, p.box[1]];
      let t0 = 0;
      let t1 = maxT;
      let axis = -1;
      let sign = 0;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]) < EPS) {
          if (o[k] < lo[k] || o[k] > hi[k]) return -1;
          continue;
        }
        let ta = (lo[k] - o[k]) / d[k];
        let tb = (hi[k] - o[k]) / d[k];
        let sg = -1;
        if (ta > tb) {
          const tmp = ta;
          ta = tb;
          tb = tmp;
          sg = 1;
        }
        if (ta > t0) {
          t0 = ta;
          axis = k;
          sign = sg;
        }
        if (tb < t1) t1 = tb;
        if (t0 > t1) return -1;
      }
      if (axis < 0) return -1;
      if (axis === 1) {
        n[0] = 0;
        n[1] = sign;
        n[2] = 0;
      } else {
        const lx = axis === 0 ? sign : 0;
        const lz = axis === 2 ? sign : 0;
        n[0] = lx * c - lz * s;
        n[1] = 0;
        n[2] = lx * s + lz * c;
      }
      return t0;
    }
    const R = p.solid;
    const cc = ux * ux + uz * uz - R * R;
    if (cc < 0) return -1;
    let best = -1;
    const a = dx * dx + dz * dz;
    if (a > EPS) {
      const b = 2 * (ux * dx + uz * dz);
      const disc = b * b - 4 * a * cc;
      if (disc >= 0) {
        const t = (-b - Math.sqrt(disc)) / (2 * a);
        const y = oy + dy * t;
        if (t >= 0 && t < maxT && y >= 0 && y <= h) {
          best = t;
          n[0] = (ux + dx * t) / R;
          n[1] = 0;
          n[2] = (uz + dz * t) / R;
        }
      }
    }
    if (dy < -EPS && oy > h) {
      const t = (h - oy) / dy;
      const x = ux + dx * t;
      const z = uz + dz * t;
      if (t < maxT && (best < 0 || t < best) && x * x + z * z <= R * R) {
        best = t;
        n[0] = 0;
        n[1] = 1;
        n[2] = 0;
      }
    }
    return best;
  }

  private rayGrid(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, hit: RayHit): RayHit {
    hit.what = 'none';
    hit.t = maxT;
    let cx = Math.floor(ox / CELL);
    let cz = Math.floor(oz / CELL);
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) < EPS ? Infinity : CELL / Math.abs(dx);
    const tdz = Math.abs(dz) < EPS ? Infinity : CELL / Math.abs(dz);
    let tmx = Math.abs(dx) < EPS ? Infinity : ((dx > 0 ? (cx + 1) * CELL - ox : ox - cx * CELL) / Math.abs(dx));
    let tmz = Math.abs(dz) < EPS ? Infinity : ((dz > 0 ? (cz + 1) * CELL - oz : oz - cz * CELL) / Math.abs(dz));
    let t = 0;
    let side = -1;
    for (let guard = 0; guard < 256; guard++) {
      const tNext = Math.min(tmx, tmz, maxT);
      if (!this.inBounds(cx, cz)) {
        return this.finish(hit, ox, oy, oz, dx, dy, dz, t, side, stepX, stepZ, 'wall');
      }
      const q = this.idx(cx, cz);
      if (this.walkN < this.walk.length) this.walk[this.walkN++] = q;
      const c = this.cell[q];
      if (c === C.Solid) return this.finish(hit, ox, oy, oz, dx, dy, dz, t, side, stepX, stepZ, 'wall');
      const ceil = c === C.Block ? Math.max(this.blockH[q], this.cover) : this.ceil[q];
      if (c === C.Block) {
        const yIn = oy + dy * t;
        if (yIn <= ceil) return this.finish(hit, ox, oy, oz, dx, dy, dz, t, side, stepX, stepZ, 'block');
        if (dy < 0) {
          const tTop = (ceil - oy) / dy;
          if (tTop < tNext) {
            this.put(hit, ox, oy, oz, dx, dy, dz, tTop, 0, 1, 0, 'block');
            return hit;
          }
        }
      } else {
        if (dy > 0) {
          const tc = (ceil - oy) / dy;
          if (tc >= t && tc < tNext) {
            this.put(hit, ox, oy, oz, dx, dy, dz, tc, 0, -1, 0, 'ceil');
            return hit;
          }
        } else if (dy < 0) {
          const tf = -oy / dy;
          if (tf >= t && tf < tNext) {
            this.put(hit, ox, oy, oz, dx, dy, dz, tf, 0, 1, 0, 'floor');
            return hit;
          }
        }
        if (c === C.Door) {
          const d = this.doors[this.doorAt[q]];
          let tp: number;
          let nx = 0;
          let nz = 0;
          if (d.axis === 'x') {
            const pz = cz * CELL + CELL / 2;
            tp = Math.abs(dz) < EPS ? -1 : (pz - oz) / dz;
            nz = dz > 0 ? -1 : 1;
          } else {
            const px = cx * CELL + CELL / 2;
            tp = Math.abs(dx) < EPS ? -1 : (px - ox) / dx;
            nx = dx > 0 ? -1 : 1;
          }
          if (tp >= t && tp < tNext) {
            const y = oy + dy * tp;
            const bottom = d.open * DOOR_H;
            if (y > bottom && y < DOOR_H) {
              this.put(hit, ox, oy, oz, dx, dy, dz, tp, nx, 0, nz, 'door');
              return hit;
            }
          }
        }
      }
      if (tNext >= maxT) break;
      t = tNext;
      if (tmx < tmz) {
        cx += stepX;
        tmx += tdx;
        side = 0;
      } else {
        cz += stepZ;
        tmz += tdz;
        side = 1;
      }
      if (this.inBounds(cx, cz)) {
        const nq = this.idx(cx, cz);
        const nc = this.cell[nq];
        if (nc === C.Open || nc === C.Door) {
          const y = oy + dy * t;
          if (y > this.ceil[nq]) return this.finish(hit, ox, oy, oz, dx, dy, dz, t, side, stepX, stepZ, 'wall');
        }
      }
    }
    hit.t = maxT;
    hit.what = 'none';
    hit.x = ox + dx * maxT;
    hit.y = oy + dy * maxT;
    hit.z = oz + dz * maxT;
    return hit;
  }

  private finish(hit: RayHit, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t: number, side: number, sx: number, sz: number, what: RayHit['what']) {
    const nx = side === 0 ? -sx : 0;
    const nz = side === 1 ? -sz : 0;
    this.put(hit, ox, oy, oz, dx, dy, dz, t, nx, 0, nz, what);
    return hit;
  }

  private put(hit: RayHit, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, t: number, nx: number, ny: number, nz: number, what: RayHit['what']) {
    hit.t = t;
    hit.x = ox + dx * t;
    hit.y = oy + dy * t;
    hit.z = oz + dz * t;
    hit.nx = nx;
    hit.ny = ny;
    hit.nz = nz;
    hit.what = what;
  }

  private tmpHit: RayHit = { t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, what: 'none' };

  los(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return true;
    const h = this.ray(ax, ay, az, dx / len, dy / len, dz / len, len, this.tmpHit);
    return h.what === 'none';
  }

  doorNear(x: number, z: number, r: number): Door[] {
    const out: Door[] = [];
    for (const d of this.doors) {
      const mx = d.cx * CELL + CELL / 2;
      const mz = d.cz * CELL + CELL / 2;
      if (Math.abs(mx - x) < r + CELL / 2 && Math.abs(mz - z) < r + CELL / 2) out.push(d);
    }
    return out;
  }
}
