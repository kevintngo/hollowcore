import * as THREE from 'three';
import type { GunView, ViewFrame } from './assets';

const VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform vec3 uLight;
uniform float uFlash;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uTex, vUv);
  if (t.a < 0.02) discard;
  vec3 c = t.rgb * uLight;
  c += t.rgb * vec3(0.9, 0.6, 0.3) * uFlash;
  gl_FragColor = vec4(c, t.a);
}
`;

export interface ViewPose {
  frame: ViewFrame | null;
  x: number;
  y: number;
  rot: number;
  light: [number, number, number];
  flash: number;
}

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private mat: THREE.ShaderMaterial;
  private mesh: THREE.Mesh;
  private pos = new Float32Array(12);
  private uv = new Float32Array(8);
  private w = 1;
  private h = 1;
  view: GunView | null = null;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTex: { value: null }, uLight: { value: new THREE.Vector3(1, 1, 1) }, uFlash: { value: 0 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cam.left = 0;
    this.cam.right = w;
    this.cam.top = h;
    this.cam.bottom = 0;
    this.cam.updateProjectionMatrix();
  }

  private layout(): [number, number, number] {
    const { w, h } = this;
    const aspect = w / h;
    const fh0 = Math.min(h, (w * 9) / 16);
    const fw0 = (fh0 * 16) / 9;
    const k = aspect >= 1 ? 0.6 : Math.min(0.85, 0.6 + (1 - aspect) * 0.4);
    const fw = fw0 * k;
    const right = (w + fw0) / 2 + fw0 * 0.015;
    return [right - fw, fw, (fw * 9) / 16];
  }

  update(p: ViewPose): boolean {
    const f = p.frame;
    if (!f || !this.view) {
      this.mesh.visible = false;
      return false;
    }
    this.mesh.visible = true;
    const [L, fw, fh] = this.layout();
    const ox = p.x * fh;
    const oy = p.y * fh;
    const x0 = L + f.x0 * fw + ox;
    const x1 = L + f.x1 * fw + ox;
    const yTop = fh * (1 - f.y0) + oy;
    const yBot = fh * (1 - f.y1) + oy;
    const P = this.pos;
    P.set([x0, yBot, 0, x1, yBot, 0, x1, yTop, 0, x0, yTop, 0]);
    if (p.rot) {
      const px = L + fw * 0.85 + ox;
      const py = -fh * 0.1 + oy;
      const c = Math.cos(-p.rot);
      const s = Math.sin(-p.rot);
      for (let i = 0; i < 4; i++) {
        const dx = P[i * 3] - px;
        const dy = P[i * 3 + 1] - py;
        P[i * 3] = px + dx * c - dy * s;
        P[i * 3 + 1] = py + dx * s + dy * c;
      }
    }
    this.uv.set([f.u0, f.v0, f.u1, f.v0, f.u1, f.v1, f.u0, f.v1]);
    const g = this.mesh.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    this.mat.uniforms.uTex.value = this.view.pages[f.page];
    (this.mat.uniforms.uLight.value as THREE.Vector3).set(p.light[0], p.light[1], p.light[2]);
    this.mat.uniforms.uFlash.value = p.flash;
    return true;
  }
}
