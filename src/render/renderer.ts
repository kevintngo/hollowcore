import * as THREE from 'three';
import type { Theme } from '../data/themes';
import { L } from '../data/themes';
import type { Lightmap } from '../world/lightmap';
import { buildDecals, buildFixtures, buildWorld, type WorldOpts } from '../world/mesh';
import { buildProps } from '../world/props';
import { CELL, DOOR_H, type Door, type FloorPlan } from '../world/types';
import type { Decals } from './assets';
import { BulletRenderer } from './bullets';
import { XRAY, type Cast } from './cast';
import { Lines } from './lines';
import {
  AO_BLUR_FRAG,
  AO_FRAG,
  BLUR_FRAG,
  BRIGHT_FRAG,
  DECAL_FRAG,
  DECAL_VERT,
  FS_VERT,
  GLOW_FRAG,
  GLOW_VERT,
  POST_FRAG,
  PROP_FRAG,
  PROP_VERT,
  WORLD_FRAG,
  WORLD_VERT,
} from './shaders';
import { CASTS, KEY_DIR, KeyLight } from './keylight';
import { FloorDecals, type FloorDecalAtlas } from './floordecals';
import { DebrisMesh } from './debris';
import { Motes } from './motes';
import { Shadows } from './shadows';
import { placeFloorDecals } from '../world/floordecals';
import { SpriteRenderer } from './sprites';
import { ViewModel, type ViewPose } from './viewmodel';
import { Puffs } from './puffs';
import { Scars } from './scars';
import { Shards } from '../game/shatter';

export interface Quality {
  half: boolean;
  scale: number;
  maxDpr: number;
  reflections: boolean;
  reflScale: number;
  msaa: number;
}

export interface DynLight {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  radius: number;
}

export interface FrameView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  time: number;
  lights: DynLight[];
  hurt: number;
  hurtDir: [number, number];
  flash: [number, number, number, number];
  fade: number;
  pose: ViewPose;
}

const MAX_DYN = 8;

export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.05, 140);
  readonly scene = new THREE.Scene();
  readonly view = new ViewModel();
  readonly lines = new Lines();
  bullets!: BulletRenderer;
  sprites!: SpriteRenderer;
  shadows!: Shadows;
  floorDecals!: FloorDecals;
  debris!: DebrisMesh;
  motes!: Motes;
  puffs!: Puffs;
  scars!: Scars;
  shards!: Shards;
  propGeo: THREE.BufferGeometry | null = null;
  readonly camRight = new THREE.Vector3(1, 0, 0);
  readonly camUp = new THREE.Vector3(0, 1, 0);
  readonly U: Record<string, THREE.IUniform>;
  readonly key: KeyLight;
  private worldMat: THREE.ShaderMaterial;
  private propMat: THREE.ShaderMaterial;
  private glowMat: THREE.ShaderMaterial;
  private decalMat: THREE.ShaderMaterial;
  private floorObjs: THREE.Object3D[] = [];
  private doorMeshes: { mesh: THREE.Mesh; door: Door }[] = [];
  private doorGeo: THREE.BufferGeometry;
  private lmTex: THREE.DataTexture | null = null;

  private rtScene: THREE.WebGLRenderTarget;
  private rtRefl: THREE.WebGLRenderTarget;
  private blank = (() => {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  })();
  private rtA: THREE.WebGLRenderTarget;
  private rtB: THREE.WebGLRenderTarget;
  private rtQ1: THREE.WebGLRenderTarget;
  private rtQ2: THREE.WebGLRenderTarget;
  private rtAO: THREE.WebGLRenderTarget;
  private rtAO2: THREE.WebGLRenderTarget;
  private aoMat: THREE.ShaderMaterial;
  private aoBlurMat: THREE.ShaderMaterial;
  set debugView(v: number) {
    this.postMat.uniforms.uDebug.value = v;
  }
  fx = { ao: 0.55, aoRadius: 0.7, ink: 0.55, sharp: 0.35 };
  private fsScene = new THREE.Scene();
  private fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private fsQuad: THREE.Mesh;
  private brightMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private postMat: THREE.ShaderMaterial;
  private reflCam = new THREE.PerspectiveCamera();
  private reflMat = new THREE.Matrix4();
  private wet = 0;
  private theme: Theme | null = null;
  private frame = 0;
  cw = 1;
  ch = 1;
  vw = 1;
  vh = 1;
  readonly hdr: boolean;

  constructor(
    readonly canvas: HTMLCanvasElement,
    public quality: Quality,
  ) {
    THREE.ColorManagement.enabled = false;
    const gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    gl.toneMapping = THREE.NoToneMapping;
    gl.autoClear = false;
    this.gl = gl;
    this.hdr = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
    const type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.camera.rotation.order = 'YXZ';

    this.key = new KeyLight(quality.half ? 1024 : 2048);
    const dynPos = Array.from({ length: MAX_DYN }, () => new THREE.Vector4());
    const dynCol = Array.from({ length: MAX_DYN }, () => new THREE.Vector4());
    this.U = {
      uLight: { value: null },
      uLmSize: { value: new THREE.Vector2(1, 1) },
      uAmbient: { value: new THREE.Vector3(0.1, 0.1, 0.1) },
      uFog: { value: new THREE.Vector3(0.05, 0.08, 0.08) },
      uFogDensity: { value: 0.03 },
      uDynPos: { value: dynPos },
      uDynCol: { value: dynCol },
      uDynN: { value: 0 },
      uBand: { value: 0.7 },
      uTime: { value: 0 },
      uShadow: { value: this.key.texture },
      uShadowMat: { value: this.key.mat },
      uShadowTexel: { value: 1 / this.key.size },
      uShadowOn: { value: 1 },
      uKeyDir: { value: KEY_DIR },
      uShadowK: { value: 0.5 },
    };

    const rt = (samples: number, depth: boolean) =>
      new THREE.WebGLRenderTarget(1, 1, { type, samples, depthBuffer: depth, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.rtScene = rt(quality.msaa, true);
    this.rtScene.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.rtScene.depthTexture.format = THREE.DepthFormat;
    this.rtRefl = rt(0, true);
    this.rtA = rt(0, false);
    this.rtB = rt(0, false);
    this.rtQ1 = rt(0, false);
    this.rtQ2 = rt(0, false);
    const aoRT = () =>
      new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.rtAO = aoRT();
    this.rtAO2 = aoRT();

    this.worldMat = new THREE.ShaderMaterial({
      vertexShader: WORLD_VERT,
      fragmentShader: WORLD_FRAG,
      uniforms: {
        ...this.U,
        uTex: { value: null },
        uRefl: { value: this.rtRefl.texture },
        uNoise: { value: null },
        uReflMat: { value: this.reflMat },
        uReflOn: { value: 0 },
        uWallLift: { value: 1 },
        uRipple: { value: 1 },
        uGrime: { value: new THREE.Vector3(1, 1, 1) },
        uPatch: { value: 2 },
        uPatchWet: { value: 0 },
        uBump: { value: 6.0 },
        uRelief: { value: 1.6 },
      },
    });
    this.propMat = new THREE.ShaderMaterial({
      vertexShader: PROP_VERT,
      fragmentShader: PROP_FRAG,
      uniforms: { ...this.U, uTex: { value: null }, uInk: { value: 0.62 } },
    });
    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: { uFog: this.U.uFog, uFogDensity: this.U.uFogDensity, uGain: { value: 1.7 } },
    });
    this.decalMat = new THREE.ShaderMaterial({
      vertexShader: DECAL_VERT,
      fragmentShader: DECAL_FRAG,
      uniforms: { ...this.U, uTex: { value: null } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });

    this.doorGeo = doorGeometry();

    const fsGeo = new THREE.BufferGeometry();
    fsGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    fsGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.brightMat = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: BRIGHT_FRAG, uniforms: { uScene: { value: null }, uThreshold: { value: this.hdr ? 1.0 : 0.82 } }, depthTest: false, depthWrite: false });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: BLUR_FRAG, uniforms: { uTex: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    const depthU = { uDepth: { value: this.rtScene.depthTexture }, uProjInv: { value: this.camera.projectionMatrixInverse } };
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: FS_VERT,
      fragmentShader: AO_FRAG,
      uniforms: { ...depthU, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 0.7 }, uProjScale: { value: 1 }, uIntensity: { value: 0.9 } },
      depthTest: false,
      depthWrite: false,
    });
    this.aoBlurMat = new THREE.ShaderMaterial({
      vertexShader: FS_VERT,
      fragmentShader: AO_BLUR_FRAG,
      uniforms: { ...depthU, uAO: { value: null }, uDir: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
    });
    this.postMat = new THREE.ShaderMaterial({
      vertexShader: FS_VERT,
      fragmentShader: POST_FRAG,
      uniforms: {
        ...depthU,
        uAO: { value: this.rtAO.texture },
        uAOK: { value: 0 },
        uInkK: { value: 0 },
        uSharp: { value: 0 },
        uDebug: { value: 0 },
        uMist: { value: 0 },
        uMistTop: { value: 0.9 },
        uMistCol: { value: new THREE.Vector3(1, 1, 1) },
        uViewInv: { value: this.camera.matrixWorld },
        uLight: this.U.uLight,
        uLmSize: this.U.uLmSize,
        uAmbient: this.U.uAmbient,
        uNoise: { value: null },
        uTime: this.U.uTime,
        uTexel: { value: new THREE.Vector2() },
        uScene: { value: this.rtScene.texture },
        uBloom: { value: this.rtA.texture },
        uBloom2: { value: this.rtQ1.texture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uFrame: { value: 0 },
        uBloomK: { value: 0.32 },
        uLift: { value: new THREE.Vector3() },
        uGain: { value: new THREE.Vector3(1, 1, 1) },
        uSat: { value: 1 },
        uFade: { value: 1 },
        uFlash: { value: new THREE.Vector4() },
        uHurt: { value: 0 },
        uHurtDir: { value: new THREE.Vector2() },
        uGrain: { value: 0.045 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new THREE.Mesh(fsGeo, this.postMat);
    this.fsQuad.frustumCulled = false;
    this.fsScene.add(this.fsQuad);

    this.scene.add(this.lines.mesh);
    this.bullets = new BulletRenderer(this.U.uFog, this.U.uFogDensity);
    this.scene.add(this.bullets.mesh);
    this.shadows = new Shadows(this.U.uFogDensity);
    this.scene.add(this.shadows.mesh);
    this.floorDecals = new FloorDecals(this.U, this.worldMat.uniforms.uNoise, this.worldMat.uniforms.uPatch);
    this.scene.add(this.floorDecals.group);
    this.debris = new DebrisMesh(this.U);
    this.scene.add(this.debris.mesh);
    this.motes = new Motes(this.U);
    this.scene.add(this.motes.points);
    this.puffs = new Puffs(this.U);
    this.scene.add(this.puffs.mesh);
    this.scars = new Scars(this.U);
    this.scene.add(this.scars.mesh);
    const shardMat = new THREE.ShaderMaterial({
      vertexShader: PROP_VERT,
      fragmentShader: PROP_FRAG,
      uniforms: this.propMat.uniforms,
      defines: { SHARD: '' },
      side: THREE.DoubleSide,
    });
    this.shards = new Shards(this.scene, shardMat, CASTS);
    this.scene.matrixWorldAutoUpdate = true;
  }

  setFloorDecalAtlas(a: FloorDecalAtlas) {
    this.floorDecals.setAtlas(a);
  }

  setPropTextures(t: THREE.DataArrayTexture) {
    this.propMat.uniforms.uTex.value = t;
  }

  setNoise(t: THREE.Texture) {
    this.worldMat.uniforms.uNoise.value = t;
    this.postMat.uniforms.uNoise.value = t;
  }

  cast: Cast | null = null;

  setCast(cast: Cast) {
    this.cast = cast;
    this.scene.add(cast.group);
  }

  setSpritePages(pages: THREE.Texture[]) {
    if (this.sprites) this.scene.remove(this.sprites.group);
    this.sprites = new SpriteRenderer(pages, this.U, this.camRight, this.camUp);
    this.sprites.solidMat.uniforms.uMinLight.value = 0.26;
    this.scene.add(this.sprites.group);
  }

  wallH = 0;
  private mirrorOnly: THREE.Object3D[] = [];

  setFloor(plan: FloorPlan, theme: Theme, lm: Lightmap, zoneTex: THREE.DataArrayTexture, decals: Decals, opts: WorldOpts = {}) {
    for (const o of this.floorObjs) {
      this.scene.remove(o);
      if (o instanceof THREE.Mesh && o.geometry !== this.doorGeo) o.geometry.dispose();
    }
    this.floorObjs = [];
    this.doorMeshes = [];
    this.theme = theme;

    this.worldMat.uniforms.uTex.value = zoneTex;
    this.wallH = opts.wallH ?? 0;
    if (this.wallH) this.camera.layers.enable(XRAY);
    else this.camera.layers.disable(XRAY);
    const world = new THREE.Mesh(buildWorld(plan, theme, opts), this.worldMat);
    world.frustumCulled = false;
    world.layers.enable(CASTS);
    const fixtures = new THREE.Mesh(buildFixtures(plan), this.glowMat);
    fixtures.frustumCulled = false;
    fixtures.visible = !this.wallH;
    this.mirrorOnly = [];
    if (this.wallH) {
      const ceilings = new THREE.Mesh(buildWorld(plan, theme, { ceilings: true }), this.worldMat);
      ceilings.frustumCulled = false;
      ceilings.visible = false;
      this.floorObjs.push(ceilings);
      this.mirrorOnly.push(ceilings);
    }
    this.decalMat.uniforms.uTex.value = decals.tex;
    const dec = new THREE.Mesh(buildDecals(plan, decals.rects, this.wallH ? this.wallH - 0.05 : Infinity), this.decalMat);
    dec.frustumCulled = false;
    dec.renderOrder = 2;
    const props = new THREE.Mesh(buildProps(plan, this.wallH || Infinity), this.propMat);
    props.frustumCulled = false;
    props.layers.enable(CASTS);
    this.propGeo = props.geometry;
    this.shards.clear();
    this.floorObjs.push(world, fixtures, dec, props);
    for (const d of plan.doors) {
      const m = new THREE.Mesh(this.doorGeo, this.worldMat);
      m.layers.enable(CASTS);
      m.position.set(d.cx * CELL + CELL / 2, DOOR_H / 2, d.cz * CELL + CELL / 2);
      if (d.axis === 'z') m.rotation.y = Math.PI / 2;
      if (this.wallH) m.scale.y = this.wallH / DOOR_H;
      m.updateMatrix();
      this.doorMeshes.push({ mesh: m, door: d });
      this.floorObjs.push(m);
    }
    for (const o of this.floorObjs) this.scene.add(o);

    this.lmTex?.dispose();
    const half = new Uint16Array(lm.data.length);
    for (let i = 0; i < lm.data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(lm.data[i]);
    const t = new THREE.DataTexture(half, lm.w, lm.h, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    this.lmTex = t;
    this.U.uLight.value = t;
    (this.U.uLmSize.value as THREE.Vector2).set(plan.w * CELL, plan.h * CELL);
    (this.U.uAmbient.value as THREE.Vector3).fromArray(theme.ambient).multiplyScalar(this.wallH ? 1.6 : 1);
    (this.U.uFog.value as THREE.Vector3).fromArray(theme.fog);
    this.U.uFogDensity.value = this.wallH ? theme.fogDensity * 0.2 : theme.fogDensity;
    const clear = this.wallH ? [0.012, 0.014, 0.016] : theme.fog;
    this.gl.setClearColor(new THREE.Color(clear[0], clear[1], clear[2]), 1);
    const pu = this.postMat.uniforms;
    (pu.uLift.value as THREE.Vector3).fromArray(theme.grade.lift);
    (pu.uGain.value as THREE.Vector3).fromArray(theme.grade.gain);
    if (this.wallH) (pu.uGain.value as THREE.Vector3).multiplyScalar(1.15);
    this.worldMat.uniforms.uRipple.value = this.wallH ? 0.3 : 1;
    (this.worldMat.uniforms.uGrime.value as THREE.Vector3).fromArray(theme.grime);
    this.worldMat.uniforms.uPatch.value = theme.patch > 0 ? this.patchLevel(theme.patch) : 2;
    this.worldMat.uniforms.uPatchWet.value = theme.patchWet ? 1 : 0;
    pu.uSat.value = theme.grade.sat * (this.wallH ? 1.08 : 1);
    pu.uMist.value = theme.mist;
    this.floorDecals.setFloor(placeFloorDecals(plan, theme.key));
    (pu.uMistCol.value as THREE.Vector3).fromArray(theme.mistCol);
    let wet = theme.wet;
    for (let i = 0; i < plan.water.length; i++) if (plan.water[i]) wet = 1;
    this.wet = wet;
    this.gl.compile(this.scene, this.camera);
  }

  private patchLevel(cover: number): number {
    const t = this.worldMat.uniforms.uNoise.value as THREE.DataTexture | null;
    const d = t?.image?.data as Uint8Array | undefined;
    if (!d) return 0.55;
    const n = d.length / 4;
    let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
    const m: number[] = [];
    for (let i = 0; i < 4096; i++) {
      const n1 = d[Math.floor(rnd() * n) * 4] / 255;
      const n2 = d[Math.floor(rnd() * n) * 4 + 1] / 255;
      const n3 = d[Math.floor(rnd() * n) * 4 + 2] / 255;
      m.push(n1 * 0.72 + n2 * 0.28 + (n3 - 0.5) * 0.07);
    }
    m.sort((a, b) => a - b);
    return m[Math.min(m.length - 1, Math.floor((1 - cover) * m.length))];
  }

  hideProp(i: number) {
    const g = this.propGeo;
    if (!g) return;
    const r = g.userData.ranges as Int32Array;
    const start = r[i * 2];
    const count = r[i * 2 + 1];
    if (count <= 0) return;
    const idx = g.getIndex()!;
    const a = idx.array as Uint32Array | Uint16Array;
    const v = a[start];
    for (let k = start; k < start + count; k++) a[k] = v;
    idx.addUpdateRange(start, count);
    idx.needsUpdate = true;
    r[i * 2 + 1] = 0;
  }

  updateDoors() {
    for (const { mesh, door } of this.doorMeshes) {
      const y = this.wallH ? (this.wallH / 2) * (1 - 2 * door.open) : DOOR_H / 2 + door.open * (DOOR_H - 0.05);
      if (mesh.position.y !== y) {
        mesh.position.y = y;
        mesh.updateMatrix();
      }
      mesh.visible = door.open < 0.995;
    }
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxDpr);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    this.cw = w;
    this.ch = h;
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.applyScale();
  }

  applyScale() {
    const s = this.quality.scale;
    const vw = Math.max(2, Math.round(this.cw * s));
    const vh = Math.max(2, Math.round(this.ch * s));
    this.vw = vw;
    this.vh = vh;
    this.rtScene.setSize(vw, vh);
    const rs = this.quality.reflScale;
    this.rtRefl.setSize(Math.max(2, Math.round(vw * rs)), Math.max(2, Math.round(vh * rs)));
    this.rtA.setSize(Math.max(2, vw >> 1), Math.max(2, vh >> 1));
    this.rtB.setSize(Math.max(2, vw >> 1), Math.max(2, vh >> 1));
    this.rtQ1.setSize(Math.max(2, vw >> 2), Math.max(2, vh >> 2));
    this.rtQ2.setSize(Math.max(2, vw >> 2), Math.max(2, vh >> 2));
    this.rtAO.setSize(Math.max(2, vw >> 1), Math.max(2, vh >> 1));
    this.rtAO2.setSize(Math.max(2, vw >> 1), Math.max(2, vh >> 1));
    (this.aoMat.uniforms.uTexel.value as THREE.Vector2).set(1 / vw, 1 / vh);
    (this.aoBlurMat.uniforms.uTexel.value as THREE.Vector2).set(1 / vw, 1 / vh);
    (this.postMat.uniforms.uTexel.value as THREE.Vector2).set(1 / vw, 1 / vh);
    this.view.resize(vw, vh);
    (this.postMat.uniforms.uRes.value as THREE.Vector2).set(this.cw, this.ch);
    this.camera.aspect = vw / vh;
    this.camera.updateProjectionMatrix();
  }

  pixelScale(): number {
    return (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / this.vh;
  }

  private dynScratch: { l: DynLight; s: number }[] = [];

  private setLights(lights: DynLight[]) {
    const cam = this.camera.position;
    const pick = this.dynScratch;
    pick.length = 0;
    for (const l of lights) {
      const d = Math.hypot(l.x - cam.x, l.y - cam.y, l.z - cam.z) - l.radius;
      if (d > 26) continue;
      pick.push({ l, s: d });
    }
    pick.sort((a, b) => a.s - b.s);
    const n = Math.min(MAX_DYN, pick.length);
    const P = this.U.uDynPos.value as THREE.Vector4[];
    const C = this.U.uDynCol.value as THREE.Vector4[];
    for (let i = 0; i < n; i++) {
      const l = pick[i].l;
      P[i].set(l.x, l.y, l.z, l.radius);
      C[i].set(l.r, l.g, l.b, 0);
    }
    this.U.uDynN.value = n;
  }

  private fs(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.fsQuad.material = mat;
    this.gl.setRenderTarget(target);
    this.gl.render(this.fsScene, this.fsCam);
  }

  render(v: FrameView) {
    const gl = this.gl;
    const cam = this.camera;
    this.frame++;
    if (cam.fov !== v.fov) {
      cam.fov = v.fov;
      cam.updateProjectionMatrix();
    }
    cam.position.set(v.x, v.y, v.z);
    cam.rotation.set(v.pitch, v.yaw, v.roll, 'YXZ');
    cam.updateMatrixWorld(true);
    const e = cam.matrixWorld.elements;
    this.camRight.set(e[0], e[1], e[2]).normalize();
    this.camRight.y = 0;
    if (this.camRight.lengthSq() < 1e-6) this.camRight.set(1, 0, 0);
    this.camRight.normalize();
    this.camUp.set(e[4], e[5], e[6]).normalize();
    this.lines.pxScale = this.pixelScale();
    this.U.uTime.value = v.time;
    this.setLights(v.lights);
    this.updateDoors();

    const focus = this.groundFocus();
    if (this.U.uShadowOn.value) {
      this.key.aim(focus.x, focus.z);
      this.key.render(gl, this.scene);
    }
    this.motes.update(focus.x, focus.z, Math.max(1.2, this.vh / 560));

    const wu = this.worldMat.uniforms;
    const reflect = this.quality.reflections && this.wet > 0.01;
    if (reflect) {
      this.mirror();
      wu.uReflOn.value = 0;
      wu.uRefl.value = this.blank;
      this.lines.mesh.visible = false;
      const shadowsOn = this.shadows.mesh.visible;
      this.shadows.mesh.visible = false;
      this.floorDecals.group.visible = false;
      this.motes.points.visible = false;
      this.scars.mesh.visible = false;
      gl.setRenderTarget(this.rtRefl);
      gl.clear(true, true, false);
      for (const o of this.mirrorOnly) o.visible = true;
      gl.render(this.scene, this.reflCam);
      for (const o of this.mirrorOnly) o.visible = false;
      this.shadows.mesh.visible = shadowsOn;
      this.floorDecals.group.visible = true;
      this.motes.points.visible = true;
      this.scars.mesh.visible = true;
    }
    wu.uRefl.value = reflect ? this.rtRefl.texture : this.blank;
    wu.uReflOn.value = reflect ? 1 : 0;
    this.lines.end();

    gl.setRenderTarget(this.rtScene);
    gl.clear(true, true, false);
    gl.render(this.scene, cam);
    if (this.view.update(v.pose)) gl.render(this.view.scene, this.view.cam);

    const pu0 = this.postMat.uniforms;
    const fxOn = !this.quality.half;
    pu0.uAOK.value = fxOn ? this.fx.ao : 0;
    pu0.uInkK.value = fxOn ? this.fx.ink : 0;
    pu0.uSharp.value = fxOn ? this.fx.sharp : 0;
    if (fxOn && this.fx.ao > 0) {
      const au = this.aoMat.uniforms;
      au.uRadius.value = this.fx.aoRadius;
      au.uProjScale.value = this.vh / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
      this.fs(this.aoMat, this.rtAO);
      const bu2 = this.aoBlurMat.uniforms;
      bu2.uAO.value = this.rtAO.texture;
      (bu2.uDir.value as THREE.Vector2).set(1 / this.rtAO.width, 0);
      this.fs(this.aoBlurMat, this.rtAO2);
      bu2.uAO.value = this.rtAO2.texture;
      (bu2.uDir.value as THREE.Vector2).set(0, 1 / this.rtAO.height);
      this.fs(this.aoBlurMat, this.rtAO);
    }

    this.brightMat.uniforms.uScene.value = this.rtScene.texture;
    this.fs(this.brightMat, this.rtA);
    const bu = this.blurMat.uniforms;
    const hw = this.rtA.width;
    const hh = this.rtA.height;
    bu.uTex.value = this.rtA.texture;
    (bu.uDir.value as THREE.Vector2).set(1 / hw, 0);
    this.fs(this.blurMat, this.rtB);
    bu.uTex.value = this.rtB.texture;
    (bu.uDir.value as THREE.Vector2).set(0, 1 / hh);
    this.fs(this.blurMat, this.rtA);
    bu.uTex.value = this.rtA.texture;
    (bu.uDir.value as THREE.Vector2).set(2 / hw, 0);
    this.fs(this.blurMat, this.rtQ2);
    bu.uTex.value = this.rtQ2.texture;
    (bu.uDir.value as THREE.Vector2).set(0, 2 / hh);
    this.fs(this.blurMat, this.rtQ1);

    const pu = this.postMat.uniforms;
    pu.uFrame.value = this.frame;
    pu.uHurt.value = v.hurt;
    (pu.uHurtDir.value as THREE.Vector2).set(v.hurtDir[0], v.hurtDir[1]);
    (pu.uFlash.value as THREE.Vector4).set(v.flash[0], v.flash[1], v.flash[2], v.flash[3]);
    pu.uFade.value = v.fade;
    gl.setViewport(0, 0, this.cw, this.ch);
    this.fs(this.postMat, null);
  }

  private _focus = new THREE.Vector3();
  private groundFocus() {
    const e = this.camera.matrixWorld.elements;
    const fx = -e[8];
    const fy = -e[9];
    const fz = -e[10];
    const p = this.camera.position;
    if (fy < -0.2) {
      const t = -p.y / fy;
      return this._focus.set(p.x + fx * t, 0, p.z + fz * t);
    }
    const l = Math.hypot(fx, fz) || 1;
    return this._focus.set(p.x + (fx / l) * 10, 0, p.z + (fz / l) * 10);
  }

  private mirror() {
    const cam = this.camera;
    const rc = this.reflCam;
    const rot = new THREE.Matrix4().extractRotation(cam.matrixWorld);
    const fwd = new THREE.Vector3(0, 0, -1).applyMatrix4(rot);
    const up = new THREE.Vector3(0, 1, 0).applyMatrix4(rot);
    rc.position.set(cam.position.x, -cam.position.y, cam.position.z);
    rc.up.set(up.x, -up.y, up.z);
    rc.lookAt(rc.position.x + fwd.x, rc.position.y - fwd.y, rc.position.z + fwd.z);
    rc.near = cam.near;
    rc.far = cam.far;
    rc.updateMatrixWorld(true);
    rc.projectionMatrix.copy(cam.projectionMatrix);
    rc.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    this.reflMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.reflMat.multiply(rc.projectionMatrix);
    this.reflMat.multiply(rc.matrixWorldInverse);
  }

  get themeKey() {
    return this.theme?.key;
  }
}

function doorGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(CELL, DOOR_H, 0.28);
  const n = g.getAttribute('position').count;
  g.setAttribute('layer', new THREE.Float32BufferAttribute(new Array(n).fill(L.door), 1));
  g.setAttribute('ceilH', new THREE.Float32BufferAttribute(new Array(n).fill(DOOR_H), 1));
  g.setAttribute('wet', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1));
  g.setAttribute('alt', new THREE.Float32BufferAttribute(new Array(n).fill(-1), 1));
  return g;
}
