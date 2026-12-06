import * as THREE from 'three';

export const SCAR_MAX = 96;

export const CRATER = 0;
export const CRACKS = 1;
export const SCORCH = 2;

export interface ScarDraw {
  x: number;
  z: number;
  r: number;
  kind: number;
  seed: number;
  t: number;
  gr: number;
  gg: number;
  gb: number;
  cool: number;
  soot: number;
  fade: number;
}

const VERT = `
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iC;
varying vec2 vP;
varying vec4 vA;
varying vec4 vB;
varying vec4 vC;
varying vec3 vWorld;
void main() {
  vec3 wp = vec3(iA.x + position.x * iA.z * 2.0, 0.016, iA.y + position.y * iA.z * 2.0);
  vWorld = wp;
  vP = position.xy * 2.0;
  vA = iA;
  vB = iB;
  vC = iC;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = `
precision highp float;
uniform vec3 uFog;
uniform float uFogDensity;
varying vec2 vP;
varying vec4 vA;
varying vec4 vB;
varying vec4 vC;
varying vec3 vWorld;
vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 voronoi(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  vec2 mg, mr;
  float md = 8.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash2(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  md = 8.0;
  for (int j = -2; j <= 2; j++)
    for (int i = -2; i <= 2; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 o = hash2(n + g);
      vec2 r = g + o - f;
      if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
    }
  return vec3(md, hash(n + mg + 0.37), hash(n + mg + 0.71));
}
void main() {
  float R = vA.z;
  float seed = vA.w;
  float kind = vB.x;
  float t = vB.y;
  vec2 p = vP * R;
  float d = length(p);
  if (d > R) discard;
  float ang = atan(p.y, p.x);
  float wob = noise(vec2(ang * 3.0, seed)) * 0.3 + noise(vec2(ang * 9.0, seed + 4.0)) * 0.12;
  float inner = R * (kind < 0.5 ? 0.62 : (kind < 1.5 ? 0.0 : 0.25)) * (0.85 + wob);
  float plateK = kind < 0.5 ? 2.6 + 1.6 * smoothstep(inner, 0.0, d) : 3.4;
  vec3 v = voronoi(p * plateK + seed * 7.1);
  float px = fwidth(d) * 1.2;
  float crackW = 0.014 + 0.012 * smoothstep(inner, 0.0, d);
  float edge = 1.0 - smoothstep(crackW * plateK - px * plateK, crackW * plateK + px * plateK, v.x);
  float shattered = 1.0 - smoothstep(inner - 0.05, inner + 0.05, d);
  float spokes = 0.0;
  for (int k = 0; k < 7; k++) {
    float a0 = hash(vec2(float(k), seed)) * 6.2832;
    float len = R * (0.55 + 0.45 * hash(vec2(seed, float(k) + 3.0)));
    float da = abs(mod(ang - a0 + 3.1416, 6.2832) - 3.1416);
    float w = (0.16 + 0.1 * noise(vec2(d * 3.0, float(k) + seed))) * (1.0 - d / len);
    spokes = max(spokes, step(da * max(d, 0.3), w) * step(d, len));
  }
  float crack = max(edge * shattered, edge * spokes);
  float gone = shattered * step(v.y, 0.32 * smoothstep(inner, 0.0, d) + 0.04) * step(0.5, kind < 0.5 ? 1.0 : 0.0);
  float tilt = (v.z - 0.5) * 0.5 * shattered;
  float sootR = R * 0.55 * (0.75 + wob);
  float soot = vB.w * (0.55 * (1.0 - smoothstep(sootR - 0.04, sootR + 0.04, d)) + 0.3 * (1.0 - smoothstep(sootR * 0.55 - 0.03, sootR * 0.55 + 0.03, d)));
  float dark = clamp(max(max(crack * 0.82, gone * 0.93), soot), 0.0, 0.95);
  float lift = max(tilt, 0.0) * (1.0 - dark);
  float sink = max(-tilt, 0.0);
  dark = max(dark, sink * 0.6);
  float cool = max(vB.z, 0.05);
  float heat = exp(-t / cool) * (crack + gone * 0.6) * (1.0 - smoothstep(R * 0.2, R, d) * 0.6);
  vec3 glow = vC.rgb * heat;
  float fade = vC.a * (1.0 - smoothstep(R * 0.85, R, d));
  vec4 col = vec4(vec3(0.62, 0.64, 0.66) * lift * 0.35 + glow, dark + lift * 0.35);
  float fd = length(vWorld - cameraPosition) * uFogDensity;
  float fog = clamp(1.0 - exp(-fd * fd), 0.0, 1.0);
  col.rgb = mix(col.rgb, uFog * col.a, fog);
  gl_FragColor = col * fade;
}
`;

export class Scars {
  readonly mesh: THREE.Mesh;
  private readonly a = new Float32Array(SCAR_MAX * 4);
  private readonly b = new Float32Array(SCAR_MAX * 4);
  private readonly c = new Float32Array(SCAR_MAX * 4);
  private readonly geo: THREE.InstancedBufferGeometry;

  constructor(U: Record<string, THREE.IUniform>) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    const attr = (arr: Float32Array) => {
      const b = new THREE.InstancedBufferAttribute(arr, 4);
      b.setUsage(THREE.DynamicDrawUsage);
      return b;
    };
    g.setAttribute('iA', attr(this.a));
    g.setAttribute('iB', attr(this.b));
    g.setAttribute('iC', attr(this.c));
    g.instanceCount = 0;
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uFog: U.uFog, uFogDensity: U.uFogDensity },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  set(list: ScarDraw[]) {
    const n = Math.min(list.length, SCAR_MAX);
    for (let k = 0; k < n; k++) {
      const s = list[list.length - n + k];
      const i = k * 4;
      this.a[i] = s.x;
      this.a[i + 1] = s.z;
      this.a[i + 2] = s.r;
      this.a[i + 3] = s.seed;
      this.b[i] = s.kind;
      this.b[i + 1] = s.t;
      this.b[i + 2] = s.cool;
      this.b[i + 3] = s.soot;
      this.c[i] = s.gr;
      this.c[i + 1] = s.gg;
      this.c[i + 2] = s.gb;
      this.c[i + 3] = s.fade;
    }
    this.geo.instanceCount = n;
    for (const k of ['iA', 'iB', 'iC']) {
      const b = this.geo.getAttribute(k) as THREE.InstancedBufferAttribute;
      b.clearUpdateRanges();
      b.addUpdateRange(0, n * 4);
      b.needsUpdate = true;
    }
  }
}
