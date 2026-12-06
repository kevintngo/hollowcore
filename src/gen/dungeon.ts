import { Rng, hashSeed } from '../core/rng';
import { isBossFloor, themeFor, type RoomStyle, type Theme } from '../data/themes';
import { propFoot, propKit, propLight, type Foot } from '../world/props';
import {
  C,
  CELL,
  CORRIDOR_H,
  type Decal,
  type Door,
  type EnemyKind,
  type Fixture,
  type FloorPlan,
  type Light,
  type PickupKind,
  type PickupSpot,
  type PropSpot,
  type Room,
  type Spawn,
} from '../world/types';

const W = 64;
const H = 64;

const COST: Record<EnemyKind, number> = { skitter: 1, kite: 1.5, warden: 2, doll: 3, spindle: 3.5, ox: 6, matriarch: 99, sentry: 2.5, bulwark: 4, mortar: 3.5, gnat: 2.5, lancer: 3, tick: 1.5, ram: 4, auger: 3.5, brood: 6.5 };

export const SIGN_LIGHT: Record<string, [number, number, number] | null> = {
  neon_ramen: [1.0, 0.5, 0.18],
  neon_tea: [1.0, 0.25, 0.62],
  neon_night: [1.0, 0.45, 0.15],
  neon_pharm: [0.25, 0.95, 0.75],
  neon_game: [1.0, 0.3, 0.7],
  screen_ad: [0.5, 0.8, 1.0],
  screen_code: [0.35, 1.0, 0.55],
  screen_map: [0.35, 1.0, 0.6],
  screen_core: [1.0, 0.3, 0.6],
  banner_a: null,
  banner_b: null,
  poster_a: null,
  poster_b: null,
  stencil: null,
  hazard: null,
  transit_name: [0.45, 0.65, 1.0],
  transit_exit: [0.3, 1.0, 0.5],
  transit_map: null,
  transit_platform: null,
  hydro_tank: null,
  hydro_grow: [0.35, 0.9, 0.45],
  lab_bio: null,
  lab_clean: null,
  lab_screen: [0.5, 0.88, 1.0],
};

const SIGN_SIZE: Record<string, [number, number, number]> = {
  neon_ramen: [2.2, 1.1, 3.2],
  neon_tea: [1.0, 1.9, 3.0],
  neon_night: [1.0, 1.9, 3.1],
  neon_pharm: [1.0, 1.6, 2.9],
  neon_game: [1.0, 1.6, 2.8],
  screen_ad: [2.0, 1.2, 2.6],
  screen_code: [1.4, 1.0, 1.9],
  screen_map: [1.6, 1.1, 2.0],
  screen_core: [1.8, 1.2, 2.6],
  banner_a: [1.1, 2.6, 3.2],
  banner_b: [1.1, 2.6, 3.2],
  poster_a: [1.0, 1.4, 1.7],
  poster_b: [1.0, 1.4, 1.7],
  stencil: [1.8, 1.4, 2.1],
  hazard: [2.4, 0.6, 1.0],
  transit_name: [3.0, 1.0, 2.9],
  transit_exit: [1.4, 0.7, 2.7],
  transit_map: [1.6, 1.1, 1.7],
  transit_platform: [1.5, 1.0, 2.9],
  hydro_tank: [1.2, 0.8, 1.6],
  hydro_grow: [1.4, 0.9, 1.6],
  lab_bio: [0.9, 1.17, 1.8],
  lab_clean: [1.6, 0.8, 2.3],
  lab_screen: [1.5, 1.03, 1.9],
};

interface Edge {
  a: number;
  b: number;
}

export function generateFloor(seed: number, depth: number): FloorPlan {
  for (let attempt = 0; attempt < 8; attempt++) {
    const plan = tryFloor(hashSeed(seed, depth, attempt), seed, depth);
    if (plan) return plan;
  }
  throw new Error('could not build a floor');
}

function tryFloor(s: number, seed: number, depth: number): FloorPlan | null {
  const rng = new Rng(s);
  const theme = themeFor(depth, seed);
  const boss = isBossFloor(depth);
  const cell = new Uint8Array(W * H);
  const region = new Int16Array(W * H).fill(-1);
  const ceil = new Float32Array(W * H).fill(CORRIDOR_H);
  const blockH = new Float32Array(W * H);
  const floorTex = new Uint8Array(W * H);
  const water = new Uint8Array(W * H);
  const idx = (x: number, z: number) => z * W + x;
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H;

  const rooms: Room[] = [];
  const target = Math.min(13, 7 + Math.ceil(depth * 0.8));
  const span = Math.min(60, 28 + target * 2.6);
  const lo = Math.floor((W - span) / 2);
  const hi = Math.floor((W + span) / 2);
  const fits = (x: number, z: number, w: number, h: number) => {
    if (x < 2 || z < 2 || x + w > W - 2 || z + h > H - 2) return false;
    for (const r of rooms) {
      if (x < r.x + r.w + 3 && x + w + 3 > r.x && z < r.z + r.h + 3 && z + h + 3 > r.z) return false;
    }
    return true;
  };
  const addRoom = (x: number, z: number, w: number, h: number, kind: Room['kind']) => {
    const r: Room = { id: rooms.length, kind, x, z, w, h, ceil: CORRIDOR_H, style: 0, doors: [], waves: [], state: 'idle', seen: false, cells: [], cx: (x + w / 2) * CELL, cz: (z + h / 2) * CELL };
    rooms.push(r);
    return r;
  };
  if (boss) {
    const bw = rng.int(14, 16);
    const bh = rng.int(14, 16);
    const side = rng.int(0, 3);
    const bx = side === 0 ? lo : side === 1 ? hi - bw : rng.int(lo, hi - bw);
    const bz = side === 2 ? lo : side === 3 ? hi - bh : rng.int(lo, hi - bh);
    addRoom(Math.max(2, bx), Math.max(2, bz), bw, bh, 'boss');
  }
  for (let tries = 0; tries < 900 && rooms.length < target; tries++) {
    const r = rng.next();
    let w: number;
    let h: number;
    if (r < 0.38) {
      w = rng.int(4, 6);
      h = rng.int(4, 6);
    } else if (r < 0.85) {
      w = rng.int(6, 9);
      h = rng.int(5, 9);
    } else {
      w = rng.int(9, 12);
      h = rng.int(8, 11);
    }
    if (rng.chance(0.5)) [w, h] = [h, w];
    const x = rng.int(lo, Math.max(lo, hi - w));
    const z = rng.int(lo, Math.max(lo, hi - h));
    if (fits(x, z, w, h)) addRoom(x, z, w, h, 'combat');
  }
  if (rooms.length < 6) return null;
  for (const r of rooms) {
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        cell[idx(x, z)] = C.Open;
        region[idx(x, z)] = r.id;
      }
    }
  }
  const nearRoom = new Int16Array(W * H).fill(-1);
  for (const r of rooms) {
    for (let z = r.z - 1; z <= r.z + r.h; z++) {
      for (let x = r.x - 1; x <= r.x + r.w; x++) {
        if (inside(x, z)) nearRoom[idx(x, z)] = r.id;
      }
    }
  }

  const n = rooms.length;
  const cx = (r: Room) => r.x + r.w / 2;
  const cz = (r: Room) => r.z + r.h / 2;
  const d = (a: Room, b: Room) => Math.hypot(cx(a) - cx(b), cz(a) - cz(b));
  const inTree = new Array(n).fill(false);
  inTree[0] = true;
  const edges: Edge[] = [];
  for (let k = 1; k < n; k++) {
    let best = Infinity;
    let ba = -1;
    let bb = -1;
    for (let a = 0; a < n; a++) {
      if (!inTree[a]) continue;
      for (let b = 0; b < n; b++) {
        if (inTree[b]) continue;
        const dd = d(rooms[a], rooms[b]);
        if (dd < best) {
          best = dd;
          ba = a;
          bb = b;
        }
      }
    }
    inTree[bb] = true;
    edges.push({ a: ba, b: bb });
  }
  const extras = Math.floor(n / 3);
  let added = 0;
  for (let a = 0; a < n && added < extras; a++) {
    const near = rooms
      .map((r, i) => ({ i, dd: d(rooms[a], r) }))
      .filter((o) => o.i !== a && !edges.some((e) => (e.a === a && e.b === o.i) || (e.b === a && e.a === o.i)))
      .sort((p, q) => p.dd - q.dd);
    if (near.length && near[0].dd < 24 && rng.chance(0.4)) {
      if (rooms[a].kind === 'boss' || rooms[near[0].i].kind === 'boss') continue;
      edges.push({ a, b: near[0].i });
      added++;
    }
  }

  const doors: Door[] = [];
  const doorAt = new Map<number, number>();
  const corridorRooms: Room[] = [];

  const pickDoor = (r: Room, toward: Room): [number, number] | null => {
    const dx = cx(toward) - cx(r);
    const dz = cz(toward) - cz(r);
    const sides: number[] = Math.abs(dx) >= Math.abs(dz) ? [dx > 0 ? 0 : 1, dz > 0 ? 2 : 3] : [dz > 0 ? 2 : 3, dx > 0 ? 0 : 1];
    for (const side of sides) {
      for (const di of r.doors) {
        const dr = doors[di];
        const s = dr.cx >= r.x + r.w ? 0 : dr.cx < r.x ? 1 : dr.cz >= r.z + r.h ? 2 : 3;
        if (s === side && rng.chance(0.6)) return [dr.cx, dr.cz];
      }
      for (let t = 0; t < 12; t++) {
        let x: number;
        let z: number;
        if (side < 2) {
          x = side === 0 ? r.x + r.w : r.x - 1;
          z = r.h > 2 ? rng.int(r.z + 1, r.z + r.h - 2) : r.z;
        } else {
          z = side === 2 ? r.z + r.h : r.z - 1;
          x = r.w > 2 ? rng.int(r.x + 1, r.x + r.w - 2) : r.x;
        }
        if (!inside(x, z) || x < 1 || z < 1 || x > W - 2 || z > H - 2) continue;
        let ok = true;
        for (let oz = -1; oz <= 1 && ok; oz++) {
          for (let ox = -1; ox <= 1 && ok; ox++) {
            const q = idx(x + ox, z + oz);
            if (region[q] >= 0 && region[q] !== r.id && rooms[region[q]].kind !== 'corridor') ok = false;
            if (cell[q] === C.Door && (ox !== 0 || oz !== 0)) ok = false;
          }
        }
        const ox = side === 0 ? 1 : side === 1 ? -1 : 0;
        const oz = side === 2 ? 1 : side === 3 ? -1 : 0;
        const out = idx(x + ox, z + oz);
        if (nearRoom[out] >= 0 && nearRoom[out] !== r.id) ok = false;
        if (ok) return [x, z];
      }
    }
    return null;
  };

  const carve = (a: Room, b: Room): boolean => {
    const da = pickDoor(a, b);
    const db = pickDoor(b, a);
    if (!da || !db) return false;
    const path = astar(da, db);
    if (!path) return false;
    let corr: Room | null = null;
    for (const q of path) {
      if (cell[q] === C.Open && region[q] >= 0 && rooms[region[q]].kind === 'corridor') continue;
      if (cell[q] === C.Door) continue;
      if (!corr) {
        corr = addRoom(q % W, Math.floor(q / W), 1, 1, 'corridor');
        corridorRooms.push(corr);
      }
      cell[q] = C.Open;
      region[q] = corr.id;
      ceil[q] = CORRIDOR_H;
    }
    for (const [door, room] of [[da, a], [db, b]] as const) {
      const q = idx(door[0], door[1]);
      if (doorAt.has(q)) {
        if (!room.doors.includes(doorAt.get(q)!)) room.doors.push(doorAt.get(q)!);
        continue;
      }
      const vertical = door[0] >= room.x && door[0] < room.x + room.w;
      const dr: Door = { id: doors.length, cx: door[0], cz: door[1], axis: vertical ? 'x' : 'z', rooms: [room.id], open: 0, locked: false, idle: 0 };
      doors.push(dr);
      doorAt.set(q, dr.id);
      room.doors.push(dr.id);
      cell[q] = C.Door;
      ceil[q] = CORRIDOR_H;
      if (region[q] < 0 && corr) region[q] = corr.id;
    }
    return true;
  };

  const astar = (from: [number, number], to: [number, number]): number[] | null => {
    const start = idx(from[0], from[1]);
    const goal = idx(to[0], to[1]);
    const N = W * H * 4;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = new Heap();
    const DX = [1, -1, 0, 0];
    const DZ = [0, 0, 1, -1];
    const hx = to[0];
    const hz = to[1];
    for (let dir = 0; dir < 4; dir++) {
      g[start * 4 + dir] = 0;
      heap.push(start * 4 + dir, 0);
    }
    while (heap.size) {
      const s = heap.pop();
      if (closed[s]) continue;
      closed[s] = 1;
      const q = s >> 2;
      const dir = s & 3;
      if (q === goal) {
        const path: number[] = [];
        let k = s;
        while (k >= 0) {
          path.push(k >> 2);
          k = came[k];
        }
        return path.reverse();
      }
      const x = q % W;
      const z = (q - x) / W;
      for (let nd = 0; nd < 4; nd++) {
        const nx = x + DX[nd];
        const nz = z + DZ[nd];
        if (nx < 1 || nz < 1 || nx > W - 2 || nz > H - 2) continue;
        const nq = idx(nx, nz);
        let c: number;
        if (nq === goal) c = 1;
        else if (cell[nq] === C.Door) continue;
        else if (region[nq] >= 0 && rooms[region[nq]].kind !== 'corridor') continue;
        else if (nearRoom[nq] >= 0) continue;
        else if (cell[nq] === C.Open) c = 0.35;
        else c = 1;
        if (nd !== dir && q !== start) c += 0.7;
        const ns = nq * 4 + nd;
        const ng = g[s] + c;
        if (ng < g[ns]) {
          g[ns] = ng;
          came[ns] = s;
          heap.push(ns, ng + (Math.abs(nx - hx) + Math.abs(nz - hz)) * 0.35);
        }
      }
    }
    return null;
  };

  const carved: Edge[] = [];
  for (const e of edges) {
    if (carve(rooms[e.a], rooms[e.b])) carved.push(e);
    else if (edges.indexOf(e) < n - 1) return null;
  }
  for (const dr of doors) {
    if (region[idx(dr.cx, dr.cz)] < 0) return null;
  }

  const adj: number[][] = rooms.map(() => []);
  for (const e of carved) {
    adj[e.a].push(e.b);
    adj[e.b].push(e.a);
  }
  const bfs = (from: number) => {
    const dist = new Array(n).fill(Infinity);
    dist[from] = 0;
    const qu = [from];
    while (qu.length) {
      const a = qu.shift()!;
      for (const b of adj[a]) {
        if (dist[b] === Infinity) {
          dist[b] = dist[a] + 1;
          qu.push(b);
        }
      }
    }
    return dist;
  };
  const real = rooms.filter((r) => r.kind !== 'corridor');
  let startRoom: Room;
  let exitRoom: Room;
  if (boss) {
    exitRoom = rooms[0];
    const dist = bfs(0);
    const cands = real.filter((r) => r.id !== 0 && r.w * r.h <= 64);
    cands.sort((p, q) => dist[q.id] - dist[p.id] || d(q, exitRoom) - d(p, exitRoom));
    startRoom = cands[0] ?? real[1];
  } else {
    const leaves = real.filter((r) => adj[r.id].length === 1 && r.w * r.h <= 64);
    const pool = leaves.length ? leaves : real;
    let best = -1;
    startRoom = pool[0];
    for (const r of pool) {
      const dist = bfs(r.id);
      const far = Math.max(...real.map((o) => (dist[o.id] === Infinity ? 0 : dist[o.id] * 100 + d(r, o))));
      if (far > best) {
        best = far;
        startRoom = r;
      }
    }
    const dist = bfs(startRoom.id);
    exitRoom = real.filter((r) => r !== startRoom).sort((p, q) => dist[q.id] * 100 + d(q, startRoom) - (dist[p.id] * 100 + d(p, startRoom)))[0];
    exitRoom.kind = 'exit';
  }
  startRoom.kind = 'start';
  const leaves = real.filter((r) => r.kind === 'combat' && adj[r.id].length === 1);
  rng.shuffle(leaves);
  for (const r of leaves.slice(0, depth <= 2 ? 2 : 1)) {
    if (r.w * r.h <= 49) r.kind = 'loot';
  }
  for (const r of real) {
    if (r.kind === 'combat' && r.w >= 9 && r.h >= 8) r.kind = 'hall';
  }

  const lights: Light[] = [];
  const fixtures: Fixture[] = [];
  const decals: Decal[] = [];
  const props: PropSpot[] = [];
  const pickups: PickupSpot[] = [];
  const taken = new Uint8Array(W * H);

  for (const r of real) {
    const minSide = Math.min(r.w, r.h);
    const styles = theme.styles.filter((s) => s.minSize <= minSide);
    r.style = theme.styles.indexOf(styles.length ? rng.pick(styles) : theme.styles[0]);
    if (r.kind === 'boss') r.style = 0;
    const st = theme.styles[r.style];
    const area = r.w * r.h;
    const [c0, c1] = theme.ceil;
    r.ceil = r.kind === 'boss' ? c1 + 3 : Math.min(c1, c0 + (c1 - c0) * Math.min(1, area / 90) + rng.range(-0.4, 0.6));
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const q = idx(x, z);
        ceil[q] = r.ceil;
        floorTex[q] = st.floor;
        if (st.water) water[q] = 1;
      }
    }
    if (r.kind !== 'start' && r.kind !== 'loot') furnish(r, st);
  }

  function doorInside(r: Room): number[] {
    const out: number[] = [];
    for (const di of r.doors) {
      const dr = doors[di];
      const x = Math.min(r.x + r.w - 1, Math.max(r.x, dr.cx));
      const z = Math.min(r.z + r.h - 1, Math.max(r.z, dr.cz));
      out.push(idx(x, z));
    }
    return out;
  }

  function reachableOk(r: Room): boolean {
    const ins = doorInside(r);
    if (!ins.length) return true;
    const seen = new Uint8Array(W * H);
    const qu = [ins[0]];
    seen[ins[0]] = 1;
    while (qu.length) {
      const q = qu.pop()!;
      const x = q % W;
      const z = (q - x) / W;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ox;
        const nz = z + oz;
        if (nx < r.x || nz < r.z || nx >= r.x + r.w || nz >= r.z + r.h) continue;
        const nq = idx(nx, nz);
        if (!seen[nq] && cell[nq] === C.Open) {
          seen[nq] = 1;
          qu.push(nq);
        }
      }
    }
    for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) if (cell[idx(x, z)] === C.Open && !seen[idx(x, z)]) return false;
    return true;
  }

  function shape(r: Room) {
    const keep = new Set<number>();
    for (const q of doorInside(r)) {
      const x = q % W;
      const z = (q - x) / W;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) keep.add(idx(x + dx, z + dz));
    }
    const cutq: number[] = [];
    const cut = (x: number, z: number) => {
      if (x < r.x || z < r.z || x >= r.x + r.w || z >= r.z + r.h) return;
      const q = idx(x, z);
      if (keep.has(q) || cell[q] !== C.Open) return;
      cell[q] = C.Solid;
      region[q] = -1;
      cutq.push(q);
    };
    const big = r.w >= 9 && r.h >= 9;
    const kind = rng.weighted(['box', 'L', 'T', 'chamfer', 'court', 'pilasters'] as const, [2.4, 1.5, 0.9, 1.4, big ? 1.1 : 0, 1.2]);
    if (kind === 'L') {
      const cw = Math.max(2, Math.floor(r.w * rng.range(0.34, 0.5)));
      const ch = Math.max(2, Math.floor(r.h * rng.range(0.34, 0.5)));
      const right = rng.chance(0.5);
      const down = rng.chance(0.5);
      const x0 = right ? r.x + r.w - cw : r.x;
      const z0 = down ? r.z + r.h - ch : r.z;
      for (let z = z0; z < z0 + ch; z++) for (let x = x0; x < x0 + cw; x++) cut(x, z);
    } else if (kind === 'T') {
      const alongX = rng.chance(0.5);
      const far = rng.chance(0.5);
      const L = alongX ? r.w : r.h;
      const a = Math.max(1, Math.floor(L / 3));
      const d = Math.max(2, Math.floor((alongX ? r.h : r.w) * rng.range(0.3, 0.42)));
      for (let i = 0; i < L; i++) {
        if (i >= a && i < L - a) continue;
        for (let j = 0; j < d; j++) {
          const e = far ? (alongX ? r.h : r.w) - 1 - j : j;
          if (alongX) cut(r.x + i, r.z + e);
          else cut(r.x + e, r.z + i);
        }
      }
    } else if (kind === 'chamfer') {
      const k = Math.min(r.w, r.h) >= 8 ? 2 : 1;
      for (let j = 0; j < k; j++) {
        for (let i = 0; i < k - j; i++) {
          cut(r.x + i, r.z + j);
          cut(r.x + r.w - 1 - i, r.z + j);
          cut(r.x + i, r.z + r.h - 1 - j);
          cut(r.x + r.w - 1 - i, r.z + r.h - 1 - j);
        }
      }
    } else if (kind === 'court') {
      const iw = Math.max(2, Math.min(4, Math.round(r.w * 0.3)));
      const ih = Math.max(2, Math.min(4, Math.round(r.h * 0.3)));
      const x0 = r.x + Math.floor((r.w - iw) / 2);
      const z0 = r.z + Math.floor((r.h - ih) / 2);
      for (let z = z0; z < z0 + ih; z++) for (let x = x0; x < x0 + iw; x++) cut(x, z);
    } else if (kind === 'pilasters') {
      const step = rng.chance(0.5) ? 3 : 4;
      const o = rng.int(1, 2);
      for (let x = r.x + o; x < r.x + r.w - 1; x += step) {
        cut(x, r.z);
        cut(x, r.z + r.h - 1);
      }
      for (let z = r.z + o; z < r.z + r.h - 1; z += step) {
        cut(r.x, z);
        cut(r.x + r.w - 1, z);
      }
    }
    if (cutq.length && !reachableOk(r)) {
      for (const q of cutq) {
        cell[q] = C.Open;
        region[q] = r.id;
      }
      return;
    }
    const mx = r.x + r.w / 2 - 0.5;
    const mz = r.z + r.h / 2 - 0.5;
    let best = -1;
    let bd = Infinity;
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (cell[idx(x, z)] !== C.Open) continue;
        const dd = (x - mx) * (x - mx) + (z - mz) * (z - mz);
        if (dd < bd) {
          bd = dd;
          best = idx(x, z);
        }
      }
    }
    if (best >= 0) {
      r.cx = ((best % W) + 0.5) * CELL;
      r.cz = (Math.floor(best / W) + 0.5) * CELL;
    }
  }

  function furnish(r: Room, st: RoomStyle) {
    if (r.kind === 'combat' || r.kind === 'hall') shape(r);
    const placed: number[] = [];
    const put = (x: number, z: number, kind: number, h: number) => {
      const q = idx(x, z);
      if (cell[q] !== C.Open) return;
      cell[q] = kind;
      if (kind === C.Block) blockH[q] = h;
      placed.push(q);
    };
    const inset = 2;
    if (st.pillars && Math.min(r.w, r.h) >= 7) {
      const sp = rng.chance(0.5) ? 3 : 4;
      for (let z = r.z + inset; z < r.z + r.h - inset; z += sp) {
        for (let x = r.x + inset; x < r.x + r.w - inset; x += sp) {
          if (rng.chance(r.kind === 'boss' ? 0.55 : 0.8)) put(x, z, C.Solid, 0);
        }
      }
    }
    if (st.blocks && Math.min(r.w, r.h) >= 6) {
      const [h0, h1] = st.blockH ?? [1, 1.2];
      if (st.blocks === 'rows') {
        const alongX = r.w >= r.h;
        const L1 = alongX ? r.w : r.h;
        const L2 = alongX ? r.h : r.w;
        const hh = rng.range(h0, h1);
        for (let b = inset; b < L2 - inset; b += 3) {
          for (let a = inset; a < L1 - inset; a++) {
            if ((a - inset) % 5 === 4) continue;
            const x = alongX ? r.x + a : r.x + b;
            const z = alongX ? r.z + b : r.z + a;
            put(x, z, C.Block, hh);
          }
        }
      } else if (st.blocks === 'islands') {
        const count = Math.floor((r.w * r.h) / 22);
        for (let i = 0; i < count; i++) {
          const w = rng.int(1, 2);
          const h = rng.int(1, 2);
          const x = rng.int(r.x + inset, r.x + r.w - inset - w);
          const z = rng.int(r.z + inset, r.z + r.h - inset - h);
          let free = true;
          for (let zz = z - 1; zz <= z + h && free; zz++) for (let xx = x - 1; xx <= x + w && free; xx++) if (cell[idx(xx, zz)] !== C.Open) free = false;
          if (!free) continue;
          const hh = rng.range(h0, h1);
          for (let zz = z; zz < z + h; zz++) for (let xx = x; xx < x + w; xx++) put(xx, zz, C.Block, hh);
        }
      } else if (st.blocks === 'ring') {
        const x0 = r.x + inset;
        const z0 = r.z + inset;
        const x1 = r.x + r.w - inset - 1;
        const z1 = r.z + r.h - inset - 1;
        const hh = rng.range(h0, h1);
        for (let x = x0; x <= x1; x++) {
          if ((x - x0) % 4 !== 2) {
            put(x, z0, C.Block, hh);
            put(x, z1, C.Block, hh);
          }
        }
        for (let z = z0 + 1; z < z1; z++) {
          if ((z - z0) % 4 !== 2) {
            put(x0, z, C.Block, hh);
            put(x1, z, C.Block, hh);
          }
        }
      }
    }
    if (!reachableOk(r)) {
      for (const q of placed) {
        cell[q] = C.Open;
        blockH[q] = 0;
      }
    }
  }

  for (let q = 0; q < W * H; q++) {
    if (region[q] >= 0 && (cell[q] === C.Open || cell[q] === C.Door)) rooms[region[q]].cells.push(q);
  }
  for (const c of corridorRooms) {
    let x0 = W;
    let z0 = H;
    let x1 = 0;
    let z1 = 0;
    for (const q of c.cells) {
      const x = q % W;
      const z = (q - x) / W;
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    Object.assign(c, { x: x0, z: z0, w: x1 - x0 + 1, h: z1 - z0 + 1 });
  }

  const carveAlcove = (r: Room): { q: number; door: Door; nx: number; nz: number } | null => {
    const cands: { x: number; z: number; ox: number; oz: number; score: number }[] = [];
    const ins = doorInside(r).map((q) => [q % W, Math.floor(q / W)]);
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (cell[idx(x, z)] !== C.Open) continue;
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ax = x + ox;
          const az = z + oz;
          if (ax < r.x || ax >= r.x + r.w || az < r.z || az >= r.z + r.h) {
            if (!inside(ax, az) || ax < 2 || az < 2 || ax > W - 3 || az > H - 3) continue;
            let ok = cell[idx(ax, az)] === C.Solid;
            for (let k = -1; k <= 1 && ok; k++) {
              for (let j = 0; j <= 1 && ok; j++) {
                const bx = ax + ox * j + (oz !== 0 ? k : 0);
                const bz = az + oz * j + (ox !== 0 ? k : 0);
                if (cell[idx(bx, bz)] !== C.Solid) ok = false;
              }
            }
            if (ox !== 0 && (z === r.z || z === r.z + r.h - 1)) ok = false;
            if (oz !== 0 && (x === r.x || x === r.x + r.w - 1)) ok = false;
            if (!ok) continue;
            let score = 0;
            for (const [dx, dz] of ins) score += Math.hypot(dx - x, dz - z);
            cands.push({ x: ax, z: az, ox, oz, score: score + rng.next() });
          }
        }
      }
    }
    if (!cands.length) return null;
    cands.sort((p, q) => q.score - p.score);
    const c = cands[0];
    const q = idx(c.x, c.z);
    cell[q] = C.Open;
    region[q] = r.id;
    ceil[q] = CORRIDOR_H;
    floorTex[q] = 255;
    r.cells.push(q);
    cell[q] = C.Door;
    const dr: Door = { id: doors.length, cx: c.x, cz: c.z, axis: c.ox !== 0 ? 'z' : 'x', rooms: [r.id], open: 0, locked: true, idle: 0 };
    doors.push(dr);
    return { q, door: dr, nx: -c.ox, nz: -c.oz };
  };

  const exitLift = carveAlcove(exitRoom);
  const startLift = carveAlcove(startRoom);
  if (!exitLift || !startLift) return null;
  (exitLift.door as Door & { lift?: string }).locked = true;
  const exitDoor = exitLift.door as Door & { lift?: string };
  exitDoor.lift = 'exit';
  (startLift.door as Door & { lift?: string }).lift = 'start';

  const fx = theme.fixture;
  for (const r of real) {
    const big = r.w * r.h;
    const nx = Math.max(1, Math.round(r.w / 3));
    const nz = Math.max(1, Math.round(r.h / 3));
    const along: 'x' | 'z' = r.w >= r.h ? 'x' : 'z';
    const bright = r.kind === 'boss' ? 1.25 : 1.0;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = (r.x + ((i + 0.5) * r.w) / nx) * CELL;
        const z = (r.z + ((j + 0.5) * r.h) / nz) * CELL;
        const broken = r.kind !== 'start' && rng.chance(big > 40 ? 0.22 : 0.12);
        if (broken || cell[idx(Math.floor(x / CELL), Math.floor(z / CELL))] === C.Solid) continue;
        const y = r.ceil - 0.25;
        fixtures.push({ x, y, z, axis: along, len: 2.6, r: fx[0], g: fx[1], b: fx[2] });
        lights.push({ x, y: y - 0.3, z, r: fx[0] * 1.5 * bright, g: fx[1] * 1.5 * bright, b: fx[2] * 1.5 * bright, radius: 9 + r.ceil * 0.8, pool: true });
      }
    }
    const st = theme.styles[r.style];
    const nSigns = r.kind === 'loot' ? 1 : Math.min(4, 1 + Math.floor(big / 25));
    const walls = wallSpots(r);
    rng.shuffle(walls);
    let used = 0;
    const usedSpots: [number, number][] = [];
    for (const w of walls) {
      if (used >= nSigns) break;
      if (usedSpots.some(([ux, uz]) => Math.hypot(ux - w.x, uz - w.z) < 3)) continue;
      const key = rng.pick(st.signs);
      const [sw, sh, sy] = SIGN_SIZE[key];
      if (sy + sh / 2 > r.ceil - 0.3) continue;
      const lc = SIGN_LIGHT[key];
      decals.push({ key, x: w.x, y: sy, z: w.z, nx: w.nx, nz: w.nz, w: sw, h: sh, glow: lc ? 1 : 0 });
      if (lc) lights.push({ x: w.x + w.nx * 0.9, y: sy, z: w.z + w.nz * 0.9, r: lc[0] * 1.3, g: lc[1] * 1.3, b: lc[2] * 1.3, radius: 7.5 });
      usedSpots.push([w.x, w.z]);
      used++;
    }
  }
  for (const c of corridorRooms) {
    let k = rng.int(0, 2);
    for (const q of c.cells) {
      if (cell[q] === C.Door) continue;
      if (k++ % 4 !== 0) continue;
      const x = ((q % W) + 0.5) * CELL;
      const z = (Math.floor(q / W) + 0.5) * CELL;
      const emergency = rng.chance(0.18);
      const col = emergency ? theme.emergency : fx;
      const along: 'x' | 'z' = isOpenAt(q + 1) || isOpenAt(q - 1) ? 'x' : 'z';
      fixtures.push({ x, y: CORRIDOR_H - 0.12, z, axis: along, len: 1.6, r: col[0], g: col[1], b: col[2] });
      lights.push({ x, y: CORRIDOR_H - 0.4, z, r: col[0] * 1.15, g: col[1] * 1.15, b: col[2] * 1.15, radius: 8, flicker: emergency || rng.chance(0.08) ? rng.range(0.5, 1) : undefined });
    }
  }
  for (const [lift, col] of [[exitLift, [0.35, 1.0, 0.55]], [startLift, [0.8, 0.9, 1.0]]] as const) {
    const x = ((lift.q % W) + 0.5) * CELL;
    const z = (Math.floor(lift.q / W) + 0.5) * CELL;
    lights.push({ x: x + lift.nx * 1.6, y: 2.6, z: z + lift.nz * 1.6, r: col[0] * 1.2, g: col[1] * 1.2, b: col[2] * 1.2, radius: 7 });
  }

  function isOpenAt(q: number) {
    return q >= 0 && q < W * H && (cell[q] === C.Open || cell[q] === C.Door);
  }

  function wallSpots(r: Room) {
    const out: { x: number; z: number; nx: number; nz: number }[] = [];
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (cell[idx(x, z)] !== C.Open) continue;
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ax = x + ox;
          const az = z + oz;
          if (ax >= r.x && ax < r.x + r.w && az >= r.z && az < r.z + r.h) continue;
          if (cell[idx(ax, az)] !== C.Solid) continue;
          const wx = (x + 0.5 + ox * 0.5) * CELL;
          const wz = (z + 0.5 + oz * 0.5) * CELL;
          let nearDoor = false;
          for (const di of r.doors) {
            const dr = doors[di];
            if (Math.abs(dr.cx - ax) + Math.abs(dr.cz - az) <= 1) nearDoor = true;
          }
          if (!nearDoor) out.push({ x: wx, z: wz, nx: -ox, nz: -oz });
        }
      }
    }
    return out;
  }

  const free = (r: Room, margin = 1): number[] => {
    const out: number[] = [];
    const ins = doorInside(r);
    for (let z = r.z + margin; z < r.z + r.h - margin; z++) {
      for (let x = r.x + margin; x < r.x + r.w - margin; x++) {
        const q = idx(x, z);
        if (cell[q] !== C.Open || taken[q]) continue;
        if (ins.some((iq) => Math.abs((iq % W) - x) + Math.abs(Math.floor(iq / W) - z) < 2)) continue;
        out.push(q);
      }
    }
    return rng.shuffle(out);
  };
  const center = (q: number, jitter = 0.6): [number, number] => [((q % W) + 0.5 + rng.range(-jitter, jitter) * 0.5) * CELL, (Math.floor(q / W) + 0.5 + rng.range(-jitter, jitter) * 0.5) * CELL];

  const corners = (x: number, z: number, rot: number, f: Foot, m: number): [number, number][] => {
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const hw = (f.round ?? f.hw) + m;
    const hd = (f.round ?? f.hd) + m;
    return [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([a, b]) => [x + a * c - b * sn, z + a * sn + b * c]);
  };
  const overlap = (A: [number, number][], B: [number, number][]) => {
    for (const P of [A, B]) {
      for (let i = 0; i < 4; i++) {
        const [x0, z0] = P[i];
        const [x1, z1] = P[(i + 1) % 4];
        const ax = -(z1 - z0);
        const az = x1 - x0;
        let a0 = Infinity;
        let a1 = -Infinity;
        let b0 = Infinity;
        let b1 = -Infinity;
        for (const [x, z] of A) {
          const d = x * ax + z * az;
          a0 = Math.min(a0, d);
          a1 = Math.max(a1, d);
        }
        for (const [x, z] of B) {
          const d = x * ax + z * az;
          b0 = Math.min(b0, d);
          b1 = Math.max(b1, d);
        }
        if (a1 < b0 || b1 < a0) return false;
      }
    }
    return true;
  };
  const roomBoxes: [number, number][][] = [];
  const footFits = (r: Room, x: number, z: number, rot: number, f: Foot, solid: boolean, margin = 0.08) => {
    const box = corners(x, z, rot, f, margin);
    const pts: [number, number][] = [...box, [x, z]];
    for (let i = 0; i < 4; i++) pts.push([(box[i][0] + box[(i + 1) % 4][0]) / 2, (box[i][1] + box[(i + 1) % 4][1]) / 2]);
    for (const [px, pz] of pts) {
      const cx = Math.floor(px / CELL);
      const cz = Math.floor(pz / CELL);
      if (!inside(cx, cz)) return false;
      const q = idx(cx, cz);
      if (cell[q] !== C.Open || region[q] !== r.id) return false;
    }
    if (solid) for (const o of roomBoxes) if (overlap(box, o)) return false;
    return true;
  };
  const addProp = (key: string, v: number, x: number, z: number, rot: number, wall: boolean) => {
    const kit = propKit(key);
    const f = propFoot(key, v);
    const spot: PropSpot = { key, v, x, z, rot, h: f.h, solid: 0, wall };
    if (!kit.clutter) {
      if (f.round) spot.solid = f.round;
      else {
        spot.solid = 1;
        spot.box = [f.hw, f.hd, rot];
      }
      roomBoxes.push(corners(x, z, rot, f, 0.05));
    }
    props.push(spot);
    const L = propLight(key, v);
    if (L) {
      const fx = -Math.sin(rot) * L.fwd;
      const fz = Math.cos(rot) * L.fwd;
      lights.push({ x: x + fx, y: L.y, z: z + fz, r: L.c[0], g: L.c[1], b: L.c[2], radius: L.r });
    }
  };
  const wallCells = (r: Room) => {
    const out: { q: number; x: number; z: number; nx: number; nz: number }[] = [];
    for (let z = r.z; z < r.z + r.h; z++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const q = idx(x, z);
        if (cell[q] !== C.Open || taken[q]) continue;
        let nearDoor = false;
        for (const d of doors) if (Math.abs(d.cx - x) + Math.abs(d.cz - z) <= 1) nearDoor = true;
        if (nearDoor) continue;
        for (const [ox, oz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const ax = x + ox;
          const az = z + oz;
          if (ax >= r.x && ax < r.x + r.w && az >= r.z && az < r.z + r.h) continue;
          if (!inside(ax, az) || cell[idx(ax, az)] !== C.Solid) continue;
          out.push({ q, x: (x + 0.5 + ox * 0.5) * CELL, z: (z + 0.5 + oz * 0.5) * CELL, nx: -ox, nz: -oz });
        }
      }
    }
    return rng.shuffle(out);
  };
  const underSign = (x: number, z: number, nx: number, nz: number, hw: number, h: number) => {
    for (const d of decals) {
      if (d.nx !== nx || d.nz !== nz) continue;
      const dx = d.x - x;
      const dz = d.z - z;
      if (Math.abs(dx * nx + dz * nz) > 0.3) continue;
      const along = Math.abs(dx * -nz + dz * nx);
      if (along < d.w / 2 + hw + 0.1 && d.y - d.h / 2 < h + 0.15) return true;
    }
    return false;
  };

  function placeProps(r: Room, st: RoomStyle, cells: number[]) {
    roomBoxes.length = 0;
    const area = r.cells.length;
    const nWall = st.wallProps.length ? Math.min(4, 1 + Math.floor(area / 22)) : 0;
    let placedWall = 0;
    for (const w of wallCells(r)) {
      if (placedWall >= nWall) break;
      if (taken[w.q]) continue;
      const key = rng.pick(st.wallProps);
      const v = rng.int(0, propKit(key).n - 1);
      const f = propFoot(key, v);
      if (f.hw * 2 > CELL - 0.2) continue;
      const slide = rng.range(-1, 1) * (CELL / 2 - f.hw - 0.1);
      const tx = -w.nz;
      const tz = w.nx;
      const x = w.x + w.nx * (f.hd + 0.05) + tx * slide;
      const z = w.z + w.nz * (f.hd + 0.05) + tz * slide;
      const rot = Math.atan2(-w.nx, w.nz);
      if (underSign(x, z, w.nx, w.nz, f.hw, f.h)) continue;
      if (!footFits(r, x, z, rot, f, true, 0.02)) continue;
      addProp(key, v, x, z, rot, true);
      taken[w.q] = 1;
      placedWall++;
    }
    const nCover = r.kind === 'boss' ? 6 : Math.min(7, 1 + Math.floor(area / 11));
    let placed = 0;
    for (let i = cells.length - 1; i >= 0 && placed < nCover; i--) {
      const q = cells[i];
      if (taken[q]) continue;
      const key = rng.pick(st.props);
      const v = rng.int(0, propKit(key).n - 1);
      const f = propFoot(key, v);
      const rot = rng.int(0, 3) * (Math.PI / 2) + rng.range(-0.12, 0.12);
      let ok = false;
      for (let t = 0; t < 4 && !ok; t++) {
        const [x, z] = center(q, 0.5 - t * 0.15);
        if (footFits(r, x, z, rot, f, true)) {
          addProp(key, v, x, z, rot, false);
          ok = true;
        }
      }
      if (!ok) continue;
      taken[q] = 1;
      cells.splice(i, 1);
      placed++;
    }
    const nClutter = st.clutter.length ? rng.int(1, Math.min(4, 1 + Math.floor(area / 18))) : 0;
    for (let i = 0; i < nClutter; i++) {
      const q = rng.pick(r.cells);
      if (cell[q] !== C.Open || taken[q]) continue;
      const key = rng.pick(st.clutter);
      const kit = propKit(key);
      const v = rng.int(0, kit.n - 1);
      const f = propFoot(key, v);
      const [x, z] = center(q, 0.8);
      const rot = rng.range(0, Math.PI * 2);
      if (!footFits(r, x, z, rot, f, true)) continue;
      addProp(key, v, x, z, rot, false);
    }
  }

  const roster = (): EnemyKind[] => {
    const k: EnemyKind[] = ['skitter', 'warden'];
    if (depth >= 1) k.push('kite');
    if (depth >= 2) k.push('doll', 'spindle', 'gnat', 'sentry', 'tick');
    if (depth >= 3) k.push('ox', 'bulwark', 'ram', 'auger');
    if (depth >= 4) k.push('mortar', 'lancer', 'brood');
    return k;
  };
  const weights = (k: EnemyKind): number =>
    ({ skitter: 1.2, warden: 1.4, kite: 0.9, doll: depth >= 4 ? 1 : 0.6, spindle: depth >= 4 ? 0.8 : 0.45, ox: depth >= 5 ? 0.6 : 0.35, matriarch: 0, sentry: 0.5, bulwark: depth >= 5 ? 0.7 : 0.5, mortar: 0.5, gnat: 0.7, lancer: 0.45, tick: depth >= 5 ? 0.45 : 0.3, ram: depth >= 5 ? 0.6 : 0.45, auger: depth >= 5 ? 0.6 : 0.4, brood: depth >= 6 ? 0.4 : 0.3 })[k];

  const fillWave = (budget: number, cellsPool: number[], elite: number): Spawn[] => {
    const kinds = roster();
    const out: Spawn[] = [];
    let b = budget;
    let guard = 0;
    while (b > 0.9 && guard++ < 40) {
      const kind = rng.weighted(kinds, kinds.map(weights));
      if (COST[kind] > b + 0.5) continue;
      const q = cellsPool.length ? cellsPool[out.length % cellsPool.length] : -1;
      if (q < 0) break;
      const pack = kind === 'tick' ? Math.max(1, Math.min(rng.int(2, 3), Math.floor((b + 0.5) / COST.tick))) : 1;
      for (let j = 0; j < pack; j++) {
        const [x, z] = center(q, 1.2);
        out.push({ kind, x, z, elite: rng.chance(elite) });
        b -= COST[kind];
      }
    }
    return out;
  };

  for (const r of real) {
    if (r.kind === 'start') continue;
    const area = r.cells.length;
    const cells = free(r);
    placeProps(r, theme.styles[r.style], cells);
    if (r.kind === 'loot') {
      const loot: PickupKind[] = rng.shuffle(['armor', 'healthBig', 'ammoBullets', 'ammoShells', 'ammoCells', 'health'] as PickupKind[]).slice(0, 4);
      for (const k of loot) {
        const q = cells.pop();
        if (q === undefined) break;
        taken[q] = 1;
        const [x, z] = center(q, 0.3);
        pickups.push({ kind: k, x, z });
      }
      continue;
    }
    for (let i = 0; i < (area > 40 ? 2 : 1); i++) {
      const q = cells.pop();
      if (q === undefined) break;
      taken[q] = 1;
      const [x, z] = center(q, 0.3);
      pickups.push({ kind: rng.pick(['health', 'ammoBullets', 'ammoShells', 'armor'] as PickupKind[]), x, z });
    }
    const elite = depth >= 4 ? 0.06 + depth * 0.015 : 0;
    let budget = 3 + depth * 1.35 + area / 16;
    if (r.kind === 'hall') budget *= 1.3;
    if (r.kind === 'exit') budget *= 1.45;
    if (r.kind === 'boss') budget = 4 + depth;
    const nWaves = r.kind === 'boss' ? 1 : area < 26 ? 1 : area < 60 ? 2 : 3;
    const spawnCells = free(r, 1);
    const w0 = fillWave(budget * (nWaves === 1 ? 1 : 0.45), spawnCells, elite);
    r.waves.push(w0);
    for (let w = 1; w < nWaves; w++) r.waves.push(fillWave((budget * 0.55) / (nWaves - 1) + depth * 0.4, rng.shuffle(spawnCells.slice()), elite));
    if (r.kind === 'boss') {
      r.waves[0] = [{ kind: 'matriarch', x: r.cx, z: r.cz }];
    }
  }
  for (const c of corridorRooms) {
    if (c.cells.length < 7 || !rng.chance(0.35 + depth * 0.04)) continue;
    const q = c.cells[Math.floor(c.cells.length / 2)];
    if (cell[q] !== C.Open) continue;
    const [x, z] = center(q, 0.2);
    c.waves.push([{ kind: rng.pick((depth >= 3 ? ['skitter', 'warden', 'kite', 'tick'] : ['skitter', 'warden', 'kite']) as EnemyKind[]), x, z }]);
  }
  const putGun = (home: Room | undefined, kind: PickupKind, nearX?: number, nearZ?: number) => {
    if (!home) return;
    let cs = free(home, home === startRoom ? 0 : 1);
    if (nearX !== undefined && nearZ !== undefined) {
      const dist = (q: number) => Math.hypot((q % W) + 0.5 - nearX, Math.floor(q / W) + 0.5 - nearZ);
      cs = cs.sort((a, b) => dist(a) - dist(b));
    }
    const q = cs[0] ?? home.cells[0];
    const [x, z] = center(q, 0);
    pickups.push({ kind, x, z });
    taken[q] = 1;
  };
  const nearest = real.filter((r) => r.kind === 'combat' || r.kind === 'hall').sort((p, q) => d(p, startRoom) - d(q, startRoom))[0];
  const supply = real.find((r) => r.kind === 'loot') ?? nearest;
  if (depth === 1) {
    putGun(startRoom, 'wKestrel', (startLift.q % W) + 0.5 + startLift.nx * 2.5, Math.floor(startLift.q / W) + 0.5 + startLift.nz * 2.5);
    putGun(nearest ?? supply, 'wBreaker');
  } else if (depth === 2 || depth === 3) putGun(supply, 'wLance');

  for (const lift of [exitLift, startLift]) {
    const x = ((lift.q % W) + 0.5) * CELL;
    const z = (Math.floor(lift.q / W) + 0.5) * CELL;
    const px = lift.nz !== 0 ? 1 : 0;
    const pz = lift.nx !== 0 ? 1 : 0;
    const side = rng.chance(0.5) ? 1 : -1;
    const wx = x + lift.nx * CELL * 0.5 + px * side * CELL;
    const wz = z + lift.nz * CELL * 0.5 + pz * side * CELL;
    const gx = Math.floor(wx / CELL - lift.nx * 0.5 + 0.001);
    const gz = Math.floor(wz / CELL - lift.nz * 0.5 + 0.001);
    if (inside(gx, gz) && cell[idx(gx, gz)] === C.Solid) {
      decals.push({ key: lift === exitLift ? 'lift_down' : 'lift_up', x: wx, y: 1.7, z: wz, nx: lift.nx, nz: lift.nz, w: 1.5, h: 1.5, glow: 0 });
    }
  }

  const sx = ((startLift.q % W) + 0.5) * CELL - startLift.nx * 0.85;
  const sz = (Math.floor(startLift.q / W) + 0.5) * CELL - startLift.nz * 0.85;
  const ex = ((exitLift.q % W) + 0.5) * CELL;
  const ez = (Math.floor(exitLift.q / W) + 0.5) * CELL;
  return {
    seed,
    depth,
    w: W,
    h: H,
    cell,
    region,
    ceil,
    blockH,
    floorTex,
    water,
    rooms,
    doors,
    lights,
    fixtures,
    decals,
    props,
    pickups,
    start: { x: sx, z: sz, yaw: Math.atan2(-startLift.nx, -startLift.nz) },
    exit: { x: ex, z: ez, room: exitRoom.id },
    boss,
  };
}

export type { Theme };

class Heap {
  private ids: number[] = [];
  private pr: number[] = [];
  get size() {
    return this.ids.length;
  }
  push(id: number, p: number) {
    const ids = this.ids;
    const pr = this.pr;
    ids.push(id);
    pr.push(p);
    let i = ids.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (pr[parent] <= pr[i]) break;
      [ids[parent], ids[i]] = [ids[i], ids[parent]];
      [pr[parent], pr[i]] = [pr[i], pr[parent]];
      i = parent;
    }
  }
  pop(): number {
    const ids = this.ids;
    const pr = this.pr;
    const top = ids[0];
    const lastId = ids.pop()!;
    const lastP = pr.pop()!;
    if (ids.length) {
      ids[0] = lastId;
      pr[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < ids.length && pr[l] < pr[m]) m = l;
        if (r < ids.length && pr[r] < pr[m]) m = r;
        if (m === i) break;
        [ids[m], ids[i]] = [ids[i], ids[m]];
        [pr[m], pr[i]] = [pr[i], pr[m]];
        i = m;
      }
    }
    return top;
  }
}
