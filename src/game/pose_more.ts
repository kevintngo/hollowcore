import * as THREE from 'three';
import { type Actor, aimBone, setWorldQuat } from '../render/cast';
import { STRIDE as STRIDES, type Foe } from './foes';

const STRIDE = { bulwark: STRIDES.bulwark ?? 1.9, mortar: STRIDES.mortar ?? 1.6, lancer: STRIDES.lancer ?? 2.8 };

const TAU = Math.PI * 2;
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Vector3();
const _pl = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

export function poseMore(a: Actor, f: Foe, t: number): boolean {
  switch (f.kind) {
    case 'sentry':
      poseSentry(a, f, t);
      return true;
    case 'bulwark':
      poseBulwark(a, f, t);
      return true;
    case 'mortar':
      poseMortar(a, f, t);
      return true;
    case 'gnat':
      poseGnat(a, f, t);
      return true;
    case 'lancer':
      poseLancer(a, f, t);
      return true;
    default:
      return false;
  }
}

function at(a: Actor, p: THREE.Vector3, out: THREE.Vector3) {
  return out.copy(p).applyMatrix4(a.group.matrixWorld);
}

function dirW(a: Actor, x: number, y: number, z: number, out: THREE.Vector3) {
  return out.set(x, y, z).applyQuaternion(a.group.quaternion).normalize();
}

function worldQ(a: Actor, q: THREE.Quaternion, out: THREE.Quaternion) {
  return out.copy(a.group.quaternion).multiply(q);
}

function yawPitch(yaw: number, pitch: number, out: THREE.Quaternion) {
  return out.setFromAxisAngle(Y, yaw).multiply(_q2.setFromAxisAngle(X, pitch));
}

const _ls = new THREE.Vector3();
const _ld = new THREE.Vector3();
const _le = new THREE.Vector3();
const _lp = new THREE.Vector3();
const _lt = new THREE.Vector3();
function limb(a: Actor, upper: string, lower: string, end: string, target: THREE.Vector3, pole: THREE.Vector3) {
  const k = a.group.scale.x;
  const A = a.restOf(lower).length() * k;
  const B = a.restOf(end).length() * k;
  const U = a.bone[upper];
  U.getWorldPosition(_ls);
  _ld.copy(target).sub(_ls);
  const want = _ld.length();
  const d = THREE.MathUtils.clamp(want, Math.abs(A - B) + 1e-4, A + B - 1e-4);
  _ld.normalize();
  const x = (A * A - B * B + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(A * A - x * x, 0));
  _lp.copy(pole).addScaledVector(_ld, -pole.dot(_ld)).normalize();
  _le.copy(_ls).addScaledVector(_ld, x).addScaledVector(_lp, h);
  aimBone(U, a.restOf(lower), _lt.copy(_le).sub(_ls));
  _lt.copy(_ls).addScaledVector(_ld, d).sub(_le);
  aimBone(a.bone[lower], a.restOf(end), _lt);
  return Math.max(0, want - d);
}

function travel(a: Actor, f: Foe, out: THREE.Vector3) {
  const sp = Math.hypot(f.vx, f.vz);
  if (sp < 0.05) return out.set(0, 0, 1);
  out.set(f.vx / sp, 0, f.vz / sp).applyQuaternion(_qi.copy(a.group.quaternion).invert());
  out.y = 0;
  return out.normalize();
}

function walkK(f: Foe) {
  const v = f.def.speed || 1;
  return ease((f.moveSp - v * 0.12) / (v * 0.3));
}

const flinch = (f: Foe) => (f.state === 'hit' ? Math.sin(Math.min(1, f.t / 0.36) * Math.PI) : 0);

interface Carry {
  w: number;
  ph: number;
  kick: number;
  shots: number;
}
const carried = new WeakMap<Foe, Carry>();
function carry(f: Foe) {
  let c = carried.get(f);
  if (!c) carried.set(f, (c = { w: -1, ph: 0, kick: 0, shots: 0 }));
  return c;
}

function stepPhase(f: Foe, n: number) {
  const c = carry(f);
  let d = f.walkPh - c.w;
  if (d < 0) d += 1;
  if (c.w < 0 || d > 0.25) c.ph = (f.walkPh * Math.round(n)) % 1;
  else c.ph = (c.ph + d * n) % 1;
  c.w = f.walkPh;
  return c.ph;
}

function step(u: number, duty: number) {
  const w = ((u % 1) + 1) % 1;
  if (w < duty) return { along: 1 - (2 * w) / duty, lift: 0, stand: w / duty, swing: -1 };
  const q = (w - duty) / (1 - duty);
  const e = q * q * q * (q * (6 * q - 15) + 10);
  return { along: -1 + (2 / duty) * (e - (1 - duty) * q), lift: Math.sin(Math.PI * q) ** 2, stand: -1, swing: q };
}

function ankleFor(ground: THREE.Vector3, pin: THREE.Vector3, q: THREE.Quaternion, out: THREE.Vector3) {
  return out.copy(pin).applyQuaternion(q).negate().add(ground);
}

function sinkFor(hip: THREE.Vector3, ankle: THREE.Vector3, reach: number) {
  const dx = ankle.x - hip.x;
  const dz = ankle.z - hip.z;
  return hip.y - ankle.y - Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz));
}

function poseSentry(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const c = carry(f);
  const ph = t + f.homeX * 0.37 + f.homeZ * 0.61;
  const awake = f.awake ? 1 : 0;
  const set = (((f.homeX * 12.9898 + f.homeZ * 78.233) % TAU) + TAU) % TAU;
  B.base.rotation.y = f.face - set;
  if (f.state !== 'attack') c.shots = 0;
  else if (f.pose2 > c.kick + 0.3) c.shots++;
  c.kick = f.pose2;
  const kick = Math.max(0, Math.min(1, f.pose2));
  const right = c.shots % 2 === 1;
  const kR = right ? kick : Math.max(0, kick - 0.7);
  const kL = right ? Math.max(0, kick - 0.7) : kick;
  const pan = (1 - awake) * Math.sin(ph * 0.45) * 0.55;
  B.head.rotation.set(-0.05 * kick - 0.05 * f.punch, set - f.face - f.pose - pan, Math.sin(ph * 31) * f.punch * 0.04);
  const droop = (1 - awake) * 0.12;
  B.barrel_L.position.z -= kL * 0.09;
  B.barrel_R.position.z -= kR * 0.09;
  B.barrel_L.rotation.x = droop;
  B.barrel_R.rotation.x = droop;
  B.eye.rotation.set(0.05 * (1 - awake) * Math.sin(ph * 0.9) + 0.04 * awake, (1 - awake) * 0.4 * Math.sin(ph * 1.3), 0);
}

const BW = {
  hip: 0.18,
  hipY: 1.02,
  reach: 0.9 * 0.97,
  heel: new THREE.Vector3(0, -0.12, -0.13),
  toe: new THREE.Vector3(0, -0.12, 0.245),
  guardL: new THREE.Vector3(0.2, 0.06, 0.45),
  asideL: new THREE.Vector3(0.55, 0.03, 0.2),
  guardR: new THREE.Vector3(-0.45, -0.01, 0.42),
  fireR: new THREE.Vector3(-0.27, -0.12, 0.26),
};

function poseBulwark(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const s = a.group.scale.x;
  const ph = t + f.homeX * 0.31 + f.homeZ * 0.47;
  const k = walkK(f);
  const open = ease(f.pose);
  const hit = flinch(f);
  const m = travel(a, f, _m);
  const lat = Math.abs(m.x);
  const n = 1 + lat + 0.5 * Math.max(0, -m.z);
  const duty = 0.5;
  const A = (duty * STRIDE.bulwark) / (2 * n * s);
  const u = stepPhase(f, n);
  const cyc = u * TAU;
  const fwd = 1 - lat;

  const ankles: THREE.Vector3[] = [];
  const turns: THREE.Quaternion[] = [];
  let sink = 0.05 + 0.03 * k;
  for (const sd of ['L', 'R'] as const) {
    const side = sd === 'L' ? 1 : -1;
    const st = step(u + (sd === 'L' ? 0 : 0.5), duty);
    const ground = new THREE.Vector3(
      mix(side * 0.21, side * (BW.hip + 0.01 + 0.12 * lat) + m.x * A * st.along, k),
      0,
      mix(sd === 'L' ? 0.13 : -0.15, m.z * A * st.along, k),
    );
    let roll: number;
    let onToe: number;
    if (st.stand >= 0) {
      roll = st.stand < 0.18 ? 0.22 * (1 - st.stand / 0.18) : st.stand > 0.6 ? -0.4 * ((st.stand - 0.6) / 0.4) ** 2 : 0;
      onToe = st.stand < 0.4 ? 0 : 1;
    } else {
      roll = mix(-0.4, 0.22, ease(st.swing));
      onToe = 1 - ease(st.swing);
    }
    roll *= k * (0.35 + 0.65 * fwd);
    const turn = side * mix(0.18, 0.06, k);
    const q = yawPitch(turn, -roll, new THREE.Quaternion());
    const heel = ankleFor(_a.copy(BW.heel).setY(0).applyAxisAngle(Y, turn).add(ground), BW.heel, q, _b);
    const toe = ankleFor(_a.copy(BW.toe).setY(0).applyAxisAngle(Y, turn).add(ground), BW.toe, q, _c);
    const ank = heel.lerp(toe, onToe).clone();
    ank.y += 0.14 * k * st.lift;
    ankles.push(ank);
    turns.push(q);
    sink = Math.max(sink, sinkFor(_a.set(side * BW.hip, BW.hipY, 0), ank, BW.reach));
  }
  sink += 0.012 * Math.sin(ph * 1.6) * (1 - k) + 0.035 * k * (0.5 + 0.5 * Math.cos(cyc * 2)) + 0.1 * hit;
  B.pelvis.position.y -= sink;
  B.pelvis.position.x += 0.035 * k * fwd * Math.sin(cyc);
  B.pelvis.rotation.set(0, 0.07 * k * fwd * Math.sin(cyc), -0.035 * k * Math.sin(cyc));
  a.group.updateMatrixWorld(true);
  ['L', 'R'].forEach((sd, i) => {
    limb(a, 'thigh_' + sd, 'shin_' + sd, 'foot_' + sd, at(a, ankles[i], _w), dirW(a, sd === 'L' ? 0.15 : -0.15, 0, 1, _pl));
    setWorldQuat(B['foot_' + sd], worldQ(a, turns[i], _q));
  });

  B.torso.rotation.set(
    0.06 + 0.05 * k + 0.012 * Math.sin(ph * 1.6) * (1 - k) - 0.22 * hit - 0.06 * f.punch,
    -0.07 * k * fwd * Math.sin(cyc) + 0.1 * open,
    0.03 * k * Math.sin(cyc),
  );
  B.head.rotation.set(-0.05 * k + 0.12 * hit, (1 - open) * (1 - k) * 0.3 * Math.sin(ph * 0.4) - 0.1 * open, 0);
  a.group.updateMatrixWorld(true);

  const qs = _q.setFromAxisAngle(Y, open * 1.45 + 0.04 * k * Math.sin(cyc)).multiply(_q2.setFromAxisAngle(X, -0.06 * hit));
  const qShield = worldQ(a, qs, new THREE.Quaternion());
  const wl = B.torso.localToWorld(_a.copy(BW.guardL).lerp(BW.asideL, open));
  wl.y += (sink * 0.7 + 0.09 * k + 0.012 * k * Math.sin(cyc * 2)) * s;
  wl.addScaledVector(dirW(a, 0, 0, 1, _b), 0.04 * k * s);
  limb(a, 'upperarm_L', 'forearm_L', 'hand_L', wl, dirW(a, mix(0.8, 0.25, open), mix(-0.55, -0.35, open), mix(-0.25, -0.9, open), _pl));
  setWorldQuat(B.hand_L, qShield);
  setWorldQuat(B.shield, qShield);

  const wr = B.torso.localToWorld(_a.copy(BW.guardR).lerp(BW.fireR, open));
  wr.y += sink * 0.4 * s;
  limb(a, 'upperarm_R', 'forearm_R', 'hand_R', wr, dirW(a, mix(-0.17, -0.6, open), mix(-0.55, -0.6, open), mix(-0.81, -0.5, open), _pl));
  setWorldQuat(B.hand_R, worldQ(a, yawPitch(0.05 * open, mix(0.14, 0, open) + 0.12 * hit, _q), _q2));
}

const MORTAR_LEGS = [
  { name: 'FL', x: 1, z: 0.5, pair: 0 },
  { name: 'BR', x: -1, z: -0.34, pair: 0 },
  { name: 'FR', x: -1, z: 0.5, pair: 0.5 },
  { name: 'BL', x: 1, z: -0.34, pair: 0.5 },
] as const;

function poseMortar(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const s = a.group.scale.x;
  const ph = t + f.homeX * 0.29 + f.homeZ * 0.53;
  const k = walkK(f);
  const raise = ease(f.pose2);
  const kick = Math.max(0, Math.min(1, f.pose));
  const hit = flinch(f);
  const m = travel(a, f, _m);
  const N = 2;
  const duty = 0.6;
  const A = (duty * STRIDE.mortar) / (2 * N * s);
  const u = (f.walkPh * N) % 1;
  const cyc = u * TAU;

  const land = Math.max(0, Math.cos(cyc * 2));
  B.hull.position.y += -0.05 * raise - 0.05 * kick + 0.012 * Math.sin(ph * 1.3) * (1 - k) - 0.025 * k * land - 0.05 * hit;
  B.hull.rotation.set(-0.04 * raise + 0.035 * kick + 0.015 * k * Math.sin(cyc * 2) - 0.07 * hit, 0, 0.03 * k * Math.sin(cyc));
  a.group.updateMatrixWorld(true);
  for (const L of MORTAR_LEGS) {
    const st = step(u + L.pair, duty);
    const g = _a.set(L.x * 0.6 * (1 + 0.07 * raise) + m.x * A * st.along * k, 0.12 + 0.1 * k * st.lift, L.z * (1 + 0.04 * raise) + m.z * A * st.along * k);
    limb(a, 'leg_' + L.name, 'shin_' + L.name, 'foot_' + L.name, at(a, g, _w), dirW(a, L.x * 0.35, 0.25, -1, _pl));
    setWorldQuat(B['foot_' + L.name], a.group.quaternion);
  }
  B.tube.rotation.x = -1.08 * raise;
  B.barrel.position.z -= 0.1 * kick;
  B.sensor.rotation.set(-0.12 * raise + 0.04 * Math.sin(ph * 0.8) * (1 - raise), (1 - raise) * 0.32 * Math.sin(ph * 0.55), 0);
}

function poseGnat(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const seed = f.homeX * 1.37 + f.homeZ * 0.71 + f.x * 0.2;
  const att = f.state === 'attack' ? 1 : 0;
  const hz = 8.5 + 3 * att + 1.5 * Math.sin(seed * 3.1);
  const wb = TAU * hz * t + seed * 5.3;
  const flap = 0.2 + 0.6 * Math.sin(wb);
  B.wing_L.rotation.set(0, 0.12 * Math.cos(wb), flap);
  B.wing_R.rotation.set(0, -0.12 * Math.cos(wb), -flap);
  B.body.position.y += 0.03 * Math.sin(t * 3.3 + seed) + 0.01 * Math.sin(wb);
  _m.set(f.vx, 0, f.vz).applyQuaternion(_qi.copy(a.group.quaternion).invert());
  const pitch = THREE.MathUtils.clamp(_m.z * 0.07, -0.25, 0.35) + 0.22 * att + 0.03 * Math.sin(t * 2.3 + seed);
  const bank = THREE.MathUtils.clamp(-_m.x * 0.09, -0.45, 0.45);
  const wob = f.state === 'hit' ? Math.sin(f.t * 38) * 0.5 * (1 - Math.min(1, f.t / 0.36)) : 0;
  B.body.rotation.set(pitch, 0.05 * Math.sin(t * 1.7 + seed), bank + wob + f.punch * 0.3 * Math.sin(t * 40));
}

const LN = {
  hip: 0.11,
  hipY: 1.22,
  reach: 0.974 * 0.97,
  claw: new THREE.Vector3(0, -0.4, 0.4),
  carryR: new THREE.Vector3(-0.16, -0.12, 0.22),
  shoulderR: new THREE.Vector3(-0.03, -0.11, 0.52),
  fore: new THREE.Vector3(0, -0.01, 0.3),
};

function poseLancer(a: Actor, f: Foe, t: number) {
  const B = a.bone;
  const s = a.group.scale.x;
  const ph = t + f.homeX * 0.41 + f.homeZ * 0.23;
  const k = walkK(f);
  const aim = ease(f.pose);
  const hit = flinch(f);
  const bd = Math.atan2(Math.sin(f.beamA - f.face), Math.cos(f.beamA - f.face));
  const lock = f.state === 'attack' ? THREE.MathUtils.clamp((1.5 - f.t) / 0.35, 0, 1) * aim : 0;
  const hold = THREE.MathUtils.clamp(bd, -0.6, 0.6) * lock;
  const m = travel(a, f, _m);
  const lat = Math.abs(m.x);
  const n = 1 + 0.8 * lat + 0.4 * Math.max(0, -m.z);
  const duty = 0.5;
  const A = (duty * STRIDE.lancer) / (2 * n * s);
  const u = stepPhase(f, n);
  const cyc = u * TAU;
  const fwd = 1 - lat;

  const ankles: THREE.Vector3[] = [];
  const turns: THREE.Quaternion[] = [];
  let sink = 0.03 + 0.03 * k + 0.05 * aim;
  for (const sd of ['L', 'R'] as const) {
    const side = sd === 'L' ? 1 : -1;
    const st = step(u + (sd === 'L' ? 0 : 0.5), duty);
    const sx = side * mix(0.14, 0.17, aim);
    const sz = sd === 'L' ? mix(-0.02, 0.06, aim) : mix(-0.24, -0.3, aim);
    const ground = new THREE.Vector3(
      mix(sx, side * (LN.hip + 0.02 + 0.13 * lat) + m.x * A * st.along, k),
      0,
      mix(sz, -0.06 + m.z * A * st.along, k),
    );
    const tip = st.stand >= 0 ? (st.stand > 0.55 ? 0.5 * ((st.stand - 0.55) / 0.45) ** 2 : 0) : mix(0.5, 0, ease(st.swing)) + 0.45 * Math.sin(Math.PI * st.swing);
    const turn = side * mix(0.1, 0.04, k) + (sd === 'L' ? -0.25 : 0.1) * aim;
    const q = yawPitch(turn, tip * k, new THREE.Quaternion());
    ground.y = 0.17 * k * st.lift;
    const ank = ankleFor(_a.copy(LN.claw).setY(0).applyAxisAngle(Y, turn).add(ground), LN.claw, q, new THREE.Vector3());
    ankles.push(ank);
    turns.push(q);
    sink = Math.max(sink, sinkFor(_a.set(side * LN.hip, LN.hipY, 0), ank, LN.reach));
  }
  B.pelvis.position.y -= sink + 0.01 * Math.sin(ph * 1.4) * (1 - k) + 0.03 * k * (0.5 + 0.5 * Math.cos(cyc * 2)) + 0.07 * hit;
  B.pelvis.position.x += 0.03 * k * fwd * Math.sin(cyc);
  B.pelvis.rotation.set(0, 0.1 * k * fwd * Math.sin(cyc) - 0.15 * aim, -0.03 * k * Math.sin(cyc));
  a.group.updateMatrixWorld(true);
  ['L', 'R'].forEach((sd, i) => {
    limb(a, 'thigh_' + sd, 'shin_' + sd, 'foot_' + sd, at(a, ankles[i], _w), dirW(a, sd === 'L' ? 0.12 : -0.12, 0, 1, _pl));
    setWorldQuat(B['foot_' + sd], worldQ(a, turns[i], _q));
  });

  B.torso.rotation.set(
    0.05 + 0.07 * k - 0.03 * aim - 0.25 * hit - 0.08 * f.punch,
    -0.1 * k * fwd * Math.sin(cyc) - 0.42 * aim - hold,
    0.02 * Math.sin(ph * 0.9) * (1 - k) * (1 - aim),
  );
  B.head.rotation.set(0.04 + 0.2 * aim + 0.2 * hit, 0.5 * aim + (1 - aim) * (1 - k) * 0.3 * Math.sin(ph * 0.35), 0.14 * aim);
  a.group.updateMatrixWorld(true);

  const qr = worldQ(a, yawPitch(mix(0.4, 0, aim) - hold, mix(0.22, 0, aim) + 0.1 * hit, _q), new THREE.Quaternion());
  const low = B.torso.localToWorld(_a.copy(LN.carryR).setY(LN.carryR.y + 0.1 * k));
  const up = B.upperarm_R.getWorldPosition(_b).add(_c.copy(LN.shoulderR).applyAxisAngle(Y, -hold).multiplyScalar(s).applyQuaternion(a.group.quaternion));
  limb(a, 'upperarm_R', 'forearm_R', 'hand_R', low.lerp(up, aim), dirW(a, mix(-0.9, -0.6, aim), mix(-0.2, -0.75, aim), mix(-0.3, -0.25, aim), _pl));
  setWorldQuat(B.hand_R, qr);
  const fore = B.rifle.localToWorld(_a.copy(LN.fore));
  limb(a, 'upperarm_L', 'forearm_L', 'hand_L', fore, dirW(a, 0.55, -0.75, -0.2, _pl));
  setWorldQuat(B.hand_L, qr.multiply(_q2.setFromAxisAngle(Z, -0.5)));
}
