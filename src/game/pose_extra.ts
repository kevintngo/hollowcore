import * as THREE from 'three';
import type { Actor } from '../render/cast';
import type { Foe } from './foes';

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const wrap = (x: number) => x - Math.round(x / TAU) * TAU;

interface Carry {
  t: number;
  dt: number;
  x: number;
  z: number;
  face: number;
  roll: number;
  spin: number;
  trackL: number;
  trackR: number;
}
const carried = new WeakMap<Foe, Carry>();

function carry(f: Foe, t: number) {
  let c = carried.get(f);
  if (!c) carried.set(f, (c = { t, dt: 0, x: f.x, z: f.z, face: f.face, roll: 0, spin: 0, trackL: 0, trackR: 0 }));
  c.dt = Math.min(0.1, Math.max(0, t - c.t));
  c.t = t;
  return c;
}

function travel(c: Carry, f: Foe) {
  const dx = f.x - c.x;
  const dz = f.z - c.z;
  const turn = wrap(f.face - c.face);
  c.x = f.x;
  c.z = f.z;
  c.face = f.face;
  if (Math.abs(dx) + Math.abs(dz) > 3) return { fwd: 0, turn: 0 };
  return { fwd: dx * Math.cos(f.face) + dz * Math.sin(f.face), turn: Math.abs(turn) < 1 ? turn : 0 };
}

const flinch = (f: Foe) => (f.state === 'hit' ? Math.sin(Math.min(1, f.t / 0.36) * Math.PI) : 0);

export function poseExtra(a: Actor, f: Foe, t: number): boolean {
  switch (f.kind) {
    case 'tick':
      poseTick(a, f, t);
      return true;
    case 'ram':
      poseRam(a, f, t);
      return true;
    case 'auger':
      poseAuger(a, f, t);
      return true;
    case 'brood':
      poseBrood(a, f, t);
      return true;
    default:
      return false;
  }
}

const TICK_LEGS = [
  ['FL', 1, 0],
  ['MR', -1, 0],
  ['BL', 1, 0],
  ['FR', -1, 0.5],
  ['ML', 1, 0.5],
  ['BR', -1, 0.5],
] as const;

function poseTick(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const seed = f.homeX * 1.31 + f.homeZ * 0.77;
  const arm = f.state === 'attack' ? ease(f.pose) : 0;
  const k = clamp((f.moveSp - 0.4) / 1.6, 0, 1);
  const hit = flinch(f);
  for (const [leg, s, off] of TICK_LEGS) {
    const ph = (f.walkPh + off) * TAU;
    const sw = Math.sin(ph) * 0.38 * k;
    const lift = Math.max(0, Math.cos(ph)) * 0.42 * k;
    const idle = (1 - k) * 0.05 * Math.sin(t * 2.3 + seed + off * 7);
    B['leg_' + leg].rotation.set(0, -s * sw + idle, s * (lift + 0.2 * arm + 0.12 * hit));
  }
  B.body.position.y += Math.abs(Math.sin(f.walkPh * TAU * 2)) * 0.018 * k - 0.015 * arm;
  B.body.rotation.set(-0.03 * arm + 0.015 * arm * Math.sin(t * 70), 0, 0.02 * arm * Math.sin(t * 61 + 1));
  B.head.rotation.set(0.15 * arm - 0.2 * hit, (1 - arm) * 0.25 * Math.sin(t * 0.9 + seed), 0);
  const blink = f.state === 'attack' ? (f.flash > 0.25 ? 1 : 0) : 0.5 + 0.5 * Math.sin(t * 3 + seed);
  B.lamp.scale.setScalar(1 + 0.12 * blink + 0.45 * arm * blink);
}

const RAM_R = 0.52;

function poseRam(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const s = a.group.scale.x;
  const c = carry(f, t);
  const { fwd } = travel(c, f);
  const atk = f.state === 'attack';
  const rev = atk ? f.pose2 : 0;
  const lean = atk ? ease(f.pose) : 0;
  const shake = rev * (1 - lean);
  const hit = flinch(f);
  const daze = f.stunT > 0 ? 1 : 0;
  c.roll += fwd / (RAM_R * s) + c.dt * 26 * shake;
  B.wheel.rotation.x = c.roll;
  const k = clamp(f.moveSp / 3, 0, 1);
  B.frame.rotation.set(0, 0, 0.02 * shake * Math.sin(t * 47));
  const pitch = 0.2 * lean + 0.05 * k - 0.14 * shake + 0.015 * Math.sin(t * 1.7) * (1 - k) - 0.2 * hit + 0.08 * daze;
  B.body.rotation.set(pitch, 0, 0.05 * Math.sin(t * 13) * hit + 0.08 * daze * Math.sin(t * 9));
  B.body.position.y += 0.015 * shake * (1 + Math.sin(t * 53)) + 0.75 * Math.max(0, pitch);
}

function poseAuger(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const s = a.group.scale.x;
  const c = carry(f, t);
  const u = f.under;
  const digging = f.state === 'dig';
  const sinking = digging && f.fired === 0;
  const rising = digging && f.fired === 3;
  const rear = f.state === 'attack' ? ease(f.pose) : 0;
  const k = clamp(f.moveSp / 2, 0, 1);
  const hit = flinch(f);
  c.spin += c.dt * (digging ? 34 : f.state === 'attack' ? 14 : 3 + 10 * k);
  B.drill.rotation.z = c.spin;
  const ph = f.walkPh * TAU;
  const amp = digging ? 0.6 : 0.45 * k;
  const pl = digging ? t * 16 : ph;
  B.claw_L.rotation.x = -amp * (0.5 + 0.5 * Math.sin(pl)) - 0.55 * rear;
  B.claw_R.rotation.x = -amp * (0.5 - 0.5 * Math.sin(pl)) - 0.55 * rear;
  B.tail.rotation.y = 0.28 * Math.sin(t * 2.2 + f.homeX) * (1 - rear) + 0.2 * Math.sin(ph) * k;
  const dive = sinking ? 0.5 * Math.sin(u * Math.PI) : rising ? -0.6 * Math.sin(u * Math.PI) : 0;
  B.body.rotation.set(dive - 0.28 * rear - 0.18 * hit - 0.02 * (0.5 + 0.5 * Math.sin(t * 1.5)) * (1 - k), 0, 0.03 * Math.sin(ph) * k);
  B.body.position.y += 0.2 * rear + 0.13 * hit + 0.02 * (1 - k) + 0.02 * k;
  a.group.position.y -= u * 1.05 * s;
}

const TRACK_P = 0.12;

function poseBrood(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const s = a.group.scale.x;
  const c = carry(f, t);
  const { fwd, turn } = travel(c, f);
  c.trackL += (fwd + turn * 0.6 * s) / s;
  c.trackR += (fwd - turn * 0.6 * s) / s;
  B.track_L.position.z += ((c.trackL % TRACK_P) + TRACK_P) % TRACK_P;
  B.track_R.position.z += ((c.trackR % TRACK_P) + TRACK_P) % TRACK_P;
  const open = ease(f.pose);
  B.door_L.rotation.z = -open * 1.75;
  B.door_R.rotation.z = open * 1.75;
  const k = clamp(f.moveSp / 1.4, 0, 1);
  const hit = flinch(f);
  const pitch = 0.02 * Math.sin(t * 4.5) * k - 0.06 * hit + 0.025 * open;
  const roll = 0.015 * Math.sin(t * 3.7) * k;
  B.hull.rotation.set(pitch, 0, roll);
  B.hull.position.y += 0.012 * (1 + Math.sin(t * 9)) * k + 0.008 * (1 + Math.sin(t * 2 + f.homeX)) * (1 - k) + 0.95 * Math.abs(pitch) + 0.75 * Math.abs(roll);
  const rel = f.awake ? clamp(wrap(Math.atan2(f.lz - f.z, f.lx - f.x) - f.face), -1.3, 1.3) : 0.5 * Math.sin(t * 0.5 + f.homeZ);
  B.head.rotation.y = -rel;
}
