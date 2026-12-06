// Motion-captured pitching delivery and batting swing (CMU Graphics Lab Motion Capture Database, subject 124), retargeted
// offline onto the 19-bone rig by tools/mocap.mjs. This module plays the clips back and fits them to the game:
//   pitch: the windup is time-warped so the ball leaves the hand exactly when the simulation releases it, and the hand is
//          brought onto the simulation's release point (a constant shift of the whole body plus a two-bone arm correction
//          that fades in and out around the release); per-pitcher tempo, hold, leg-kick height and arm slot; a quicker,
//          lower-kick delivery from the stretch; the feet are fitted to the slope of the mound.
//   swing: the stride is timed to the pitch, the swing to the simulation's contact time (the estimated bat is square to the
//          pitch at the frame the game resolves contact), and the bat is steered onto the aimed contact point.
// Everything is authored right-handed and mirrored for left-handers (bones swap sides, quaternion (x, y, z, w) becomes
// (x, -y, -z, w), positions negate x).
import * as THREE from '../lib/three.module.min.js';
import { asset } from './assets.js';
import { BONES, PARENT, OFF } from './rig.js';

export const CLIP = {};
const FPS = 60;
export const SWEET = 0.59; // grip point to the bat's sweet spot (m)
export const HAND_BALL = [0, -0.085, 0.03]; // the ball in the fingers, in the right hand bone's frame
const SWING_T = 0.15; // = batting.js SWING_T (kept local so this module stays render-only)

function b64(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
function decode(j) {
  const nb = j.bones.length, q16 = new Int16Array(b64(j.q)), r16 = new Int16Array(b64(j.root));
  const Q = new Float32Array(q16.length), R = new Float32Array(r16.length);
  for (let i = 0; i < q16.length; i += 4) { const x = q16[i], y = q16[i + 1], z = q16[i + 2], w = q16[i + 3], l = Math.hypot(x, y, z, w) || 1; Q[i] = x / l; Q[i + 1] = y / l; Q[i + 2] = z / l; Q[i + 3] = w / l; }
  for (let i = 0; i < r16.length; i++) R[i] = r16[i] / 1000;
  let B = null;
  if (j.bat) { const b16 = new Int16Array(b64(j.bat)); B = new Float32Array(b16.length); for (let i = 0; i < b16.length; i += 6) { B[i] = b16[i] / 1000; B[i + 1] = b16[i + 1] / 1000; B[i + 2] = b16[i + 2] / 1000; const l = Math.hypot(b16[i + 3], b16[i + 4], b16[i + 5]) || 1; B[i + 3] = b16[i + 3] / l; B[i + 4] = b16[i + 4] / l; B[i + 5] = b16[i + 5] / l; } }
  const map = BONES.map((n) => j.bones.indexOf(n));
  return { n: j.frames, nb, Q, R, B, map, ev: j.events, contacts: j.contacts };
}
export async function loadClips() {
  await Promise.all(['pitch', 'swing'].map(async (n) => {
    try { const r = await fetch(asset('assets/anim/' + n + '.json')); if (r.ok) CLIP[n] = decode(await r.json()); } catch (e) { /* legacy poses are the fallback */ }
  }));
  return CLIP;
}
export function setClip(name, json) { CLIP[name] = decode(json); } // for node-side checks

// --------------------------------------------------------------------------------------------- poses and kinematics
const NB = 19;
let PI = null, OV = null, MIRROR = null, IDX = null;
function init() {
  if (PI) return;
  IDX = Object.fromEntries(BONES.map((n, i) => [n, i]));
  PI = BONES.map((n) => (PARENT[n] ? IDX[PARENT[n]] : -1));
  OV = BONES.map((n) => new THREE.Vector3(...OFF[n]));
  MIRROR = BONES.map((n) => IDX[n.endsWith('L') ? n.slice(0, -1) + 'R' : n.endsWith('R') ? n.slice(0, -1) + 'L' : n]);
}
export function makePose() { return { q: Array.from({ length: NB }, () => new THREE.Quaternion()), root: new THREE.Vector3(), mocap: true }; }
export function copyPose(dst, src) { for (let i = 0; i < NB; i++) dst.q[i].copy(src.q[i]); dst.root.copy(src.root); return dst; }

function sampleInto(C, f, out) {
  init();
  f = Math.max(0, Math.min(C.n - 1, f));
  const i0 = Math.min(C.n - 2, Math.floor(f)), t = f - i0, a = i0 * C.nb * 4, b = (i0 + 1) * C.nb * 4;
  for (let i = 0; i < NB; i++) {
    const j = C.map[i] * 4, q = out.q[i];
    q.set(C.Q[a + j], C.Q[a + j + 1], C.Q[a + j + 2], C.Q[a + j + 3]);
    _q.set(C.Q[b + j], C.Q[b + j + 1], C.Q[b + j + 2], C.Q[b + j + 3]);
    q.slerp(_q, t);
  }
  const ra = i0 * 3, rb = ra + 3;
  out.root.set(C.R[ra] + (C.R[rb] - C.R[ra]) * t, C.R[ra + 1] + (C.R[rb + 1] - C.R[ra + 1]) * t, C.R[ra + 2] + (C.R[rb + 2] - C.R[ra + 2]) * t);
  return out;
}
function batAt(C, f) {
  f = Math.max(0, Math.min(C.n - 1, f));
  const i0 = Math.min(C.n - 2, Math.floor(f)), t = f - i0, a = i0 * 6, b = a + 6, B = C.B;
  const H = new THREE.Vector3(B[a] + (B[b] - B[a]) * t, B[a + 1] + (B[b + 1] - B[a + 1]) * t, B[a + 2] + (B[b + 2] - B[a + 2]) * t);
  const D = new THREE.Vector3(B[a + 3] + (B[b + 3] - B[a + 3]) * t, B[a + 4] + (B[b + 4] - B[a + 4]) * t, B[a + 5] + (B[b + 5] - B[a + 5]) * t).normalize();
  return { H, D };
}
export function mirrorPose(p) {
  init();
  const tmp = p.q.map((q) => q.clone());
  for (let i = 0; i < NB; i++) { const s = tmp[MIRROR[i]]; p.q[i].set(s.x, -s.y, -s.z, s.w); }
  p.root.x = -p.root.x;
  return p;
}
// forward kinematics in model space (bind-pose units): world rotations W and joint positions P
const FW = Array.from({ length: NB }, () => new THREE.Quaternion()), FP = Array.from({ length: NB }, () => new THREE.Vector3());
export function fk(p, W = FW, P = FP) {
  init();
  for (let i = 0; i < NB; i++) {
    const k = PI[i];
    if (k < 0) { W[i].copy(p.q[i]); P[i].copy(p.root); } else { W[i].multiplyQuaternions(W[k], p.q[i]); P[i].copy(OV[i]).applyQuaternion(W[k]).add(P[k]); }
  }
  return { W, P };
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
// two-bone IK on a pose: move the end joint (wrist/ankle) of the chain upper -> mid -> end to T (model space), the middle
// joint kept in its current bending plane and the end bone keeping its world orientation
function twoBone(p, upper, mid, end, T) {
  const { W, P } = fk(p);
  const iu = IDX[upper], im = IDX[mid], ie = IDX[end], ip = PI[iu];
  const S = P[iu].clone(), E = P[im].clone(), H = P[ie].clone();
  const L1 = S.distanceTo(E), L2 = E.distanceTo(H);
  const toT = _v.copy(T).sub(S); let d = toT.length();
  d = Math.min(Math.max(d, Math.abs(L1 - L2) + 0.01), (L1 + L2) * 0.999);
  const dir = toT.normalize().clone();
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), A = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const pole = E.clone().sub(S); pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.lengthSq() < 1e-9) return; pole.normalize();
  const E2 = S.clone().addScaledVector(dir, Math.cos(A) * L1).addScaledVector(pole, Math.sin(A) * L1);
  const T2 = S.clone().addScaledVector(dir, d);
  const endW = W[ie].clone();
  const uW = _q.setFromUnitVectors(_v2.copy(E).sub(S).normalize(), _v3.copy(E2).sub(S).normalize()).multiply(W[iu]).clone();
  p.q[iu].copy(W[ip]).invert().multiply(uW);
  const mW0 = uW.clone().multiply(p.q[im]);
  const cur = _v2.copy(OV[ie]).applyQuaternion(mW0).normalize();
  const mW = _q2.setFromUnitVectors(cur, _v3.copy(T2).sub(E2).normalize()).multiply(mW0).clone();
  p.q[im].copy(uW).invert().multiply(mW);
  p.q[ie].copy(mW).invert().multiply(endW);
}

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rnd(seed, k) { let x = (seed ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0; x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; }

// ------------------------------------------------------------------------------------------------------ the pitch
// per-pitcher style, fixed by the player's id
export function pitcherStyle(id) {
  const s = hashStr(String(id || 'p'));
  return {
    hold: 0.02 + rnd(s, 1) * 0.12, // a still moment in the set before the first move (s)
    tempo: 0.94 + rnd(s, 2) * 0.14, // clip speed through the release
    kick: 0.64 + rnd(s, 3) * 0.34, // leg-kick height, as a fraction of the capture's (a high kicker)
    slot: (rnd(s, 4) - 0.5) * 2 * 7 * Math.PI / 180, // trunk tilt at release: - over the top, + toward sidearm
  };
}
const alignCache = new Map();
// clip frame for the windup at time at of a windup lasting dur (release at at = dur)
function windupFrame(C, at, dur, st, stretch) {
  const R = C.ev.release, f0 = stretch ? Math.round(C.ev.peak * 0.5) : 0;
  const hold = Math.min(st.hold * (stretch ? 0.5 : 1), dur * 0.3);
  if (at <= hold) return f0;
  const T = dur - hold, frames = R - f0, avg = frames / FPS / T;
  const r1 = st.tempo, r0 = Math.max(0.3, 2 * avg - r1), r1b = 2 * avg - r0; // keep the mean rate exact
  const u = Math.min(1, (at - hold) / T);
  return f0 + FPS * T * (r0 * u + (r1b - r0) * u * u / 2);
}
function styled(C, f, st, stretch, out) {
  sampleInto(C, f, out);
  const E = C.ev;
  // leg kick: scale the lead leg's rotation away from its pose at lift-off (nothing changes at lift-off or touch-down)
  const kick = st.kick * (stretch ? 0.62 : 1);
  const w = sstep(E.lift, E.lift + 8, f) * (1 - sstep(E.plant - 16, E.plant - 2, f));
  if (w > 0 && kick < 1) {
    if (!C.kickRef) { const r = sampleInto(C, E.lift, makePose()); C.kickRef = { th: r.q[IDX.thL].clone(), sn: r.q[IDX.snL].clone() }; }
    for (const [b, ref] of [['thL', C.kickRef.th], ['snL', C.kickRef.sn]]) {
      const q = out.q[IDX[b]], d = ref.clone().invert().multiply(q);
      d.slerp(_q.identity(), (1 - kick) * w); q.copy(ref).multiply(d);
    }
  }
  // arm slot: a lateral tilt of the trunk through the arm stroke
  const ws = sstep(E.plant - 24, E.plant, f) * (1 - sstep(E.release + 4, E.release + 24, f));
  if (ws > 0 && st.slot) out.q[IDX.spine].multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), st.slot * ws));
  return out;
}
// fit the feet to the ground (model-space height function, relative to the origin's ground): planted feet go up or down
// with it, the hips follow the average of the planted feet
function fitGround(p, ground, lift = 0) {
  const { P } = fk(p);
  const res = {};
  for (const s of ['L', 'R']) {
    const A = P[IDX['ft' + s]], g = ground(A.x, A.z), w = 1 - sstep(0.12, 0.32, A.y);
    res[s] = { g, w, A: A.clone() };
  }
  const sw = res.L.w + res.R.w;
  const drop = (sw > 0.01 ? (res.L.g * res.L.w + res.R.g * res.R.w) / sw : 0) + lift; // lift: raise the body, feet stay put
  p.root.y += drop;
  for (const s of ['L', 'R']) {
    const r = res[s]; const T = r.A.clone(); T.y += drop * (1 - r.w) + r.g * r.w;
    twoBone(p, 'th' + s, 'sn' + s, 'ft' + s, T);
  }
}
// opt: { anim, at, dur, lefty, id, target: release point (model space, as seen by this pitcher), ground(x, z) }
export function pitchPose(anim, at, opt, out = makePose()) {
  const C = CLIP.pitch; if (!C) return null;
  init();
  const st = pitcherStyle(opt.id), stretch = (opt.dur || 1.25) < 1, E = C.ev;
  let f;
  if (anim === 'set') f = 0;
  else if (anim === 'windup') f = windupFrame(C, at, opt.dur || 1.25, st, stretch);
  else f = E.release + at * FPS * st.tempo;
  // right-handed target and ground
  const T = opt.target ? new THREE.Vector3(opt.lefty ? -opt.target[0] : opt.target[0], opt.target[1], opt.target[2]) : null;
  const ground = opt.ground ? (opt.lefty ? (x, z) => opt.ground(-x, z) : opt.ground) : null;
  // alignment: where this pitcher's hand is at the release frame, and what it takes to put it on the target
  let al = { sx: 0, sz: 0, r: new THREE.Vector3() };
  if (T) {
    const key = opt.id + '|' + stretch + '|' + T.x.toFixed(3) + ',' + T.y.toFixed(3) + ',' + T.z.toFixed(3) + '|' + !!ground;
    al = alignCache.get(key);
    if (!al) {
      const p = styled(C, E.release, st, stretch, makePose());
      if (ground) fitGround(p, ground);
      const { W, P } = fk(p), hand = new THREE.Vector3(...HAND_BALL).applyQuaternion(W[IDX.hdR]).add(P[IDX.hdR]);
      const dl = T.clone().sub(hand);
      const sx = Math.max(-0.3, Math.min(0.3, dl.x)), sz = Math.max(-0.3, Math.min(0.3, dl.z));
      al = { sx, sz, r: new THREE.Vector3(dl.x - sx, dl.y, dl.z - sz) };
      if (alignCache.size > 200) alignCache.clear();
      alignCache.set(key, al);
    }
  }
  styled(C, f, st, stretch, out);
  out.root.x += al.sx; out.root.z += al.sz;
  // the correction, fading in over the last part of the stroke and out through the follow-through: a release point
  // that is too high is partly reached by rising out of the legs (feet stay planted), the rest with the arm
  const wa = sstep(E.release - 14, E.release, f) * (1 - sstep(E.release, E.release + 12, f));
  const lift = ground ? Math.max(-0.02, Math.min(0.08, al.r.y)) * wa : 0;
  if (ground) fitGround(out, ground, lift);
  if (wa > 0 && al.r.lengthSq() > 1e-8) {
    const { P } = fk(out);
    twoBone(out, 'uaR', 'faR', 'hdR', P[IDX.hdR].clone().addScaledVector(al.r, wa).add(_v.set(0, -lift, 0)));
  }
  if (opt.lefty) mirrorPose(out);
  out.frame = f;
  return out;
}
// the held ball's position in model space for a posed rig: from the throwing hand
export function ballInHand(W, P, lefty) {
  init();
  const i = IDX[lefty ? 'hdL' : 'hdR'];
  return new THREE.Vector3(lefty ? -HAND_BALL[0] : HAND_BALL[0], HAND_BALL[1], HAND_BALL[2]).applyQuaternion(W[i]).add(P[i]);
}

// ------------------------------------------------------------------------------------------------------ the swing
// opt: { lefty, sf (stride frame, from the pitch timing, or null), aim: contact point (model space as seen by this batter) }
// returns the body pose (mirrored for a left-hander) with .bat = { H, D } (right-handed model space, as placeBat expects)
// and .poles = { L, R } (elbow positions, model space, mirrored)
export function swingPose(anim, at, opt, out = makePose()) {
  const C = CLIP.swing; if (!C || !C.B) return null;
  init();
  const E = C.ev;
  let f;
  if (anim === 'swing') f = E.contact - (SWING_T - at) * FPS;
  else if (anim === 'check') f = E.contact - 6; // the hands stopped short, the barrel held back
  else f = opt.sf != null ? opt.sf : 0;
  sampleInto(C, f, out);
  if (anim === 'stance' && opt.sf == null) { // waiting: a little life in the stance
    const s = Math.sin(at * 2.4);
    out.q[IDX.chest].multiply(_q.setFromAxisAngle(_v.set(0, 1, 0), s * 0.025));
  }
  let { H, D } = batAt(C, f);
  if (anim === 'stance' && opt.sf == null) { const s = Math.sin(at * 2.4); H.x -= s * 0.01; H.y += s * 0.008; }
  // steer the bat onto the aimed contact point: at the contact frame the bat turns toward the point from halfway
  // between where the hands were and where they would have to be, and the hands slide along so its sweet spot is on it; the correction fades in from the launch and out through the follow-through
  if (opt.aim) {
    if (!C.batC) C.batC = batAt(C, E.contact);
    const Pc = new THREE.Vector3(opt.lefty ? -opt.aim[0] : opt.aim[0], opt.aim[1], opt.aim[2]);
    const Hc = C.batC.H, Dc = C.batC.D, Sc = Hc.clone().addScaledVector(Dc, SWEET);
    const Hh = Hc.clone().addScaledVector(Pc.clone().sub(Sc), 0.5), Ds = Pc.clone().sub(Hh).normalize();
    const Hs = Pc.clone().addScaledVector(Ds, -SWEET); // the sweet spot exactly on the point
    const w = anim === 'stance' ? 0 : sstep(E.contact - 13, E.contact, f) * (1 - sstep(E.contact, E.contact + 16, f));
    if (w > 0) {
      H = H.clone().addScaledVector(Hs.clone().sub(Hc), w);
      const rq = new THREE.Quaternion().setFromUnitVectors(Dc, Ds); _q.identity().slerp(rq, w);
      D = D.clone().applyQuaternion(_q).normalize();
    }
  }
  const { P } = fk(out);
  const poles = { L: P[IDX.faL].clone(), R: P[IDX.faR].clone() };
  if (opt.lefty) { mirrorPose(out); const l = poles.L; poles.L = poles.R; poles.R = l; poles.L.x *= -1; poles.R.x *= -1; }
  out.bat = { H: H.toArray(), D: D.toArray() };
  out.poles = poles;
  out.frame = f;
  return out;
}
// the stride frame for a batter waiting on a pitch: the load late in the windup, then the stride, timed so the front foot
// is down when an on-time swing would start. wu: windup progress 0..1; pt: time since release; tc: the pitch's contact time
export function strideFrame(wu, pt, tc) {
  const C = CLIP.swing; if (!C) return null;
  const E = C.ev, start = E.contact - SWING_T * FPS; // the swing's first frame
  if (wu != null) return E.stride * sstep(0.55, 1, wu);
  if (pt != null && tc != null) { const u = Math.max(0, Math.min(1, pt / Math.max(0.12, tc - SWING_T))); return E.stride + (start - E.stride) * (u * u * (3 - 2 * u)); }
  return null;
}
