import * as THREE from 'three';
import { LIGHT_COMMON } from './shaders';

export const FIRE = 0;
export const SMOKE = 1;
export const DUST = 2;
export const STEAM = 3;

export const PUFF_MAX = 640;

export interface PuffDraw {
  x: number;
  y: number;
  z: number;
  size: number;
  age: number;
  kind: number;
  seed: number;
  rot: number;
  r: number;
  g: number;
  b: number;
  heat: number;
}

const VERT = `
attribute vec4 iPos;
attribute vec4 iA;
attribute vec4 iC;
varying vec2 vUv;
varying vec4 vA;
varying vec4 vC;
varying vec3 vWorld;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vFwd;
varying vec3 vLight;
${LIGHT_COMMON}
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(iA.w);
  float s = sin(iA.w);
  vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y) * 2.0;
  vec3 wp = iPos.xyz + (right * q.x + up * q.y) * iPos.w;
  vWorld = wp;
  vUv = position.xy * 2.0;
  vA = iA;
  vC = iC;
  vRight = right * c + up * s;
  vUp = -right * s + up * c;
  vFwd = cross(right, up);
  vec4 lm = texture(uLight, iPos.xz / uLmSize);
  vLight = band(lm.rgb * 1.05 + uAmbient * 1.4) + dynLight(iPos.xyz, vec3(0.0, 1.0, 0.0), 1.0) * 0.8;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = `
precision highp float;
uniform vec3 uKeyDir;
varying vec2 vUv;
varying vec4 vA;
varying vec4 vC;
varying vec3 vWorld;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vFwd;
varying vec3 vLight;
${LIGHT_COMMON}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.07 + 3.1) * 0.3 + noise(p * 4.31 + 7.7) * 0.15; }
void main() {
  float age = vA.x;
  float kind = vA.y;
  float seed = vA.z;
  vec2 uv = vUv;
  bool fire = kind < 0.5;
  if (fire) {
    float tongue = vC.r;
    uv.x *= 1.0 + tongue * (0.3 + max(uv.y, -0.4) * 0.75);
    uv.y = uv.y * (1.0 - 0.12 * tongue) + 0.1 * tongue;
  }
  float r = length(uv);
  if (r > 1.0) discard;
  vec2 flow = fire ? vec2(0.0, -age * 1.6) : vec2(age * 0.25, -age * 0.45);
  float n = fbm(uv * (fire ? 1.9 : 1.45) + seed * 13.7 + flow);
  float n2 = noise(uv * 4.6 - seed * 5.3 + flow * 1.7);
  float m = (1.0 - r) + (n - 0.5) * (fire ? 0.75 : 0.6) + (n2 - 0.5) * 0.12;
  float thr = mix(0.06, 0.82, pow(age, fire ? 0.9 : 1.35));
  float fw = max(fwidth(m), 1e-4);
  float a = smoothstep(thr, thr + fw * 1.2, m);
  if (a < 0.01) discard;
  float inner = smoothstep(thr + fw * 1.4, thr + fw * 2.6, m);
  vec3 col;
  if (fire) {
    float h = vC.a * (1.0 - age * 0.9) + (m - thr) * 0.45 - 0.1;
    float b1 = smoothstep(0.74, 0.76, h);
    float b2 = smoothstep(0.52, 0.54, h);
    float b3 = smoothstep(0.30, 0.32, h);
    col = mix(vec3(0.42, 0.07, 0.035), vec3(1.0, 0.3, 0.06), b3);
    col = mix(col, vec3(1.25, 0.7, 0.17), b2);
    col = mix(col, vec3(1.35, 1.2, 0.78), b1);
  } else {
    float nz = sqrt(max(0.0, 1.0 - r * r));
    vec3 N = normalize(vRight * (uv.x + (n - 0.5) * 0.6) + vUp * (uv.y + (n2 - 0.5) * 0.4) + vFwd * nz);
    float lit = smoothstep(-0.06, 0.02, dot(N, uKeyDir) + (n - 0.5) * 0.35);
    vec3 base = vC.rgb;
    vec3 shade = base * mix(vec3(0.52, 0.52, 0.62), vec3(1.0), lit);
    col = shade * vLight;
    col = mix(col * 0.72, col, inner);
  }
  float alpha = fire ? 1.0 : (kind < 1.5 ? mix(0.62, 0.2, age) * vC.a : (kind < 2.5 ? 0.62 : 0.5) * (1.0 - age * 0.6));
  gl_FragColor = vec4(applyFog(col, vWorld) * a * alpha, a * alpha);
}
`;

export class Puffs {
  readonly mesh: THREE.Mesh;
  private readonly pos = new Float32Array(PUFF_MAX * 4);
  private readonly a = new Float32Array(PUFF_MAX * 4);
  private readonly c = new Float32Array(PUFF_MAX * 4);
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly order: number[] = [];
  private readonly dist: number[] = [];

  constructor(U: Record<string, THREE.IUniform>) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (arr: Float32Array) => {
      const b = new THREE.InstancedBufferAttribute(arr, 4);
      b.setUsage(THREE.DynamicDrawUsage);
      return b;
    };
    g.setAttribute('iPos', attr(this.pos));
    g.setAttribute('iA', attr(this.a));
    g.setAttribute('iC', attr(this.c));
    g.instanceCount = 0;
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { ...U },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
  }

  set(list: PuffDraw[], cam: THREE.Vector3) {
    const n = Math.min(list.length, PUFF_MAX);
    const o = this.order;
    const d = this.dist;
    o.length = n;
    d.length = list.length;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      o[i] = i;
      d[i] = (p.x - cam.x) ** 2 + (p.y - cam.y) ** 2 + (p.z - cam.z) ** 2;
    }
    o.sort((i, j) => d[j] - d[i]);
    for (let k = 0; k < n; k++) {
      const p = list[o[k]];
      const i = k * 4;
      this.pos[i] = p.x;
      this.pos[i + 1] = p.y;
      this.pos[i + 2] = p.z;
      this.pos[i + 3] = p.size;
      this.a[i] = Math.min(0.999, Math.max(0, p.age));
      this.a[i + 1] = p.kind;
      this.a[i + 2] = p.seed;
      this.a[i + 3] = p.rot;
      this.c[i] = p.r;
      this.c[i + 1] = p.g;
      this.c[i + 2] = p.b;
      this.c[i + 3] = p.heat;
    }
    this.geo.instanceCount = n;
    for (const k of ['iPos', 'iA', 'iC']) {
      const b = this.geo.getAttribute(k) as THREE.InstancedBufferAttribute;
      b.clearUpdateRanges();
      b.addUpdateRange(0, n * 4);
      b.needsUpdate = true;
    }
  }
}
