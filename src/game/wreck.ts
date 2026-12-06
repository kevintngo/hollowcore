import * as THREE from 'three';
import type { Actor } from '../render/cast';

const G = 19;
export const WRECK_HOLD = 4.2;
const SINK = 1.4;
const STEP = 1 / 120;

interface Shape {
  i: number;
  ctr: THREE.Vector3;
  h: THREE.Vector3;
  thin: 0 | 1 | 2;
}

interface Part extends Shape {
  c: THREE.Vector3;
  q: THREE.Quaternion;
  v: THREE.Vector3;
  w: THREE.Vector3;
  still: boolean;
  sunk: number;
}

const shapesByKind = new Map<string, Shape[]>();

function skinOf(a: Actor) {
  return a.group.getObjectByName('paint') as THREE.SkinnedMesh;
}

function shapesOf(a: Actor): Shape[] {
  let list = shapesByKind.get(a.kind);
  if (list) return list;
  const mesh = skinOf(a);
  const pos = mesh.geometry.getAttribute('position');
  const si = mesh.geometry.getAttribute('skinIndex');
  const inv = mesh.skeleton.boneInverses;
  const lo = new Map<number, THREE.Vector3>();
  const hi = new Map<number, THREE.Vector3>();
  const v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    const i = si.getX(k);
    v.fromBufferAttribute(pos, k).applyMatrix4(inv[i]);
    if (!lo.has(i)) {
      lo.set(i, v.clone());
      hi.set(i, v.clone());
    } else {
      lo.get(i)!.min(v);
      hi.get(i)!.max(v);
    }
  }
  list = [];
  for (const [i, l] of lo) {
    const u = hi.get(i)!;
    const h = u.clone().sub(l).multiplyScalar(0.5).max(new THREE.Vector3(0.01, 0.01, 0.01));
    const thin = h.x <= h.y && h.x <= h.z ? 0 : h.y <= h.z ? 1 : 2;
    list.push({ i, ctr: l.clone().add(u).multiplyScalar(0.5), h, thin });
  }
  shapesByKind.set(a.kind, list);
  return list;
}

export function partCentre(a: Actor, name: string, out: THREE.Vector3) {
  const bones = skinOf(a).skeleton.bones;
  const b = a.bone[name];
  const sh = shapesOf(a).find((x) => bones[x.i] === b);
  return out.copy(sh ? sh.ctr : out.set(0, 0, 0)).applyMatrix4(b.matrixWorld);
}

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

export class Wreck {
  t = 0;
  done = false;
  private parts: Part[] = [];
  private worlds: THREE.Matrix4[] = [];
  private up: number[] = [];

  constructor(
    a: Actor,
    private readonly s: number,
    kx: number,
    kz: number,
    heave: number,
    lift: number,
  ) {
    const bones = skinOf(a).skeleton.bones;
    const mid = new THREE.Vector3();
    const shapes = shapesOf(a);
    for (const sh of shapes) mid.add(_v.copy(sh.ctr).applyMatrix4(bones[sh.i].matrixWorld));
    mid.divideScalar(Math.max(1, shapes.length));
    const kl = Math.hypot(kx, kz) || 1;
    for (const sh of shapes) {
      const M = bones[sh.i].matrixWorld;
      const c = sh.ctr.clone().applyMatrix4(M);
      const q = new THREE.Quaternion();
      M.decompose(_v2, q, _s);
      const size = Math.max(sh.h.x, sh.h.y, sh.h.z) * s;
      const light = THREE.MathUtils.clamp(0.32 / Math.max(0.08, size), 0.45, 1.6);
      const out = _v.set(c.x - mid.x, 0, c.z - mid.z);
      const ol = out.length();
      if (ol > 1e-3) out.divideScalar(ol);
      else out.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      const sp = (0.45 + Math.random() * 1.0) * heave * light;
      const kick = (0.7 + Math.random() * 0.9) * heave;
      const v = new THREE.Vector3(
        out.x * sp + (kx / kl) * kick + (Math.random() - 0.5) * 0.6,
        (1.3 + Math.random() * 1.9) * heave * Math.sqrt(light) + lift,
        out.z * sp + (kz / kl) * kick + (Math.random() - 0.5) * 0.6,
      );
      const w = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .normalize()
        .multiplyScalar((4 + Math.random() * 8) * light);
      this.parts.push({ ...sh, c, q, v, w, still: false, sunk: 0 });
    }
    for (const b of bones) {
      this.worlds.push(new THREE.Matrix4());
      this.up.push(bones.indexOf(b.parent as THREE.Bone));
    }
  }

  advance(t: number, free: (x: number, z: number) => boolean) {
    if (t - this.t > 1.5) this.t = t - 1.5;
    while (this.t + STEP <= t) {
      this.t += STEP;
      for (const p of this.parts) this.stepPart(p, STEP, free);
    }
    if (this.t > WRECK_HOLD + SINK + 0.2) this.done = true;
  }

  private stepPart(p: Part, dt: number, free: (x: number, z: number) => boolean) {
    const sinking = this.t > WRECK_HOLD;
    if (p.still && !sinking) return;
    _m.makeRotationFromQuaternion(p.q);
    const e = _m.elements;
    const s = this.s;
    const down = s * (Math.abs(e[1]) * p.h.x + Math.abs(e[5]) * p.h.y + Math.abs(e[9]) * p.h.z);
    if (sinking) {
      p.sunk += (dt / SINK) * (down * 2 + 0.06);
      p.c.y = Math.max(down - p.sunk, p.c.y - dt * 3);
      return;
    }
    p.v.y -= G * dt;
    const nx = p.c.x + p.v.x * dt;
    const nz = p.c.z + p.v.z * dt;
    if (free(nx, p.c.z)) p.c.x = nx;
    else p.v.x *= -0.3;
    if (free(p.c.x, nz)) p.c.z = nz;
    else p.v.z *= -0.3;
    p.c.y += p.v.y * dt;
    const wl = p.w.length();
    if (wl > 1e-4) p.q.premultiply(_q.setFromAxisAngle(_v.copy(p.w).divideScalar(wl), wl * dt)).normalize();
    const low = p.c.y - down;
    if (low < 0) {
      p.c.y -= low;
      if (p.v.y < 0) {
        if (p.v.y < -1.4) {
          p.v.y *= -0.3;
          p.w.multiplyScalar(0.55).add(_v.set(p.v.z, 0, -p.v.x).multiplyScalar(1.5));
        } else p.v.y = 0;
      }
      const f = Math.exp(-dt * 5.5);
      p.v.x *= f;
      p.v.z *= f;
      p.w.multiplyScalar(Math.exp(-dt * 4.5));
      const ax = _v.copy(AXES[p.thin]).applyQuaternion(p.q);
      const toward = _v2.copy(UP).multiplyScalar(ax.y < 0 ? -1 : 1);
      _q2.setFromUnitVectors(ax, toward).multiply(p.q);
      p.q.slerp(_q2, 1 - Math.exp(-dt * 6));
      if (Math.abs(p.v.y) < 0.05 && p.v.x * p.v.x + p.v.z * p.v.z < 0.004 && p.w.lengthSq() < 0.02 && Math.abs(ax.y) > 0.995) p.still = true;
    }
  }

  apply(a: Actor) {
    const mesh = skinOf(a);
    const bones = mesh.skeleton.bones;
    a.group.position.set(0, 0, 0);
    a.group.quaternion.identity();
    a.group.scale.setScalar(this.s);
    a.group.updateMatrixWorld(true);
    const W = this.worlds;
    const placed = new Array<boolean>(bones.length).fill(false);
    for (const p of this.parts) {
      _v.copy(p.ctr).multiplyScalar(-this.s).applyQuaternion(p.q).add(p.c);
      W[p.i].compose(_v, p.q, _s.setScalar(this.s));
      placed[p.i] = true;
    }
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      const pw = this.up[i] >= 0 ? W[this.up[i]] : (b.parent as THREE.Object3D).matrixWorld;
      if (!placed[i]) {
        W[i].multiplyMatrices(pw, _m.makeTranslation(b.position.x, b.position.y, b.position.z));
      }
      _m2.copy(pw).invert().multiply(W[i]);
      _m2.decompose(b.position, b.quaternion, _s);
      b.scale.copy(ONE);
    }
    a.group.updateMatrixWorld(true);
  }
}
