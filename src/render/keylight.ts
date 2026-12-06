import * as THREE from 'three';

export const KEY_DIR = new THREE.Vector3(-0.42, 0.8, 0.43).normalize();

export const CASTS = 1;

export const SHADOW_COMMON = `
precision highp sampler2DShadow;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowMat;
uniform float uShadowTexel;
uniform float uShadowOn;
uniform vec3 uKeyDir;
uniform float uShadowK;
float keyShadow(vec3 wp, vec3 n) {
  if (uShadowOn < 0.5) return 1.0;
  float nl = dot(n, uKeyDir);
  vec3 p = (uShadowMat * vec4(wp + n * (0.03 + 0.05 * (1.0 - abs(nl))), 1.0)).xyz;
  if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0) return 1.0;
  float z = p.z - 0.0008;
  float t = uShadowTexel;
  float s = texture(uShadow, vec3(p.xy, z)) * 0.25;
  s += texture(uShadow, vec3(p.xy + vec2(-1.3, -0.4) * t, z)) * 0.1875;
  s += texture(uShadow, vec3(p.xy + vec2(0.4, -1.3) * t, z)) * 0.1875;
  s += texture(uShadow, vec3(p.xy + vec2(1.3, 0.4) * t, z)) * 0.1875;
  s += texture(uShadow, vec3(p.xy + vec2(-0.4, 1.3) * t, z)) * 0.1875;
  return s * smoothstep(-0.02, 0.12, nl);
}
`;

export class KeyLight {
  readonly target: THREE.WebGLRenderTarget;
  readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 90);
  readonly mat = new THREE.Matrix4();
  private depthMat: THREE.MeshDepthMaterial;
  private bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  private _v = new THREE.Vector3();
  private _r = new THREE.Matrix4();
  private _ri = new THREE.Matrix4();

  constructor(
    readonly size = 2048,
    public span = 42,
  ) {
    const dt = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    dt.format = THREE.DepthFormat;
    dt.compareFunction = THREE.LessEqualCompare;
    dt.minFilter = THREE.LinearFilter;
    dt.magFilter = THREE.LinearFilter;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthTexture: dt, depthBuffer: true, stencilBuffer: false, type: THREE.UnsignedByteType });
    this.depthMat = new THREE.MeshDepthMaterial({ side: THREE.BackSide });
    this.depthMat.colorWrite = false;
    this.cam.layers.set(CASTS);
    const z = KEY_DIR.clone();
    const x = new THREE.Vector3(0, 0, -1).cross(z).normalize();
    const y = z.clone().cross(x).normalize();
    this._r.makeBasis(x, y, z);
    this._ri.copy(this._r).invert();
  }

  get texture() {
    return this.target.depthTexture!;
  }

  aim(cx: number, cz: number) {
    const h = this.span / 2;
    const cam = this.cam;
    cam.left = -h;
    cam.right = h;
    cam.top = h;
    cam.bottom = -h;
    cam.near = 0.5;
    cam.far = 90;
    cam.updateProjectionMatrix();
    const tex = this.span / this.size;
    const c = this._v.set(cx, 1.2, cz).applyMatrix4(this._ri);
    c.x = Math.round(c.x / tex) * tex;
    c.y = Math.round(c.y / tex) * tex;
    c.applyMatrix4(this._r);
    cam.position.copy(c).addScaledVector(KEY_DIR, 45);
    cam.quaternion.setFromRotationMatrix(this._r);
    cam.updateMatrixWorld(true);
    this.mat.copy(this.bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  }

  render(gl: THREE.WebGLRenderer, scene: THREE.Scene) {
    const prev = scene.overrideMaterial;
    scene.overrideMaterial = this.depthMat;
    gl.setRenderTarget(this.target);
    gl.clear(false, true, false);
    gl.render(scene, this.cam);
    scene.overrideMaterial = prev;
  }
}
