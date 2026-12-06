import * as THREE from 'three';
import { BULLET_COLORS, type Bullet } from '../game/bullets';
import { XRAY } from './cast';

const VERT = `
attribute vec3 iPos;
attribute vec3 iVel;
attribute vec4 iGeo;
attribute vec3 iCol;
uniform float uFogDensity;
varying vec2 vQ;
varying float vS;
varying float vCore;
varying vec3 vCol;
varying float vAlpha;
varying float vFog;
void main() {
  vec4 c = viewMatrix * vec4(iPos, 1.0);
  vec3 vv = (viewMatrix * vec4(iVel, 0.0)).xyz;
  float sp = length(vv.xy);
  vec2 dir = sp > 1e-4 ? vv.xy / sp : vec2(1.0, 0.0);
  float s = iGeo.y * sp / max(length(vv), 1e-4);
  vec2 perp = vec2(-dir.y, dir.x);
  float r = iGeo.x * 1.1;
  vec2 q = position.xy;
  c.xy += dir * q.x * r * (1.0 + s) + perp * q.y * r;
  vQ = vec2(q.x * (1.0 + s), q.y) * 1.1;
  vS = s;
  vCore = iGeo.z;
  vCol = iCol;
  vAlpha = iGeo.w;
  vFog = 1.0 - exp(-uFogDensity * 0.45 * length(c.xyz));
  vAlpha *= smoothstep(0.3, 1.1, -c.z);
  gl_Position = projectionMatrix * c;
}
`;

const FRAG = `
uniform vec3 uFog;
varying vec2 vQ;
varying float vS;
varying float vCore;
varying vec3 vCol;
varying float vAlpha;
varying float vFog;
void main() {
  float d = length(vec2(max(abs(vQ.x) - vS, 0.0), vQ.y));
  float aa = max(fwidth(d), 0.015);
  float cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, d);
  if (cover * vAlpha < 0.03) discard;
  float edge = 1.0 - clamp(aa * 2.2, 0.06, 0.24);
  float ink = smoothstep(edge - aa, edge + aa, d);
  float core = 1.0 - smoothstep(0.16 * vCore, 0.16 * vCore + 0.34, d);
  vec3 body = vCol * (0.95 + 0.4 * smoothstep(0.3, 0.72, d));
  body = mix(body, vec3(1.28, 1.22, 1.16), core);
  vec3 col = mix(body, vec3(0.025, 0.03, 0.035), ink);
  col = mix(col, uFog, vFog);
  gl_FragColor = vec4(col, cover * vAlpha);
}
`;

const MAX = 900;

export class BulletRenderer {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private g = new Float32Array(MAX * 4);
  private col = new Float32Array(MAX * 3);
  private n = 0;

  constructor(fog: THREE.IUniform, fogDensity: THREE.IUniform) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name: string, arr: Float32Array, k: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, k);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
    };
    add('iPos', this.pos, 3);
    add('iVel', this.vel, 3);
    add('iGeo', this.g, 4);
    add('iCol', this.col, 3);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uFog: fog, uFogDensity: fogDensity },
      alphaToCoverage: true,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    const hidden = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: mat.uniforms,
        alphaToCoverage: true,
        side: THREE.DoubleSide,
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
      }),
    );
    hidden.frustumCulled = false;
    hidden.renderOrder = 4;
    hidden.layers.set(XRAY);
    this.mesh.add(hidden);
  }

  begin() {
    this.n = 0;
  }

  add(b: Bullet) {
    if (this.n >= MAX) return;
    const i = this.n++;
    this.pos[i * 3] = b.x;
    this.pos[i * 3 + 1] = b.y;
    this.pos[i * 3 + 2] = b.z;
    this.vel[i * 3] = b.vx;
    this.vel[i * 3 + 1] = 0;
    this.vel[i * 3 + 2] = b.vz;
    const grow = Math.min(1, 0.45 + b.age * 9);
    const fade = Math.min(1, (b.life - b.age) / 0.2);
    const stretch = b.kind === 'needle' ? 3.2 : b.kind === 'bolt' ? 1.2 : b.kind === 'slug' ? 0.25 : 0;
    const core = b.kind === 'slug' ? 0.75 : b.kind === 'needle' ? 1.3 : 1;
    this.g[i * 4] = b.r * grow;
    this.g[i * 4 + 1] = stretch;
    this.g[i * 4 + 2] = core;
    this.g[i * 4 + 3] = fade;
    const c = BULLET_COLORS[b.color] ?? BULLET_COLORS[0];
    const k = b.kind === 'slug' ? 0.85 : 1;
    this.col[i * 3] = c[0] * k;
    this.col[i * 3 + 1] = c[1] * k;
    this.col[i * 3 + 2] = c[2] * k;
  }

  end() {
    const g = this.geo;
    g.instanceCount = this.n;
    for (const name of ['iPos', 'iVel', 'iGeo', 'iCol']) {
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
    this.mesh.visible = this.n > 0;
  }
}
