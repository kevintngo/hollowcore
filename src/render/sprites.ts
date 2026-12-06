import * as THREE from 'three';
import { FX_FRAG, SPRITE_FRAG, SPRITE_VERT } from './shaders';

export interface Frame {
  page: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

export interface Anim {
  frames: Frame[];
  dur: number;
  loop: boolean;
  stand?: number;
}

export interface SpriteDraw {
  x: number;
  y: number;
  z: number;
  frame: Frame;
  scale?: number;
  flash?: number;
  alpha?: number;
  flip?: boolean;
  lit?: boolean;
  tint?: [number, number, number];
  sphere?: boolean;
}

const MAX = 512;

class Batch {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private pos: Float32Array;
  private rect: Float32Array;
  private geom: Float32Array;
  private fx: Float32Array;
  private tint: Float32Array;
  count = 0;

  constructor(tex: THREE.Texture, mat: THREE.ShaderMaterial) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new Float32Array(MAX * 3);
    this.rect = new Float32Array(MAX * 4);
    this.geom = new Float32Array(MAX * 4);
    this.fx = new Float32Array(MAX * 4);
    this.tint = new Float32Array(MAX * 4);
    const add = (name: string, arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
    };
    add('iPos', this.pos, 3);
    add('iRect', this.rect, 4);
    add('iGeom', this.geom, 4);
    add('iFx', this.fx, 4);
    add('iTint', this.tint, 4);
    geo.instanceCount = 0;
    this.geo = geo;
    const m = mat.clone();
    m.uniforms = { ...mat.uniforms, uTex: { value: tex } };
    this.mesh = new THREE.Mesh(geo, m);
    this.mesh.frustumCulled = false;
  }

  push(s: SpriteDraw) {
    if (this.count >= MAX) return;
    const i = this.count++;
    const f = s.frame;
    const k = s.scale ?? 1;
    this.pos[i * 3] = s.x;
    this.pos[i * 3 + 1] = s.y;
    this.pos[i * 3 + 2] = s.z;
    this.rect[i * 4] = f.u0;
    this.rect[i * 4 + 1] = f.v0;
    this.rect[i * 4 + 2] = f.u1;
    this.rect[i * 4 + 3] = f.v1;
    this.geom[i * 4] = f.w * k;
    this.geom[i * 4 + 1] = f.h * k;
    this.geom[i * 4 + 2] = s.flip ? 1 - f.ax : f.ax;
    this.geom[i * 4 + 3] = f.ay;
    this.fx[i * 4] = s.flash ?? 0;
    this.fx[i * 4 + 1] = s.alpha ?? 1;
    this.fx[i * 4 + 2] = s.flip ? -1 : 1;
    this.fx[i * 4 + 3] = s.lit === false ? 0 : 1;
    const t = s.tint;
    this.tint[i * 4] = t ? t[0] : 1;
    this.tint[i * 4 + 1] = t ? t[1] : 1;
    this.tint[i * 4 + 2] = t ? t[2] : 1;
    this.tint[i * 4 + 3] = s.sphere ? 1 : 0;
  }

  flush() {
    const g = this.geo;
    g.instanceCount = this.count;
    for (const name of ['iPos', 'iRect', 'iGeom', 'iFx', 'iTint']) {
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
    this.mesh.visible = this.count > 0;
  }
}

export class SpriteRenderer {
  readonly group = new THREE.Group();
  private solid: Batch[] = [];
  private blend: Batch[] = [];
  private pending: { s: SpriteDraw; d: number }[] = [];
  readonly solidMat: THREE.ShaderMaterial;
  readonly fxMat: THREE.ShaderMaterial;

  constructor(
    private pages: THREE.Texture[],
    shared: Record<string, THREE.IUniform>,
    readonly camRight: THREE.Vector3,
    readonly camUp: THREE.Vector3,
  ) {
    const uniforms = { ...shared, uCamRight: { value: camRight }, uCamUp: { value: camUp }, uMinLight: { value: 0.16 } };
    this.solidMat = new THREE.ShaderMaterial({ vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, uniforms, side: THREE.DoubleSide, alphaToCoverage: true });
    this.fxMat = new THREE.ShaderMaterial({
      vertexShader: SPRITE_VERT,
      fragmentShader: FX_FRAG,
      uniforms,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });
    for (const tex of pages) {
      const b = new Batch(tex, this.solidMat);
      b.mesh.renderOrder = 1;
      this.solid.push(b);
      this.group.add(b.mesh);
    }
    for (const tex of pages) {
      const b = new Batch(tex, this.fxMat);
      b.mesh.renderOrder = 10;
      this.blend.push(b);
      this.group.add(b.mesh);
    }
  }

  begin() {
    for (const b of this.solid) b.count = 0;
    for (const b of this.blend) b.count = 0;
    this.pending.length = 0;
  }

  draw(s: SpriteDraw) {
    this.solid[s.frame.page]?.push(s);
  }

  drawFx(s: SpriteDraw, d: number) {
    this.pending.push({ s, d });
  }

  end() {
    this.pending.sort((a, b) => b.d - a.d);
    for (const p of this.pending) this.blend[p.s.frame.page]?.push(p.s);
    for (const b of this.solid) b.flush();
    for (const b of this.blend) b.flush();
  }

  get pageCount() {
    return this.pages.length;
  }
}
