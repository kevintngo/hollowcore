import * as THREE from 'three';
import type { Anim, Frame } from './sprites';
import type { DecalRect } from '../world/mesh';
import type { GunId } from '../data/defs';
import { L } from '../data/themes';

const BASE = import.meta.env.BASE_URL + 'assets/';

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('could not load ' + url));
    im.src = url;
  });
}

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('could not load ' + url);
  return (await r.json()) as T;
}

let maxAniso = 4;
export function setMaxAnisotropy(n: number) {
  maxAniso = n;
}

function pageTexture(im: HTMLImageElement, mips = true): THREE.Texture {
  const t = new THREE.Texture(im);
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = mips ? Math.min(4, maxAniso) : 1;
  t.needsUpdate = true;
  return t;
}

interface PageInfo {
  file: string;
  w: number;
  h: number;
}

export interface WorldAtlas {
  pages: THREE.Texture[];
  anims: Record<string, Anim>;
}

function animFor(key: string, frames: Frame[]): Anim {
  let fps = 12;
  let loop = false;
  if (/_(walk|fly)_/.test(key) || key.endsWith('_idle')) {
    fps = 10;
    loop = true;
  } else if (key.endsWith('_hit')) fps = 16;
  else if (key.endsWith('_death')) fps = 12;
  else if (key.startsWith('fx_')) {
    fps = key === 'fx_boom' ? 16 : 20;
    loop = key === 'fx_bolt' || key === 'fx_orb' || key === 'fx_slug';
  }
  return { frames, dur: frames.length / fps, loop };
}

export async function loadWorldAtlas(half: boolean, progress: (pages: number) => void): Promise<WorldAtlas> {
  const data = await json<{ pages: PageInfo[]; anims: Record<string, number[][]> }>(BASE + 'atlas/world.json');
  const pages = await Promise.all(
    data.pages.map(async (p) => {
      const im = await loadImage(BASE + 'atlas/' + p.file + (half ? '@half' : '') + '.webp');
      progress(data.pages.length);
      return pageTexture(im);
    }),
  );
  const anims: Record<string, Anim> = {};
  for (const [key, rows] of Object.entries(data.anims)) {
    const frames: Frame[] = rows.map((r) => ({ page: r[0], u0: r[1], v0: r[2], u1: r[3], v1: r[4], w: r[5], h: r[6], ax: r[7], ay: r[8] }));
    anims[key] = animFor(key, frames);
  }
  return { pages, anims };
}

export async function loadTopDownAtlas(half: boolean, pageOffset: number): Promise<WorldAtlas> {
  const data = await json<{ pages: PageInfo[]; anims: Record<string, number[][]> }>(BASE + 'atlas/topdown.json');
  const pages = await Promise.all(data.pages.map(async (p) => pageTexture(await loadImage(BASE + 'atlas/' + p.file + (half ? '@half' : '') + '.webp'))));
  const anims: Record<string, Anim> = {};
  for (const [key, rows] of Object.entries(data.anims)) {
    const frames: Frame[] = rows.map((r) => ({ page: pageOffset + r[0], u0: r[1], v0: r[2], u1: r[3], v1: r[4], w: r[5], h: r[6], ax: r[7], ay: r[8] }));
    anims[key] = { frames, dur: 1, loop: false };
  }
  return { pages, anims };
}

export const ZONE_LAYERS = 13;

export function loadZoneTextures(dir: string, half: boolean, progress: () => void): Promise<THREE.DataArrayTexture> {
  const urls = Array.from({ length: ZONE_LAYERS }, (_, i) => `${BASE}tex/${dir}/${String(i).padStart(2, '0')}${half ? '@half' : ''}.webp`);
  return loadLayers(urls, half ? 512 : 1024, progress, { 12: 7 });
}

export function surfaceTones(t: THREE.DataArrayTexture): Record<string, [number, number, number]> {
  const { data, width: w, height: h } = t.image as unknown as { data: Uint8Array; width: number; height: number };
  const avg = (...layers: number[]): [number, number, number] => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (const l of layers) {
      const o = l * w * h * 4;
      for (let y = 3; y < h; y += 16) {
        for (let x = 5; x < w; x += 16) {
          const i = o + (y * w + x) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n++;
        }
      }
    }
    return [r / n / 255, g / n / 255, b / n / 255];
  };
  return { wall: avg(L.wall, L.wall2), block: avg(L.block), door: avg(L.door), floor: avg(L.floor, L.floor2) };
}

export function loadPropTextures(count: number, half: boolean): Promise<THREE.DataArrayTexture> {
  const urls = Array.from({ length: count }, (_, i) => `${BASE}props/${String(i).padStart(2, '0')}${half ? '@half' : ''}.webp`);
  return loadLayers(urls, half ? 256 : 512, () => {});
}

async function loadLayers(urls: string[], size: number, progress: () => void, stand: Record<number, number> = {}): Promise<THREE.DataArrayTexture> {
  const n = urls.length;
  const got = await Promise.all(
    urls.map(async (u, i) => {
      const im = await (i in stand ? loadImage(u).catch(() => null) : loadImage(u));
      progress();
      return im;
    }),
  );
  const ims = got.map((im, i) => im ?? got[stand[i]]!);
  const data = new Uint8Array(size * size * 4 * n);
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  ims.forEach((im, i) => {
    g.clearRect(0, 0, size, size);
    g.drawImage(im, 0, 0, size, size);
    data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
  });
  const t = new THREE.DataArrayTexture(data, size, size, n);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = Math.min(8, maxAniso);
  t.flipY = false;
  flipLayers(data, size, n);
  t.needsUpdate = true;
  return t;
}

function flipLayers(data: Uint8Array, size: number, layers: number) {
  const row = size * 4;
  const tmp = new Uint8Array(row);
  for (let l = 0; l < layers; l++) {
    const base = l * size * row;
    for (let y = 0; y < size / 2; y++) {
      const a = base + y * row;
      const b = base + (size - 1 - y) * row;
      tmp.set(data.subarray(a, a + row));
      data.copyWithin(a, b, b + row);
      data.set(tmp, b);
    }
  }
}

export interface Decals {
  tex: THREE.Texture;
  rects: Record<string, DecalRect & { aspect: number }>;
}

export async function loadDecals(half: boolean): Promise<Decals> {
  const data = await json<{ page: PageInfo; rects: Record<string, DecalRect & { aspect: number }> }>(BASE + 'atlas/decals.json');
  const im = await loadImage(BASE + 'atlas/' + data.page.file + (half ? '@half' : '') + '.webp');
  return { tex: pageTexture(im), rects: data.rects };
}

export async function loadFloorDecals(half: boolean): Promise<{ tex: THREE.Texture; rects: Record<string, number[]> } | null> {
  try {
    const data = await json<{ size: number; rects: Record<string, number[]> }>(BASE + 'atlas/floor_decals.json');
    const im = await loadImage(BASE + 'atlas/floor_decals' + (half ? '@half' : '') + '.webp');
    return { tex: pageTexture(im), rects: data.rects };
  } catch {
    return null;
  }
}

export interface ViewFrame {
  page: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface GunView {
  pages: THREE.Texture[];
  fire: ViewFrame[];
  reload: ViewFrame[];
}

let viewIndex: Promise<Record<string, { pages: PageInfo[]; anims: Record<string, number[][]> }>> | null = null;
const gunCache = new Map<GunId, Promise<GunView>>();

export function loadGunView(gun: GunId, half: boolean): Promise<GunView> {
  const hit = gunCache.get(gun);
  if (hit) return hit;
  const p = (async () => {
    viewIndex ??= json(BASE + 'atlas/view.json');
    const idx = (await viewIndex)[gun];
    const pages = await Promise.all(idx.pages.map(async (pg) => pageTexture(await loadImage(BASE + 'atlas/' + pg.file + (half ? '@half' : '') + '.webp'), false)));
    const conv = (rows: number[][]): ViewFrame[] =>
      rows.map((r) => ({ page: r[0], u0: r[1], v0: r[2], u1: r[3], v1: r[4], x0: r[5], y0: r[6], x1: r[7], y1: r[8] }));
    return { pages, fire: conv(idx.anims.fire), reload: conv(idx.anims.reload) };
  })();
  gunCache.set(gun, p);
  return p;
}

export interface Faces {
  image: HTMLImageElement;
  cell: number;
  cols: number;
  anims: Record<string, number[]>;
}

export async function loadFaces(): Promise<Faces> {
  const data = await json<{ cell: number; cols: number; anims: Record<string, number[]> }>(BASE + 'atlas/faces.json');
  const image = await loadImage(BASE + 'atlas/faces.webp');
  return { image, ...data };
}

export function makeNoiseTexture(): THREE.DataTexture {
  const N = 128;
  const data = new Uint8Array(N * N * 4);
  const lattice = (seed: number, f: number) => {
    const g = new Float32Array(f * f);
    let s = seed;
    for (let i = 0; i < g.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      g[i] = s / 4294967296;
    }
    return (x: number, y: number) => {
      const fx = (x / N) * f;
      const fy = (y / N) * f;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const at = (i: number, j: number) => g[((j % f) + f) % f * f + (((i % f) + f) % f)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      return a + (b - a) * sy;
    };
  };
  const n1 = lattice(7, 4);
  const n2 = lattice(19, 8);
  const n3 = lattice(31, 16);
  const m1 = lattice(43, 8);
  const m2 = lattice(59, 8);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      data[k] = Math.round((n1(x, y) * 0.55 + n2(x, y) * 0.3 + n3(x, y) * 0.15) * 255);
      data[k + 1] = Math.round(m1(x, y) * 255);
      data[k + 2] = Math.round(m2(x, y) * 255);
      data[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
