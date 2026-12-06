import * as THREE from 'three';
import { LINE_FRAG, LINE_VERT } from './shaders';

const MAX = 8192;

export class Lines {
  readonly mesh: THREE.Mesh;
  private pos = new Float32Array(MAX * 4 * 3);
  private col = new Float32Array(MAX * 4 * 4);
  /** per vertex: where it sits across the strip (-1..1), and how soft the strip's edges are (0 hard, 1 a glow) */
  private soft = new Float32Array(MAX * 4 * 2);
  private n = 0;
  private geo: THREE.BufferGeometry;
  pxScale = 0.001;

  constructor() {
    const geo = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(this.pos, 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    const ca = new THREE.BufferAttribute(this.col, 4);
    ca.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pa);
    geo.setAttribute('lCol', ca);
    const sa = new THREE.BufferAttribute(this.soft, 2);
    sa.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('lSoft', sa);
    const idx: number[] = [];
    for (let i = 0; i < MAX; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      vertexShader: LINE_VERT,
      fragmentShader: LINE_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  begin() {
    this.n = 0;
  }

  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  private tmpD = new THREE.Vector3();
  private tmpS = new THREE.Vector3();
  private tmpN = new THREE.Vector3();

  add(cam: THREE.Vector3, ax: number, ay: number, az: number, bx: number, by: number, bz: number, px: number, r: number, g: number, b: number, a: number, a2 = a, px2 = px, soft = 0) {
    if (this.n >= MAX) return;
    const A = this.tmpA.set(ax, ay, az);
    const B = this.tmpB.set(bx, by, bz);
    const D = this.tmpD.subVectors(B, A);
    if (D.lengthSq() < 1e-6) return;
    const mid = this.tmpS.addVectors(A, B).multiplyScalar(0.5).sub(cam);
    const S = this.tmpN.crossVectors(D, mid).normalize();
    const wa = Math.max(0.0015, A.distanceTo(cam) * this.pxScale * px) * 0.5;
    const wb = Math.max(0.0015, B.distanceTo(cam) * this.pxScale * px2) * 0.5;
    const i = this.n++;
    const p = this.pos;
    const o = i * 12;
    p[o] = ax - S.x * wa;
    p[o + 1] = ay - S.y * wa;
    p[o + 2] = az - S.z * wa;
    p[o + 3] = ax + S.x * wa;
    p[o + 4] = ay + S.y * wa;
    p[o + 5] = az + S.z * wa;
    p[o + 6] = bx + S.x * wb;
    p[o + 7] = by + S.y * wb;
    p[o + 8] = bz + S.z * wb;
    p[o + 9] = bx - S.x * wb;
    p[o + 10] = by - S.y * wb;
    p[o + 11] = bz - S.z * wb;
    const c = this.col;
    const co = i * 16;
    for (let k = 0; k < 4; k++) {
      c[co + k * 4] = r;
      c[co + k * 4 + 1] = g;
      c[co + k * 4 + 2] = b;
      c[co + k * 4 + 3] = k < 2 ? a : a2;
    }
    const s = this.soft;
    const so = i * 8;
    s[so] = -1;
    s[so + 2] = 1;
    s[so + 4] = 1;
    s[so + 6] = -1;
    s[so + 1] = s[so + 3] = s[so + 5] = s[so + 7] = soft;
  }

  end() {
    const g = this.geo;
    g.setDrawRange(0, this.n * 6);
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const ca = g.getAttribute('lCol') as THREE.BufferAttribute;
    pa.clearUpdateRanges();
    pa.addUpdateRange(0, this.n * 12);
    pa.needsUpdate = true;
    ca.clearUpdateRanges();
    ca.addUpdateRange(0, this.n * 16);
    ca.needsUpdate = true;
    const sa = g.getAttribute('lSoft') as THREE.BufferAttribute;
    sa.clearUpdateRanges();
    sa.addUpdateRange(0, this.n * 8);
    sa.needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }
}
