import * as THREE from 'three';
import { SHADOW_COMMON } from './keylight';
import { LIGHT_COMMON } from './shaders';
import type { FloorDecal } from '../world/floordecals';
import { DECAL_ALPHA, DECAL_SIZE } from '../world/floordecals';

const MAX_STATIC = 1400;
const MAX_LIVE = 64;

const VERT = `
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
varying vec2 vUv;
varying vec3 vWorld;
varying float vA;
varying float vPatch;
void main() {
  vec2 l = position.xy * iB.xy * 2.0;
  float c = cos(iA.z);
  float s = sin(iA.z);
  vec3 wp = vec3(iA.x + l.x * c - l.y * s, 0.012, iA.y + l.x * s + l.y * c);
  vWorld = wp;
  vUv = mix(iC.xy, iC.zw, position.xy + 0.5);
  vA = iA.w;
  vPatch = iB.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = `
precision highp float;
uniform sampler2D uAtlas;
uniform sampler2D uNoise;
uniform float uPatch;
${LIGHT_COMMON}
${SHADOW_COMMON}
varying vec2 vUv;
varying vec3 vWorld;
varying float vA;
varying float vPatch;
void main() {
  vec4 t = texture2D(uAtlas, vUv);
  float a = t.a * vA;
  if (vPatch > 0.5 && uPatch < 1.5) {
    vec2 w = vWorld.xz;
    float m = texture2D(uNoise, w * 0.021).r * 0.72 + texture2D(uNoise, w * 0.077 + 0.31).g * 0.28 + (texture2D(uNoise, w * 0.29 + 0.67).b - 0.5) * 0.07;
    a *= 1.0 - 0.85 * smoothstep(uPatch - 0.01, uPatch + 0.03, m);
  }
  if (a < 0.004) discard;
  vec3 N = vec3(0.0, 1.0, 0.0);
  vec4 lm = texture2D(uLight, vWorld.xz / uLmSize);
  float sh = keyShadow(vWorld, N);
  vec3 light = band(lm.rgb * mix(uShadowK, 1.0, sh) + uAmbient * (0.6 + 0.4 * lm.a)) + dynLight(vWorld, N, 0.0);
  vec3 col = t.rgb * light * mix(0.6, 1.0, lm.a);
  gl_FragColor = vec4(applyFog(col, vWorld), a);
}
`;

export interface FloorDecalAtlas {
  tex: THREE.Texture;
  rects: Record<string, number[]>;
}

class Set_ {
  readonly mesh: THREE.Mesh;
  readonly geo: THREE.InstancedBufferGeometry;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly c: Float32Array;
  readonly attrs: THREE.InstancedBufferAttribute[];

  constructor(
    readonly max: number,
    mat: THREE.ShaderMaterial,
    order: number,
  ) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    this.a = new Float32Array(max * 4);
    this.b = new Float32Array(max * 4);
    this.c = new Float32Array(max * 4);
    this.attrs = [this.a, this.b, this.c].map((d) => new THREE.InstancedBufferAttribute(d, 4));
    geo.setAttribute('iA', this.attrs[0]);
    geo.setAttribute('iB', this.attrs[1]);
    geo.setAttribute('iC', this.attrs[2]);
    geo.instanceCount = 0;
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  put(i: number, d: FloorDecal, atlas: FloorDecalAtlas): boolean {
    const r = atlas.rects[d.key];
    if (!r) return false;
    const aspect = r[4];
    const hw = aspect >= 1 ? d.size / 2 : (d.size * aspect) / 2;
    const hd = aspect >= 1 ? d.size / aspect / 2 : d.size / 2;
    const k = i * 4;
    this.a[k] = d.x;
    this.a[k + 1] = d.z;
    this.a[k + 2] = d.rot;
    this.a[k + 3] = d.a;
    this.b[k] = hw;
    this.b[k + 1] = hd;
    this.b[k + 2] = d.patch ? 1 : 0;
    this.b[k + 3] = 0;
    this.c[k] = r[0];
    this.c[k + 1] = r[1];
    this.c[k + 2] = r[2];
    this.c[k + 3] = r[3];
    return true;
  }

  upload(n: number) {
    this.geo.instanceCount = n;
    for (const at of this.attrs) {
      at.clearUpdateRanges();
      at.addUpdateRange(0, Math.max(1, n) * 4);
      at.needsUpdate = true;
    }
    this.mesh.visible = n > 0;
  }
}

export class FloorDecals {
  readonly group = new THREE.Group();
  readonly mat: THREE.ShaderMaterial;
  private atlas: FloorDecalAtlas | null = null;
  private still: Set_;
  private live: Set_;
  private liveN = 0;
  private liveAt = 0;

  constructor(U: Record<string, THREE.IUniform>, noise: THREE.IUniform, patch: THREE.IUniform) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...U, uAtlas: { value: null }, uNoise: noise, uPatch: patch },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.still = new Set_(MAX_STATIC, this.mat, 1);
    this.live = new Set_(MAX_LIVE, this.mat, 1);
    this.group.add(this.still.mesh, this.live.mesh);
    this.still.mesh.visible = this.live.mesh.visible = false;
  }

  setAtlas(atlas: FloorDecalAtlas) {
    this.atlas = atlas;
    this.mat.uniforms.uAtlas.value = atlas.tex;
  }

  setFloor(list: FloorDecal[]) {
    this.liveN = this.liveAt = 0;
    this.live.upload(0);
    if (!this.atlas) {
      this.still.upload(0);
      return;
    }
    let n = 0;
    for (const d of list) {
      if (n >= MAX_STATIC) break;
      if (this.still.put(n, d, this.atlas)) n++;
    }
    this.still.upload(n);
  }

  add(key: string, x: number, z: number, scale = 1, a = 1) {
    if (!this.atlas) return;
    const d: FloorDecal = { key, x, z, rot: Math.random() * Math.PI * 2, size: (DECAL_SIZE[key] ?? 1.5) * scale, a: a * (DECAL_ALPHA[key] ?? 1), patch: true };
    if (!this.live.put(this.liveAt, d, this.atlas)) return;
    this.liveAt = (this.liveAt + 1) % MAX_LIVE;
    this.liveN = Math.min(MAX_LIVE, this.liveN + 1);
    this.live.upload(this.liveN);
  }
}
