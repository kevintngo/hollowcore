export const CELL = 3;
export const CORRIDOR_H = 3.2;
export const DOOR_H = 3.2;

export const enum C {
  Solid = 0,
  Open = 1,
  Block = 2,
  Door = 3,
}

export type RoomKind = 'start' | 'combat' | 'hall' | 'loot' | 'exit' | 'boss' | 'corridor';

export type EnemyKind = 'warden' | 'skitter' | 'kite' | 'ox' | 'doll' | 'spindle' | 'matriarch' | 'sentry' | 'bulwark' | 'mortar' | 'gnat' | 'lancer' | 'tick' | 'ram' | 'auger' | 'brood';

export interface Spawn {
  kind: EnemyKind;
  x: number;
  z: number;
  elite?: boolean;
}

export interface Room {
  id: number;
  kind: RoomKind;
  x: number;
  z: number;
  w: number;
  h: number;
  ceil: number;
  style: number;
  doors: number[];
  waves: Spawn[][];
  state: 'idle' | 'locked' | 'clear';
  seen: boolean;
  cells: number[];
  cx: number;
  cz: number;
}

export interface Door {
  id: number;
  cx: number;
  cz: number;
  axis: 'x' | 'z';
  rooms: number[];
  open: number;
  locked: boolean;
  idle: number;
}

export interface Light {
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  radius: number;
  flicker?: number;
  pool?: boolean;
}

export type PickupKind = 'health' | 'healthBig' | 'armor' | 'armorBig' | 'ammoBullets' | 'ammoShells' | 'ammoCells' | 'wKestrel' | 'wBreaker' | 'wLance' | 'pRapid' | 'pSpread' | 'pVolt' | 'pBlaze';

export interface PickupSpot {
  kind: PickupKind;
  x: number;
  z: number;
}

export interface PropSpot {
  key: string;
  x: number;
  z: number;
  solid: number;
  h: number;
  hang?: number;
  box?: [number, number, number];
  rot?: number;
  v?: number;
  wall?: boolean;
}

export interface Decal {
  key: string;
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  h: number;
  glow: number;
}

export interface Fixture {
  x: number;
  y: number;
  z: number;
  axis: 'x' | 'z';
  len: number;
  r: number;
  g: number;
  b: number;
}

export interface FloorPlan {
  seed: number;
  depth: number;
  w: number;
  h: number;
  cell: Uint8Array;
  region: Int16Array;
  ceil: Float32Array;
  blockH: Float32Array;
  floorTex: Uint8Array;
  water: Uint8Array;
  rooms: Room[];
  doors: Door[];
  lights: Light[];
  fixtures: Fixture[];
  decals: Decal[];
  props: PropSpot[];
  pickups: PickupSpot[];
  start: { x: number; z: number; yaw: number };
  exit: { x: number; z: number; room: number };
  boss: boolean;
}
