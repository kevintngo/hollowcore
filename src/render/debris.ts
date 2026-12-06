import * as THREE from 'three';
import { SHADOW_COMMON } from './keylight';
import { LIGHT_COMMON } from './shaders';

export const DEBRIS_MAX = 256;

export const SHARD = 0;
export const CASING = 1;

const VERT = `
attribute float head;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCol;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(m) * normal);
  vCol = mix(instanceColor, vec3(0.6, 0.41, 0.12), head);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = `
precision highp float;
uniform vec3 uKey;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vCol;
${LIGHT_COMMON}
${SHADOW_COMMON}
void main() {
  vec3 N = normalize(vNormal);
  vec4 lm = texture(uLight, vWorld.xz / uLmSize);
  float sh = keyShadow(vWorld, N);
  vec3 light = max(band(lm.rgb * 1.15 * mix(uShadowK, 1.0, sh) + uAmbient * 1.2), vec3(0.42));
  float lit = smoothstep(-0.03, 0.05, dot(N, uKey)) * smoothstep(0.35, 0.65, sh);
  vec3 col = vCol * light * mix(vec3(0.46, 0.46, 0.6), vec3(1.0), lit);
  vec3 V = normalize(cameraPosition - vWorld);
  col += step(0.965, dot(N, normalize(uKey + V))) * lit * light * 0.45;
  col += vCol * dynLight(vWorld, N, 0.0);
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
}
`;

const KEY = new THREE.Vector3(-0.42, 0.8, 0.43).normalize();

function shard(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const moved = new Map<string, [number, number, number]>();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = moved.get(key);
    if (!d) moved.set(key, (d = [1 + rnd() * 0.28, 1 + rnd() * 0.28, 1 + rnd() * 0.28]));
    p.setXYZ(i, p.getX(i) * d[0], p.getY(i) * d[1], p.getZ(i) * d[2]);
  }
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  flat.setAttribute('head', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count), 1));
  return flat;
}

function casing(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const band: number[] = [];
  const S = 6;
  const tri = (a: number[], b: number[], c: number[], n: number[], k: number) => {
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      nor.push(...n);
      band.push(k);
    }
  };
  const prism = (y0: number, y1: number, r: number, k: number) => {
    for (let i = 0; i < S; i++) {
      const a0 = (i / S) * Math.PI * 2;
      const a1 = ((i + 1) / S) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const p00 = [Math.cos(a0) * r, y0, Math.sin(a0) * r];
      const p01 = [Math.cos(a0) * r, y1, Math.sin(a0) * r];
      const p10 = [Math.cos(a1) * r, y0, Math.sin(a1) * r];
      const p11 = [Math.cos(a1) * r, y1, Math.sin(a1) * r];
      const n = [Math.cos(am), 0, Math.sin(am)];
      tri(p00, p01, p11, n, k);
      tri(p00, p11, p10, n, k);
      tri([0, y1, 0], p11, p01, [0, 1, 0], k);
      tri([0, y0, 0], p00, p10, [0, -1, 0], k);
    }
  };
  prism(-0.5, -0.36, 0.5, 1);
  prism(-0.36, 0.5, 0.44, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('head', new THREE.Float32BufferAttribute(band, 1));
  return g;
}

export interface DebrisPiece {
  x: number;
  y: number;
  z: number;
  q: THREE.Quaternion;
  sx: number;
  sy: number;
  sz: number;
  r: number;
  g: number;
  b: number;
  shape: number;
}

export class DebrisMesh {
  readonly mesh = new THREE.Group();
  private readonly shapes: THREE.InstancedMesh[];
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(U: Record<string, THREE.IUniform>) {
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...U, uKey: { value: KEY } } });
    this.shapes = [shard(), casing()].map((geo) => {
      const im = new THREE.InstancedMesh(geo, mat, DEBRIS_MAX);
      im.frustumCulled = false;
      for (let i = 0; i < DEBRIS_MAX; i++) im.setColorAt(i, this.c.setRGB(1, 1, 1));
      im.count = 0;
      this.mesh.add(im);
      return im;
    });
  }

  set(list: DebrisPiece[]) {
    for (const im of this.shapes) im.count = 0;
    const n = Math.min(list.length, DEBRIS_MAX);
    for (let i = 0; i < n; i++) {
      const d = list[i];
      const im = this.shapes[d.shape];
      this.m.compose(this.p.set(d.x, d.y, d.z), d.q, this.s.set(d.sx, d.sy, d.sz));
      im.setMatrixAt(im.count, this.m);
      im.setColorAt(im.count, this.c.setRGB(d.r, d.g, d.b));
      im.count++;
    }
    for (const im of this.shapes) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}
