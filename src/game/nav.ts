import { C, CELL } from '../world/types';
import type { Level } from '../world/level';

export class FlowField {
  readonly dist: Int16Array;
  private queue: Int32Array;
  private cx = -1;
  private cz = -1;
  private stamp = -1;

  constructor(private level: Level) {
    this.dist = new Int16Array(level.w * level.h).fill(-1);
    this.queue = new Int32Array(level.w * level.h);
  }

  update(px: number, pz: number, doorStamp: number) {
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    if (cx === this.cx && cz === this.cz && doorStamp === this.stamp) return;
    this.cx = cx;
    this.cz = cz;
    this.stamp = doorStamp;
    const { w, h, cell, doors, doorAt, navBlock } = this.level;
    const dist = this.dist;
    dist.fill(-1);
    if (cx < 0 || cz < 0 || cx >= w || cz >= h) return;
    const q0 = cz * w + cx;
    dist[q0] = 0;
    const Q = this.queue;
    let head = 0;
    let tail = 0;
    Q[tail++] = q0;
    while (head < tail) {
      const q = Q[head++];
      const x = q % w;
      const z = (q - x) / w;
      const d = dist[q] + 1;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const nz = z + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const nq = nz * w + nx;
        if (dist[nq] !== -1) continue;
        const c = cell[nq];
        if (c === C.Open) {
          if (navBlock[nq]) continue;
          dist[nq] = d;
          Q[tail++] = nq;
        } else if (c === C.Door) {
          const dr = doors[doorAt[nq]];
          if (dr.locked) continue;
          dist[nq] = d;
          Q[tail++] = nq;
        }
      }
    }
  }

  next(x: number, z: number, out: { x: number; z: number }): boolean {
    const { w, h } = this.level;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (cx < 0 || cz < 0 || cx >= w || cz >= h) return false;
    const here = this.dist[cz * w + cx];
    let best = here < 0 ? 32767 : here;
    let bx = -1;
    let bz = -1;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const d = this.dist[nz * w + nx];
        if (d < 0) continue;
        if (dx && dz && (this.dist[cz * w + nx] < 0 || this.dist[nz * w + cx] < 0)) continue;
        const score = d + (dx && dz ? 0.4 : 0);
        if (score < best) {
          best = score;
          bx = nx;
          bz = nz;
        }
      }
    }
    if (bx < 0) return false;
    out.x = (bx + 0.5) * CELL;
    out.z = (bz + 0.5) * CELL;
    return true;
  }

  at(x: number, z: number): number {
    const { w, h } = this.level;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (cx < 0 || cz < 0 || cx >= w || cz >= h) return -1;
    return this.dist[cz * w + cx];
  }
}
