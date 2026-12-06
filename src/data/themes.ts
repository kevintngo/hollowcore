export type RGB = [number, number, number];

export const L = {
  wall: 0,
  wallUp: 1,
  floor: 2,
  ceil: 3,
  cWall: 4,
  cFloor: 5,
  door: 6,
  block: 7,
  wall2: 8,
  floor2: 9,
  elev: 10,
  pillar: 11,
  blockTop: 12,
} as const;
export interface RoomStyle {
  name: string;
  wall: number;
  wallUp: number;
  floor: number;
  ceil: number;
  blocks?: 'rows' | 'islands' | 'ring';
  blockH?: [number, number];
  pillars?: boolean;
  water?: boolean;
  props: string[];
  wallProps: string[];
  clutter: string[];
  signs: string[];
  minSize: number;
}

export type ZoneKey = 'market' | 'transit' | 'servers' | 'hydro' | 'labs' | 'core';

export interface Theme {
  key: ZoneKey;
  name: string;
  dir: string;
  styles: RoomStyle[];
  ceil: [number, number];
  fog: RGB;
  fogDensity: number;
  ambient: RGB;
  fixture: RGB;
  neon: RGB[];
  emergency: RGB;
  wet: number;
  grime: RGB;
  patch: number;
  patchWet: boolean;
  mist: number;
  mistCol: RGB;
  grade: { lift: RGB; gain: RGB; sat: number };
  music: string;
}

const S = (name: string, o: Partial<RoomStyle> & Pick<RoomStyle, 'props' | 'signs'>): RoomStyle => ({
  name,
  wall: L.wall,
  wallUp: L.wallUp,
  floor: L.floor,
  ceil: L.ceil,
  wallProps: [],
  clutter: [],
  minSize: 5,
  ...o,
});

export const THEMES: Theme[] = [
  {
    key: 'market',
    name: 'DROWNED MARKET',
    dir: 'market',
    ceil: [5.5, 8.5],
    styles: [
      S('stalls', { blocks: 'islands', blockH: [1.0, 1.2], props: ['crate', 'boxes', 'drum', 'foodcart', 'diner', 'diner'], wallProps: ['vending'], clutter: ['cone', 'stool', 'bags'], signs: ['neon_ramen', 'neon_tea', 'neon_night', 'neon_pharm', 'poster_a', 'poster_b'], minSize: 6 }),
      S('flooded', { wall: L.wall2, floor: L.floor2, water: true, pillars: true, props: ['crate', 'drum', 'cart', 'boxes', 'foodcart'], wallProps: ['vending'], clutter: ['bags'], signs: ['neon_night', 'neon_game', 'neon_tea', 'poster_a'], minSize: 7 }),
      S('arcade', { wall: L.wall2, pillars: true, props: ['crate', 'boxes', 'cart', 'diner'], wallProps: ['vending', 'vending', 'locker'], clutter: ['stool', 'cone'], signs: ['neon_game', 'neon_ramen', 'screen_ad', 'poster_b'], minSize: 5 }),
    ],
    fog: [0.06, 0.11, 0.115],
    fogDensity: 0.03,
    ambient: [0.11, 0.15, 0.155],
    fixture: [0.85, 0.98, 0.92],
    neon: [[1.0, 0.25, 0.62], [0.25, 0.95, 0.85], [1.0, 0.55, 0.18]],
    emergency: [1.0, 0.18, 0.12],
    wet: 0.75,
    grime: [0.66, 0.7, 0.55], patch: 0.3, patchWet: true,
    mist: 0.4, mistCol: [0.8, 0.95, 0.9],
    grade: { lift: [0.01, 0.02, 0.025], gain: [0.98, 1.02, 1.02], sat: 1.0 },
    music: 'market',
  },
  {
    key: 'transit',
    name: 'RIVERGATE STATION',
    dir: 'transit',
    ceil: [5.0, 8.0],
    styles: [
      S('concourse', { pillars: true, props: ['barrier', 'boxes', 'bench', 'barrier', 'bench'], wallProps: ['seat', 'ticket', 'vending', 'locker'], clutter: ['cone', 'bags', 'luggage'], signs: ['transit_name', 'transit_exit', 'transit_map', 'screen_ad', 'poster_a'], minSize: 6 }),
      S('platform', { wall: L.wall2, floor: L.floor2, blocks: 'rows', blockH: [2.5, 2.6], props: ['barrier', 'bench', 'crate'], wallProps: ['seat', 'seat', 'ticket'], clutter: ['cone', 'luggage'], signs: ['transit_platform', 'transit_name', 'transit_map', 'transit_exit'], minSize: 7 }),
      S('maintenance', { pillars: true, props: ['crate', 'drum', 'cart', 'barrier'], wallProps: ['valve', 'electric', 'locker'], clutter: ['cables', 'cone'], signs: ['transit_exit', 'stencil', 'hazard', 'poster_a'], minSize: 5 }),
    ],
    fog: [0.07, 0.085, 0.095],
    fogDensity: 0.029,
    ambient: [0.12, 0.14, 0.15],
    fixture: [0.88, 0.96, 1.0],
    neon: [[0.3, 0.75, 1.0], [1.0, 0.55, 0.2], [0.35, 1.0, 0.55]],
    emergency: [1.0, 0.2, 0.12],
    wet: 0.35,
    grime: [0.62, 0.6, 0.58], patch: 0.18, patchWet: true,
    mist: 0.2, mistCol: [0.9, 0.9, 0.95],
    grade: { lift: [0.01, 0.015, 0.025], gain: [0.98, 1.0, 1.03], sat: 0.95 },
    music: 'transit',
  },
  {
    key: 'servers',
    name: 'SERVER CATACOMBS',
    dir: 'servers',
    ceil: [5.0, 7.5],
    styles: [
      S('aisles', { blocks: 'rows', blockH: [2.3, 2.6], props: ['console', 'cart', 'reel'], wallProps: ['rack', 'electric', 'cooler'], clutter: ['cables'], signs: ['screen_code', 'screen_map', 'stencil'], minSize: 6 }),
      S('shrine', { wall: L.wall2, floor: L.floor2, pillars: true, props: ['console', 'crate'], wallProps: ['rack'], clutter: ['candles', 'cables'], signs: ['banner_a', 'banner_b', 'screen_code'], minSize: 7 }),
      S('cold', { floor: L.floor2, blocks: 'ring', blockH: [2.3, 2.6], props: ['console', 'cart', 'boxes', 'reel'], wallProps: ['electric', 'rack', 'cooler', 'cooler'], clutter: ['cables'], signs: ['screen_map', 'stencil'], minSize: 8 }),
    ],
    fog: [0.05, 0.09, 0.085],
    fogDensity: 0.032,
    ambient: [0.09, 0.13, 0.12],
    fixture: [0.75, 1.0, 0.9],
    neon: [[0.35, 1.0, 0.55], [1.0, 0.3, 0.6], [0.4, 0.85, 1.0]],
    emergency: [1.0, 0.2, 0.15],
    wet: 0.35,
    grime: [0.66, 0.68, 0.7], patch: 0, patchWet: false,
    mist: 0.12, mistCol: [0.8, 0.95, 1.0],
    grade: { lift: [0.0, 0.02, 0.015], gain: [0.97, 1.03, 1.0], sat: 0.95 },
    music: 'servers',
  },
  {
    key: 'hydro',
    name: 'HYDROPONIC VAULT',
    dir: 'hydro',
    ceil: [5.5, 8.5],
    styles: [
      S('farm', { blocks: 'rows', blockH: [1.9, 2.2], props: ['plants', 'drum', 'pump'], wallProps: ['valve', 'electric'], clutter: ['hose', 'cables'], signs: ['hydro_grow', 'hydro_tank', 'stencil'], minSize: 7 }),
      S('tanks', { wall: L.wall2, floor: L.floor2, water: true, pillars: true, props: ['tank', 'plants', 'pump', 'tank'], wallProps: ['valve', 'valve', 'electric'], clutter: ['hose'], signs: ['hydro_tank', 'hydro_grow', 'hazard'], minSize: 6 }),
      S('pumps', { props: ['tank', 'pump', 'pump', 'plants'], wallProps: ['valve', 'electric', 'locker'], clutter: ['hose', 'bags'], signs: ['hydro_tank', 'stencil', 'hazard'], minSize: 5 }),
    ],
    fog: [0.065, 0.075, 0.08],
    fogDensity: 0.03,
    ambient: [0.11, 0.13, 0.13],
    fixture: [0.9, 0.86, 0.95],
    neon: [[1.0, 0.35, 0.85], [0.3, 1.0, 0.7], [0.5, 0.75, 1.0]],
    emergency: [1.0, 0.2, 0.15],
    wet: 0.8,
    grime: [0.58, 0.72, 0.56], patch: 0.32, patchWet: true,
    mist: 0.45, mistCol: [0.85, 1.0, 0.9],
    grade: { lift: [0.015, 0.01, 0.02], gain: [1.0, 0.99, 1.02], sat: 1.0 },
    music: 'hydro',
  },
  {
    key: 'labs',
    name: 'RESEARCH WARD B',
    dir: 'labs',
    ceil: [4.6, 7.0],
    styles: [
      S('lab', { blocks: 'islands', blockH: [0.95, 1.0], props: ['specimen', 'console', 'gurney', 'cryo'], wallProps: ['cabinet', 'locker', 'electric'], clutter: ['cables'], signs: ['lab_bio', 'lab_screen', 'lab_clean'], minSize: 6 }),
      S('ward', { wall: L.wall2, floor: L.floor2, pillars: true, props: ['specimen', 'gurney', 'gurney', 'cryo'], wallProps: ['cabinet', 'cabinet'], clutter: ['cables'], signs: ['lab_clean', 'lab_screen', 'lab_bio'], minSize: 7 }),
      S('archive', { blocks: 'rows', blockH: [2.0, 2.2], props: ['console', 'cart', 'boxes'], wallProps: ['cabinet', 'locker'], clutter: ['cables'], signs: ['lab_screen', 'lab_bio', 'stencil'], minSize: 6 }),
    ],
    fog: [0.08, 0.1, 0.11],
    fogDensity: 0.028,
    ambient: [0.15, 0.17, 0.18],
    fixture: [0.86, 1.0, 1.0],
    neon: [[0.3, 1.0, 0.85], [1.0, 0.3, 0.35], [0.6, 0.8, 1.0]],
    emergency: [1.0, 0.18, 0.12],
    wet: 0.15,
    grime: [0.8, 0.8, 0.78], patch: 0, patchWet: false,
    mist: 0.08, mistCol: [0.95, 1.0, 1.05],
    grade: { lift: [0.01, 0.015, 0.02], gain: [0.98, 1.01, 1.02], sat: 0.9 },
    music: 'labs',
  },
  {
    key: 'core',
    name: 'THE HOLLOW CORE',
    dir: 'core',
    ceil: [6.5, 10],
    styles: [
      S('gantry', { pillars: true, props: ['drum', 'crate', 'bollards'], wallProps: ['valve', 'electric', 'canisters'], clutter: ['cables', 'cone'], signs: ['stencil', 'screen_core', 'hazard'], minSize: 6 }),
      S('reactor', { wall: L.wall2, floor: L.floor2, blocks: 'islands', blockH: [1.8, 2.8], props: ['drum', 'tank', 'crate', 'bollards'], wallProps: ['valve', 'canisters'], clutter: ['cables'], signs: ['screen_core', 'hazard', 'stencil'], minSize: 7 }),
    ],
    fog: [0.07, 0.085, 0.095],
    fogDensity: 0.028,
    ambient: [0.12, 0.13, 0.145],
    fixture: [0.8, 0.95, 1.0],
    neon: [[0.35, 1.0, 0.95], [1.0, 0.3, 0.55], [1.0, 0.6, 0.2]],
    emergency: [1.0, 0.15, 0.1],
    wet: 0.55,
    grime: [0.66, 0.56, 0.48], patch: 0.2, patchWet: true,
    mist: 0.25, mistCol: [0.95, 0.9, 0.88],
    grade: { lift: [0.015, 0.015, 0.025], gain: [1.0, 1.0, 1.02], sat: 0.95 },
    music: 'core',
  },
];

export const FLOORS = 9;
export const isBossFloor = (depth: number) => depth % 3 === 0;

const byKey = (k: ZoneKey) => THEMES.find((t) => t.key === k)!;
const TIERS: [ZoneKey, ZoneKey][] = [
  ['market', 'transit'],
  ['servers', 'hydro'],
  ['labs', 'core'],
];

let only: ZoneKey | null = null;
export const forceZone = (k: string | null) => {
  only = THEMES.some((t) => t.key === k) ? (k as ZoneKey) : null;
};

export const themeFor = (depth: number, seed: number) => {
  if (only) return byKey(only);
  if (depth >= FLOORS) return byKey('core');
  const tier = Math.min(TIERS.length - 1, Math.floor((depth - 1) / 3));
  const flip = (seed >>> 3) & 1;
  return byKey(TIERS[tier][(depth + flip + tier) % 2]);
};
