import * as THREE from 'three';

const MAX = 128;

const VERT = `
attribute vec4 iShadow;
varying vec2 vP;
varying float vK;
varying vec3 vWorld;
void main() {
  vP = position.xy * 2.0;
  vK = iShadow.w;
  vec3 wp = vec3(iShadow.x + position.x * iShadow.z * 2.0, 0.015, iShadow.y - position.y * iShadow.z * 2.0);
  vWorld = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = `
precision highp float;
uniform float uFogDensity;
varying vec2 vP;
varying float vK;
varying vec3 vWorld;
void main() {
  float r = length(vP);
  if (r >= 1.0) discard;
  float a = 1.0 - smoothstep(0.1, 1.0, r);
  a = a * a * vK;
  float d = length(vWorld - cameraPosition) * uFogDensity;
  a *= exp(-d * d);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

export class Shadows {
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(MAX * 4);
  private attr: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  private n = 0;

  constructor(fogDensity: THREE.IUniform) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.attr = new THREE.InstancedBufferAttribute(this.data, 4);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iShadow', this.attr);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uFogDensity: fogDensity },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  begin() {
    this.n = 0;
  }

  add(x: number, z: number, radius: number, k: number) {
    if (this.n >= MAX || k <= 0.01) return;
    const i = this.n++ * 4;
    this.data[i] = x;
    this.data[i + 1] = z;
    this.data[i + 2] = radius;
    this.data[i + 3] = k;
  }

  end() {
    this.geo.instanceCount = this.n;
    this.attr.clearUpdateRanges();
    this.attr.addUpdateRange(0, this.n * 4);
    this.attr.needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }
}
