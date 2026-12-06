// Offline converter: CMU motion capture (ASF/AMC) -> the game's 19-bone rig, written to assets/anim/*.json.
//   node tools/mocap.mjs <folder holding 124.asf, 124_01.amc, 124_07.amc>        (--dump: also write diagnostics)
//
// Retargeting. Both skeletons are y-up with the character facing +z and its left at +x. In the CMU zero pose every bone's
// world rotation is the identity, with the arms straight out (T-pose, palms down) and the legs splayed 20 degrees; the
// game's bind pose also has identity rotations, but the arms hang straight down, palms in. So for each game bone b with a
// CMU source bone s we take the source world rotation W_s(t) and a constant rest-offset correction C_b that turns the
// game bone's rest direction onto the source bone's rest direction (Rz(+90) for the left arm chain, Rz(-90) for the right,
// Rz(+-20) for the legs, the foot's rest pitch for the feet, identity for the trunk, neck, head and clavicles):
//     G_b(t) = Y * W_s(t) * C_b          (Y: a yaw that turns the capture to face the game's direction)
//     local_b(t) = G_parent(b)(t)^-1 * G_b(t)
// The hips follow the source hip-joint centre, scaled by the ratio of leg lengths. Then, on the game skeleton:
//   * feet are planted: contact phases come from the source (ball of the foot low and slow); while in contact the ball of
//     the foot is locked in place on the floor and the lowest point of the sole is put on y = 0, at all times the sole is
//     kept above the floor; two-bone leg IK (knee kept in its plane) reaches the targets, the hips drop where a leg
//     cannot reach, and targets are eased over a few frames at each touch-down and lift-off;
//   * the clip is trimmed and resampled to 60 fps (slerp), with the key event (ball release / bat contact) on a whole frame;
//   * quaternions are stored as int16 (x 32767) and positions in millimetres (int16), base64, in a small JSON file.
// Events: the pitch's release is the peak of the throwing wrist's speed (sub-frame, parabolic fit); the swing's contact is
// where the estimated bat, swinging around, points square to the pitch (its barrel speed is then near its peak).
import fs from 'fs';
import path from 'path';
import * as THREE from '../lib/three.module.min.js';
import { parseASF, parseAMC, fk } from './amc.mjs';
import { BONES, PARENT, OFF } from '../js/rig.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const SRC_DIR = process.argv[2];
const DUMP = process.argv.includes('--dump');
if (!SRC_DIR) { console.log('usage: node tools/mocap.mjs <cmu folder> [--dump]'); process.exit(1); }

const MAP = { hips: 'root', spine: 'lowerback', chest: 'thorax', neck: 'lowerneck', head: 'head', shL: 'lclavicle', uaL: 'lhumerus', faL: 'lradius', hdL: 'lhand', shR: 'rclavicle', uaR: 'rhumerus', faR: 'rradius', hdR: 'rhand', thL: 'lfemur', snL: 'ltibia', ftL: 'lfoot', thR: 'rfemur', snR: 'rtibia', ftR: 'rfoot' };
const CHILD = { spine: 'chest', chest: 'neck', neck: 'head', uaL: 'faL', faL: 'hdL', uaR: 'faR', faR: 'hdR', thL: 'snL', snL: 'ftL', thR: 'snR', snR: 'ftR' };
const V = (a) => new THREE.Vector3(...a), Q = () => new THREE.Quaternion();
const FPS = 60, SRC_FPS = 120;
// the game rig's foot: the ball of the foot and the sole's heel and toe, in the foot bone's frame (bind pose)
const FOOT_Y = -0.059, BALL = V([0, FOOT_Y, 0.13]), HEEL = V([0, FOOT_Y, -0.09]), TIP = V([0, FOOT_Y, 0.19]);
const LTH = 0.44, LSN = 0.44;

const asf = parseASF(fs.readFileSync(path.join(SRC_DIR, '124.asf'), 'utf8'));
// rest-offset corrections
const C = {};
for (const b of BONES) {
  const s = MAP[b], sb = asf.bones[s];
  let gdir = null;
  if (CHILD[b]) gdir = V(OFF[CHILD[b]]).normalize();
  else if (b === 'hdL' || b === 'hdR') gdir = V([0, -1, 0]);
  else if (b === 'ftL' || b === 'ftR') gdir = V([0, 0, 1]);
  const limb = /^(ua|fa|hd|th|sn|ft)/.test(b);
  C[b] = limb && sb ? Q().setFromUnitVectors(gdir, V(sb.dir).normalize()) : Q();
}
// The feet: the CMU zero pose does not stand flat-footed, so their correction is calibrated on a quiet, flat-footed frame
// of the batting stance instead: there the game foot must lie flat (the bind pose) and point where the source foot points.
{
  const f = fk(asf, parseAMC(fs.readFileSync(path.join(SRC_DIR, '124_07.amc'), 'utf8'))[250]);
  for (const [b, s] of [['ftL', 'lfoot'], ['ftR', 'rfoot']]) {
    const d = f.end[s].clone().sub(f.start[s]); d.y = 0; d.normalize();
    const yaw = Q().setFromUnitVectors(V([0, 0, 1]), d);
    C[b] = f.W[s].clone().invert().multiply(yaw);
  }
}
const legLenSrc = ((asf.bones.lfemur.len + asf.bones.ltibia.len + asf.bones.rfemur.len + asf.bones.rtibia.len) / 2) * asf.scale;
const SCALE = (LTH + LSN) / legLenSrc;

// ---------------------------------------------------------------------------------------------- game skeleton FK
function fkGame(lq, hipPos) { // lq: {bone: local quat}; returns world quats and joint positions (model space)
  const W = {}, P = {};
  for (const b of BONES) {
    const p = PARENT[b];
    if (!p) { W[b] = lq[b].clone(); P[b] = hipPos.clone(); continue; }
    W[b] = W[p].clone().multiply(lq[b]);
    P[b] = P[p].clone().add(V(OFF[b]).applyQuaternion(W[p]));
  }
  return { W, P };
}
const footPt = (g, s, pt) => pt.clone().applyQuaternion(g.W['ft' + s]).add(g.P['ft' + s]);

// two-bone IK of one leg in place: move the ankle to T, knee kept in its current plane; returns false if out of reach
function legIK(lq, hipPos, s, T) {
  const g = fkGame(lq, hipPos);
  const Hp = g.P['th' + s], K = g.P['sn' + s], A = g.P['ft' + s];
  const d0 = T.clone().sub(Hp); let d = d0.length();
  const reach = d <= (LTH + LSN) * 0.999;
  d = Math.min(Math.max(d, 0.05), (LTH + LSN) * 0.999);
  const dir = d0.normalize();
  const cosA = (LTH * LTH + d * d - LSN * LSN) / (2 * LTH * d), a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const pole = K.clone().sub(Hp); pole.sub(dir.clone().multiplyScalar(pole.dot(dir)));
  if (pole.lengthSq() < 1e-8) pole.set(0, 0, 1).applyQuaternion(g.W.hips); pole.normalize();
  const K2 = Hp.clone().add(dir.clone().multiplyScalar(Math.cos(a) * LTH)).add(pole.multiplyScalar(Math.sin(a) * LTH));
  const T2 = Hp.clone().add(dir.clone().multiplyScalar(d));
  const ftW = g.W['ft' + s].clone();
  // thigh: rotate its world frame so it points at the new knee
  const r1 = Q().setFromUnitVectors(K.clone().sub(Hp).normalize(), K2.clone().sub(Hp).normalize());
  const thW = r1.multiply(g.W['th' + s]);
  lq['th' + s] = g.W.hips.clone().invert().multiply(thW);
  // shin
  const snW0 = thW.clone().multiply(lq['sn' + s]);
  const curDir = V(OFF['ft' + s]).applyQuaternion(snW0).normalize();
  const r2 = Q().setFromUnitVectors(curDir, T2.clone().sub(K2).normalize());
  const snW = r2.multiply(snW0);
  lq['sn' + s] = thW.clone().invert().multiply(snW);
  // the foot keeps its world orientation
  lq['ft' + s] = snW.clone().invert().multiply(ftW);
  return reach;
}

// ---------------------------------------------------------------------------------------------- one clip
function convert(cfg) {
  const frames = parseAMC(fs.readFileSync(path.join(SRC_DIR, cfg.take + '.amc'), 'utf8'));
  const F = frames.map((fr) => fk(asf, fr));
  const n = F.length;
  // event frame (source rate, fractional)
  const ev = cfg.event(F);
  // facing: yaw that turns the capture's reference direction onto the game's
  const ref = cfg.facing(F, ev); // {from: Vector3 (xz), to: Vector3}
  const Y = Q().setFromUnitVectors(V([ref.from.x, 0, ref.from.z]).normalize(), ref.to.clone().normalize());
  // origin on the floor
  const org = cfg.origin(F, ev).clone(); org.y = 0;
  const lab2model = (p) => p.clone().sub(org).applyQuaternion(Y).multiplyScalar(SCALE);
  // retarget every source frame
  const raw = F.map((f) => {
    const G = {};
    for (const b of BONES) G[b] = Y.clone().multiply(f.W[MAP[b]]).multiply(C[b]);
    const lq = {};
    for (const b of BONES) lq[b] = PARENT[b] ? G[PARENT[b]].clone().invert().multiply(G[b]) : G[b].clone();
    // hips: from the source hip-joint centre (the femurs' start), the game's hip joints sit 0.04 below the hips bone
    const hc = lab2model(f.start.lfemur.clone().add(f.start.rfemur).multiplyScalar(0.5));
    const hip = hc.clone().sub(V([0, -0.04, 0]).applyQuaternion(G.hips));
    if (cfg.strideScale) hip.z *= cfg.strideScale;
    return { lq, hip };
  });
  // contacts from the source: the ball of the foot (the foot bone's end) low and slow
  const contact = { L: [], R: [] };
  for (const s of ['L', 'R']) {
    const nm = s === 'L' ? 'lfoot' : 'rfoot', tn = s === 'L' ? 'ltoes' : 'rtoes';
    for (let i = 0; i < n; i++) {
      const a = F[Math.max(0, i - 1)].end[nm], b = F[Math.min(n - 1, i + 1)].end[nm];
      const v = a.distanceTo(b) / (2 / SRC_FPS) * (i > 0 && i < n - 1 ? 1 : 2);
      const h = Math.min(F[i].end[nm].y, F[i].end[tn].y);
      contact[s].push(h < 0.06 && v < 0.45);
    }
    // close short gaps, drop short contacts
    const c = contact[s];
    for (const [val, len] of [[false, 10], [true, 8]]) {
      let i = 0; while (i < n) { if (c[i] === val) { let j = i; while (j < n && c[j] === val) j++; if (j - i < len && i > 0 && j < n) for (let k = i; k < j; k++) c[k] = !val; i = j; } else i++; }
    }
  }
  // trim window (source frames), resample to 60 fps with the event on a whole output frame
  const [a, b] = cfg.window(ev);
  const pre = Math.floor((ev - a) / (SRC_FPS / FPS)), post = Math.floor((b - ev) / (SRC_FPS / FPS));
  const times = []; for (let k = -pre; k <= post; k++) times.push(ev + k * SRC_FPS / FPS);
  const sample = (t) => {
    const i = Math.max(0, Math.min(n - 2, Math.floor(t))), f = Math.max(0, Math.min(1, t - i));
    const lq = {}; for (const bn of BONES) lq[bn] = raw[i].lq[bn].clone().slerp(raw[i + 1].lq[bn], f);
    return { lq, hip: raw[i].hip.clone().lerp(raw[i + 1].hip, f), cL: contact.L[Math.round(t)], cR: contact.R[Math.round(t)], src: F[Math.round(t)] };
  };
  const out = times.map(sample);
  footPlant(out);
  // events in output frames
  const E = { [cfg.eventName]: pre };
  const extra = cfg.extra ? cfg.extra(out, pre, F, times, lab2model, Y) : {};
  return { out, E, extra, contact: { L: out.map((o) => o.cL), R: out.map((o) => o.cR) }, Y, lab2model, times, F };
}

// plant the feet on the floor (see the header)
function footPlant(out) {
  const N = out.length;
  for (const s of ['L', 'R']) {
    const key = 'c' + s;
    // contact intervals
    const iv = []; let i = 0;
    while (i < N) { if (out[i][key]) { let j = i; while (j < N && out[j][key]) j++; iv.push([i, j - 1]); i = j; } else i++; }
    // the locked ball-of-foot point of each interval: where it is at the interval's quietest frame
    const lockAt = new Array(N).fill(null), wgt = new Array(N).fill(0);
    for (const [i0, i1] of iv) {
      let best = i0, bv = 1e9;
      for (let k = i0; k <= i1; k++) { const g0 = fkGame(out[Math.max(0, k - 1)].lq, out[Math.max(0, k - 1)].hip), g1 = fkGame(out[Math.min(N - 1, k + 1)].lq, out[Math.min(N - 1, k + 1)].hip); const v = footPt(g0, s, BALL).distanceTo(footPt(g1, s, BALL)); if (v < bv) { bv = v; best = k; } }
      const g = fkGame(out[best].lq, out[best].hip), P = footPt(g, s, BALL);
      const E = 4; // ease frames at each end
      for (let k = Math.max(0, i0 - E); k <= Math.min(N - 1, i1 + E); k++) {
        const w = k < i0 ? 1 - (i0 - k) / (E + 1) : k > i1 ? 1 - (k - i1) / (E + 1) : 1;
        if (w > wgt[k]) { wgt[k] = w; lockAt[k] = P; }
      }
    }
    out.forEach((o, k) => { o['lock' + s] = lockAt[k]; o['w' + s] = wgt[k]; });
  }
  // per frame: targets, hip drop where needed, IK
  const drop = new Array(N).fill(0);
  const targets = out.map((o) => {
    const g = fkGame(o.lq, o.hip), T = {};
    for (const s of ['L', 'R']) {
      const A = g.P['ft' + s].clone();
      const ball = footPt(g, s, BALL), soleMin = Math.min(footPt(g, s, HEEL).y, ball.y, footPt(g, s, TIP).y);
      let t = A.clone();
      const w = o['w' + s];
      if (w > 0) {
        // lock the ball's xz, put the sole's lowest point on the floor
        const want = A.clone().add(V([o['lock' + s].x - ball.x, -soleMin, o['lock' + s].z - ball.z]));
        t.lerp(want, w);
      }
      // never through the floor
      const sm = soleMin + (t.y - A.y); if (sm < 0) t.y -= sm;
      T[s] = t;
      const need = t.distanceTo(g.P['th' + s]) - (LTH + LSN) * 0.995;
      if (need > 0) { const hy = g.P['th' + s].y - t.y, hxz = Math.hypot(g.P['th' + s].x - t.x, g.P['th' + s].z - t.z), L = (LTH + LSN) * 0.995; const ny = Math.sqrt(Math.max(0, L * L - hxz * hxz)); drop[out.indexOf(o)] = Math.max(drop[out.indexOf(o)], hy - ny); }
    }
    return T;
  });
  // smooth the hip drop (max over a small window, then average)
  const dm = drop.map((_, k) => Math.max(...drop.slice(Math.max(0, k - 4), k + 5)));
  const ds = dm.map((_, k) => { const w = dm.slice(Math.max(0, k - 4), k + 5); return w.reduce((x, y) => x + y, 0) / w.length; });
  out.forEach((o, k) => { o.hip.y -= ds[k]; for (const s of ['L', 'R']) legIK(o.lq, o.hip, s, targets[k][s]); });
}

// ---------------------------------------------------------------------------------------------- the two clips
const speedOf = (F, nm, i) => F[Math.min(F.length - 1, i + 1)].end[nm].distanceTo(F[Math.max(0, i - 1)].end[nm]) * SRC_FPS / 2;
function peakNear(F, nm, lo, hi, axis = null) {
  const sp = (i) => axis ? F[Math.min(F.length - 1, i + 1)].end[nm].clone().sub(F[Math.max(0, i - 1)].end[nm]).dot(axis) * SRC_FPS / 2 : speedOf(F, nm, i);
  let bi = lo, bv = -1e9; for (let i = lo; i <= hi; i++) { const v = sp(i); if (v > bv) { bv = v; bi = i; } }
  const y0 = sp(bi - 1), y1 = bv, y2 = sp(bi + 1), den = y0 - 2 * y1 + y2;
  return { f: bi + (den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / den)) : 0), v: bv };
}

const PITCH = {
  name: 'pitch', take: '124_01', eventName: 'release',
  // the subject's stride is short for a game that releases the ball 1.85 m in front of the rubber: lengthen it (the hips'
  // travel toward the plate; the planted feet follow through the leg IK)
  strideScale: 1.4,
  // release: the peak of the throwing wrist's speed toward the plate (the hand is then out in front of the head; the peak
  // of its total speed comes a few frames later, as the arm whips down past the release)
  event: (F) => peakNear(F, 'rradius', 400, 480, fwdOf(F)).f,
  // stride: from the pivot (right) foot at the set to the landing left foot, onto +z
  facing: (F) => ({ from: fwdOf(F), to: V([0, 0, 1]) }),
  origin: (F) => F[SET_F].end.rfoot, // the ball of the pivot foot at the set
  window: (ev) => [ev - 170, ev + 132],
  extra(out, rel) {
    // the ball in the throwing hand at release (model space), for the runtime alignment
    const g = fkGame(out[rel].lq, out[rel].hip);
    const hand = V(HAND_BALL).applyQuaternion(g.W.hdR).add(g.P.hdR);
    // leg lift: first frame the stride foot leaves the floor; plant: first frame back on it; kick peak: highest knee
    let lift = 0; for (let k = 0; k < rel; k++) if (!out[k].cL) { lift = k; break; }
    let plant = rel; for (let k = lift; k < rel; k++) if (out[k].cL) { plant = k; break; }
    let peak = lift, ph = -1; for (let k = lift; k < plant; k++) { const gg = fkGame(out[k].lq, out[k].hip); if (gg.P.snL.y > ph) { ph = gg.P.snL.y; peak = k; } }
    return { hand: hand.toArray().map((v) => +v.toFixed(3)), lift, peak, plant };
  },
};
const SET_F = 296;
const fwdOf = (F) => { const v = F[465].end.lfoot.clone().sub(F[SET_F].end.rfoot); v.y = 0; return v.normalize(); };
const HAND_BALL = [0, -0.085, 0.03]; // the ball held in the fingers, in the hand bone's frame (right hand)

// The bat is not in the capture (no markers on it): its direction is estimated from the hands. Its axis runs through both
// fists, so the bottom-to-top wrist vector points along it; each hand's thumb-side axis (+z of the CMU hand frame) lies
// along it too. Their sum, smoothed over +-2 frames, is used up to just after contact; from there the bat is carried
// through to the finish over the lead shoulder (where the capture's hands roll over and the estimate breaks down).
function batDirSrc(f) {
  const btw = f.end.rwrist.clone().sub(f.end.lwrist).normalize();
  const lz = V([0, 0, 1]).applyQuaternion(f.W.lhand), rz = V([0, 0, 1]).applyQuaternion(f.W.rhand);
  return btw.add(lz.add(rz).multiplyScalar(0.5)).normalize();
}
function batDirSmooth(F, t) {
  const v = V([0, 0, 0]); for (let k = -2; k <= 2; k++) v.add(batDirSrc(F[Math.max(0, Math.min(F.length - 1, Math.round(t) + k))]));
  return v.normalize();
}
const SWING_FWD = (F) => { const v = F[250].end.lfoot.clone().sub(F[250].end.rfoot); v.y = 0; return v.normalize(); }; // toward the pitcher
const SWING = {
  name: 'swing', take: '124_07', eventName: 'contact',
  // contact: the first swing of the take (the second lets go with the top hand), at the frame where the bat, coming
  // around, is square to the pitch (its component toward the pitcher crosses zero), sub-frame
  event(F) {
    const fwd = SWING_FWD(F); let prev = batDirSmooth(F, 320).dot(fwd);
    for (let i = 321; i < 380; i++) { const c = batDirSmooth(F, i).dot(fwd); if (prev < 0 && c >= 0) return i - 1 + (-prev) / (c - prev); prev = c; }
    return peakNear(F, 'rradius', 300, 380).f;
  },
  // stance: back (right) foot to front (left) foot, onto +x (the pitcher is on the model's left for a right-handed hitter)
  facing: (F) => ({ from: SWING_FWD(F), to: V([1, 0, 0]) }),
  origin: (F) => F[250].end.lfoot.clone().add(F[250].end.rfoot).multiplyScalar(0.5),
  window: (ev) => [ev - 100, ev + 84],
  extra(out, con, F, times, lab2model, Y) {
    let stride = 0; for (let k = 0; k < con; k++) if (!out[k].cL) { stride = k; break; }
    let down = con; for (let k = stride; k < con; k++) if (out[k].cL) { down = k; break; }
    // grip point: between the game skeleton's two palms; direction from the capture, then carried to the finish
    const FIN = [V([0.75, 0.05, 0.6]).normalize(), V([-0.2, 0.35, -0.9]).normalize()];
    const H = [], D = [];
    out.forEach((o, k) => {
      const g = fkGame(o.lq, o.hip);
      const palm = (s) => V([0, -0.06, 0.01]).applyQuaternion(g.W['hd' + s]).add(g.P['hd' + s]);
      H.push(palm('L').add(palm('R')).multiplyScalar(0.5));
      let d = batDirSmooth(F, times[k]).applyQuaternion(Y);
      const t = (k - con) / FPS; // seconds after contact
      if (t > 0.02) {
        const dc = batDirSmooth(F, times[con]).applyQuaternion(Y);
        const u1 = Math.min(1, (t - 0.02) / 0.07), u2 = Math.max(0, Math.min(1, (t - 0.09) / 0.2));
        const e = (u) => u * u * (3 - 2 * u);
        const via = dc.clone().lerp(FIN[0], e(u1)).normalize();
        d = d.clone().lerp(via, e(Math.min(1, (t - 0.02) / 0.04))).normalize();
        if (u2 > 0) d = via.clone().lerp(FIN[1], e(u2)).normalize();
      }
      D.push(d);
    });
    return { stride, down, _bat: { H, D } };
  },
};

function encode(res, cfg) {
  const { out } = res, N = out.length;
  const q = new Int16Array(N * BONES.length * 4), r = new Int16Array(N * 3);
  out.forEach((o, k) => {
    BONES.forEach((b, j) => { const qq = o.lq[b].clone().normalize(); if (qq.w < 0) { qq.x *= -1; qq.y *= -1; qq.z *= -1; qq.w *= -1; } const base = (k * BONES.length + j) * 4; q[base] = Math.round(qq.x * 32767); q[base + 1] = Math.round(qq.y * 32767); q[base + 2] = Math.round(qq.z * 32767); q[base + 3] = Math.round(qq.w * 32767); });
    r[k * 3] = Math.round(o.hip.x * 1000); r[k * 3 + 1] = Math.round(o.hip.y * 1000); r[k * 3 + 2] = Math.round(o.hip.z * 1000);
  });
  const b64 = (ta) => Buffer.from(ta.buffer).toString('base64');
  // the bat (swing): grip point (mm) and knob-to-barrel direction (x 32767) per frame
  let bat = null;
  if (res.extra._bat) {
    bat = new Int16Array(N * 6);
    res.extra._bat.H.forEach((h, k) => { const d = res.extra._bat.D[k]; bat.set([h.x * 1000, h.y * 1000, h.z * 1000, d.x * 32767, d.y * 32767, d.z * 32767].map(Math.round), k * 6); });
    delete res.extra._bat;
  }
  const runs = (arr) => { const iv = []; let i = 0; while (i < arr.length) { if (arr[i]) { let j = i; while (j < arr.length && arr[j]) j++; iv.push([i, j - 1]); i = j; } else i++; } return iv; };
  return {
    name: cfg.name, source: `CMU Graphics Lab Motion Capture Database, subject 124, trial ${cfg.take.split('_')[1]} (mocap.cs.cmu.edu)`,
    fps: FPS, frames: N, bones: BONES, events: { ...res.E, ...res.extra }, contacts: { L: runs(res.contact.L), R: runs(res.contact.R) },
    q: b64(q), root: b64(r),
    ...(bat ? { bat: b64(bat) } : {}),
  };
}

const outDir = path.join(ROOT, 'assets', 'anim'); fs.mkdirSync(outDir, { recursive: true });
for (const cfg of [PITCH, SWING]) {
  const res = convert(cfg);
  const json = encode(res, cfg);
  const f = path.join(outDir, cfg.name + '.json');
  fs.writeFileSync(f, JSON.stringify(json));
  console.log(cfg.name, json.frames, 'frames', fs.statSync(f).size, 'bytes', JSON.stringify(json.events));
  if (DUMP) {
    // game-skeleton joint positions per output frame, for stick-figure checks
    const names = BONES;
    const frames = res.out.map((o) => { const g = fkGame(o.lq, o.hip); return names.map((b) => g.P[b].toArray().map((v) => +v.toFixed(3))).concat([footPt(g, 'L', TIP).toArray(), footPt(g, 'R', TIP).toArray(), footPt(g, 'L', HEEL).toArray(), footPt(g, 'R', HEEL).toArray()]); });
    fs.writeFileSync(path.join(process.env.DUMP_DIR || outDir, cfg.name + '_dump.json'), JSON.stringify({ names, parent: PARENT, frames }));
  }
}
