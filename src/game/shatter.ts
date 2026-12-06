import * as THREE from 'three';

const G = 19;
const STEP = 1 / 120;
const HOLD = 7;
const SINK = 1.6;

const SIZES: [string, number][] = [
  ['position', 3],
  ['normal', 3],
  ['uv', 2],
  ['layer', 1],
  ['tint', 4],
  ['edge', 4],
  ['glow', 1],
];
const STRIDE = SIZES.reduce((s, [, n]) => s + n, 0);

interface Body {
  mesh: THREE.Mesh;
  c: THREE.Vector3;
  q: THREE.Quaternion;
  v: THREE.Vector3;
  w: THREE.Vector3;
  h: THREE.Vector3;
  thin: 0 | 1 | 2;
  still: boolean;
  t: number;
  sunk: number;
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const UP = new THREE.Vector3(0, 1, 0);

function triangles(geo: THREE.BufferGeometry, start: number, count: number): Float32Array[] {
  const idx = geo.getIndex()!;
  const attrs = SIZES.map(([name]) => geo.getAttribute(name) as THREE.BufferAttribute);
  const out: Float32Array[] = [];
  for (let i = start; i + 2 < start + count; i += 3) {
    const t = new Float32Array(STRIDE * 3);
    for (let k = 0; k < 3; k++) {
      const vi = idx.getX(i + k);
      let o = k * STRIDE;
      for (let a = 0; a < attrs.length; a++) {
        const at = attrs[a];
        const n = SIZES[a][1];
        for (let j = 0; j < n; j++) t[o++] = (at.array as Float32Array)[vi * n + j];
      }
    }
    out.push(t);
  }
  return out;
}

function area(t: Float32Array) {
  const ax = t[STRIDE] - t[0];
  const ay = t[STRIDE + 1] - t[1];
  const az = t[STRIDE + 2] - t[2];
  const bx = t[STRIDE * 2] - t[0];
  const by = t[STRIDE * 2 + 1] - t[1];
  const bz = t[STRIDE * 2 + 2] - t[2];
  return 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
}

function quarter(t: Float32Array): Float32Array[] {
  const mid = (a: number, b: number) => {
    const m = new Float32Array(STRIDE);
    for (let j = 0; j < STRIDE; j++) m[j] = (t[a * STRIDE + j] + t[b * STRIDE + j]) / 2;
    return m;
  };
  const v = [0, 1, 2].map((k) => t.subarray(k * STRIDE, k * STRIDE + STRIDE));
  const m01 = mid(0, 1);
  const m12 = mid(1, 2);
  const m20 = mid(2, 0);
  const tri = (a: Float32Array, b: Float32Array, c: Float32Array) => {
    const r = new Float32Array(STRIDE * 3);
    r.set(a, 0);
    r.set(b, STRIDE);
    r.set(c, STRIDE * 2);
    return r;
  };
  return [tri(v[0], m01, m20), tri(m01, v[1], m12), tri(m20, m12, v[2]), tri(m01, m12, m20)];
}

export interface BreakOpts {
  fromX: number;
  fromY: number;
  fromZ: number;
  power: number;
  pieces: number;
  grain?: number;
}

export class Shards {
  private bodies: Body[] = [];
  private clock = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly mat: THREE.Material,
    private readonly casts = -1,
  ) {}

  clear() {
    for (const b of this.bodies) {
      this.scene.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.bodies.length = 0;
  }

  get count() {
    return this.bodies.length;
  }

  shatter(geo: THREE.BufferGeometry, start: number, count: number, o: BreakOpts): THREE.Vector3 {
    let tris = triangles(geo, start, count);
    const grain = o.grain ?? 0.03;
    for (let pass = 0; pass < 4; pass++) {
      const next: Float32Array[] = [];
      let cut = false;
      for (const t of tris) {
        if (area(t) > grain && tris.length < 900) {
          next.push(...quarter(t));
          cut = true;
        } else next.push(t);
      }
      tris = next;
      if (!cut) break;
    }
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const cents = tris.map((t) => {
      const c = new THREE.Vector3((t[0] + t[STRIDE] + t[STRIDE * 2]) / 3, (t[1] + t[STRIDE + 1] + t[STRIDE * 2 + 1]) / 3, (t[2] + t[STRIDE + 2] + t[STRIDE * 2 + 2]) / 3);
      lo.min(c);
      hi.max(c);
      return c;
    });
    const mid = lo.clone().add(hi).multiplyScalar(0.5);
    if (!tris.length) return mid;
    const k = Math.max(1, Math.min(o.pieces, tris.length));
    const seeds: THREE.Vector3[] = [];
    for (let i = 0; i < k; i++) seeds.push(cents[Math.floor(Math.random() * cents.length)].clone().add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.05)));
    const groups: number[][] = seeds.map(() => []);
    cents.forEach((c, i) => {
      let best = 0;
      let bd = Infinity;
      for (let s = 0; s < seeds.length; s++) {
        const d = (c.x - seeds[s].x) ** 2 + ((c.y - seeds[s].y) * 0.8) ** 2 + (c.z - seeds[s].z) ** 2;
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      groups[best].push(i);
    });
    for (const g of groups) {
      if (!g.length) continue;
      this.piece(
        g.map((i) => tris[i]),
        mid,
        o,
      );
    }
    return mid;
  }

  fling(geo: THREE.BufferGeometry, start: number, count: number, o: BreakOpts) {
    const tris = triangles(geo, start, count);
    if (!tris.length) return;
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const t of tris) for (let k = 0; k < 3; k++) {
      _v.set(t[k * STRIDE], t[k * STRIDE + 1], t[k * STRIDE + 2]);
      lo.min(_v);
      hi.max(_v);
    }
    this.piece(tris, lo.clone().add(hi).multiplyScalar(0.5), o);
  }

  private piece(tris: Float32Array[], mid: THREE.Vector3, o: BreakOpts) {
    const n = tris.length * 3;
    const c = new THREE.Vector3();
    for (const t of tris) for (let k = 0; k < 3; k++) c.add(_v.set(t[k * STRIDE], t[k * STRIDE + 1], t[k * STRIDE + 2]));
    c.divideScalar(n);
    const arrays = SIZES.map(([, m]) => new Float32Array(n * m));
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    let vi = 0;
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        let off = k * STRIDE;
        for (let a = 0; a < SIZES.length; a++) {
          const m = SIZES[a][1];
          for (let j = 0; j < m; j++) arrays[a][vi * m + j] = t[off + j];
          off += m;
        }
        arrays[0][vi * 3] -= c.x;
        arrays[0][vi * 3 + 1] -= c.y;
        arrays[0][vi * 3 + 2] -= c.z;
        _v.set(arrays[0][vi * 3], arrays[0][vi * 3 + 1], arrays[0][vi * 3 + 2]);
        lo.min(_v);
        hi.max(_v);
        vi++;
      }
    }
    const geo = new THREE.BufferGeometry();
    SIZES.forEach(([name, m], a) => geo.setAttribute(name, new THREE.BufferAttribute(arrays[a], m)));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.frustumCulled = false;
    if (this.casts >= 0) mesh.layers.enable(this.casts);
    mesh.position.copy(c);
    this.scene.add(mesh);
    const h = hi.clone().sub(lo).multiplyScalar(0.5).max(_v.set(0.015, 0.015, 0.015));
    const boxMid = lo.clone().add(hi).multiplyScalar(0.5);
    geo.translate(-boxMid.x, -boxMid.y, -boxMid.z);
    c.add(boxMid);
    const thin = h.x <= h.y && h.x <= h.z ? 0 : h.y <= h.z ? 1 : 2;
    const away = _v.set(c.x - o.fromX, c.y - o.fromY, c.z - o.fromZ);
    const dist = Math.max(0.3, away.length());
    away.divideScalar(dist);
    const size = Math.max(h.x, h.y, h.z);
    const light = THREE.MathUtils.clamp(0.25 / Math.max(0.05, size), 0.5, 1.8);
    const sp = o.power * light * (0.55 + Math.random() * 0.7) / Math.max(1, dist * 0.6);
    const out = _v2.set(c.x - mid.x, 0, c.z - mid.z);
    if (out.lengthSq() > 1e-6) out.normalize();
    const v = new THREE.Vector3(
      away.x * sp + out.x * sp * 0.35 + (Math.random() - 0.5) * 0.8,
      Math.max(0.6, away.y * sp * 0.6) + (1.2 + Math.random() * 2.4) * Math.sqrt(light) * Math.min(1.6, o.power / 6),
      away.z * sp + out.z * sp * 0.35 + (Math.random() - 0.5) * 0.8,
    );
    const w = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      .normalize()
      .multiplyScalar((3 + Math.random() * 9) * light * Math.min(1.5, o.power / 6));
    this.bodies.push({ mesh, c, q: new THREE.Quaternion(), v, w, h, thin, still: false, t: 0, sunk: 0 });
  }

  update(dt: number, free: (x: number, z: number) => boolean) {
    this.clock += Math.min(dt, 0.1);
    while (this.clock >= STEP) {
      this.clock -= STEP;
      for (const b of this.bodies) this.step(b, STEP, free);
    }
    let n = 0;
    for (const b of this.bodies) {
      if (b.t > HOLD + SINK + 0.2) {
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        continue;
      }
      b.mesh.position.copy(b.c);
      b.mesh.quaternion.copy(b.q);
      this.bodies[n++] = b;
    }
    this.bodies.length = n;
  }

  private step(b: Body, dt: number, free: (x: number, z: number) => boolean) {
    b.t += dt;
    _m.makeRotationFromQuaternion(b.q);
    const e = _m.elements;
    const down = Math.abs(e[1]) * b.h.x + Math.abs(e[5]) * b.h.y + Math.abs(e[9]) * b.h.z;
    if (b.t > HOLD) {
      b.sunk += (dt / SINK) * (down * 2 + 0.06);
      b.c.y = Math.max(down - b.sunk, b.c.y - dt * 3);
      return;
    }
    if (b.still) return;
    b.v.y -= G * dt;
    const nx = b.c.x + b.v.x * dt;
    const nz = b.c.z + b.v.z * dt;
    if (free(nx, b.c.z)) b.c.x = nx;
    else b.v.x *= -0.3;
    if (free(b.c.x, nz)) b.c.z = nz;
    else b.v.z *= -0.3;
    b.c.y += b.v.y * dt;
    const wl = b.w.length();
    if (wl > 1e-4) b.q.premultiply(_q.setFromAxisAngle(_v.copy(b.w).divideScalar(wl), wl * dt)).normalize();
    const low = b.c.y - down;
    if (low < 0) {
      b.c.y -= low;
      if (b.v.y < 0) {
        if (b.v.y < -1.4) {
          b.v.y *= -0.28;
          b.w.multiplyScalar(0.5).add(_v.set(b.v.z, 0, -b.v.x).multiplyScalar(1.3));
        } else b.v.y = 0;
      }
      const f = Math.exp(-dt * 6);
      b.v.x *= f;
      b.v.z *= f;
      b.w.multiplyScalar(Math.exp(-dt * 5));
      const ax = _v.copy(AXES[b.thin]).applyQuaternion(b.q);
      const toward = _v2.copy(UP).multiplyScalar(ax.y < 0 ? -1 : 1);
      _q2.setFromUnitVectors(ax, toward).multiply(b.q);
      b.q.slerp(_q2, 1 - Math.exp(-dt * 6));
      if (Math.abs(b.v.y) < 0.05 && b.v.x * b.v.x + b.v.z * b.v.z < 0.004 && b.w.lengthSq() < 0.02 && Math.abs(ax.y) > 0.995) b.still = true;
    }
  }
}
