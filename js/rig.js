// Ballplayers built in code: a 17-bone skeleton with rigidly skinned capsule body parts, merged into one SkinnedMesh per
// player (one draw call), coloured per team through vertex colours. Baseball motions (windup and delivery, stance, swing,
// check swing, bunt, run, slide-free base running, ready crouch, catcher's squat, fielding a grounder, catches, dives, wall
// jumps, throws, umpire signals) are authored here as joint-angle keyframes and procedural cycles, then blended.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/BufferGeometryUtils.js';

const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'uaL', 'faL', 'hdL', 'shR', 'uaR', 'faR', 'hdR', 'thL', 'snL', 'ftL', 'thR', 'snR', 'ftR'];
const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', shL: 'chest', uaL: 'shL', faL: 'uaL', hdL: 'faL', shR: 'chest', uaR: 'shR', faR: 'uaR', hdR: 'faR', thL: 'hips', snL: 'thL', ftL: 'snL', thR: 'hips', snR: 'thR', ftR: 'snR' };
// bind-pose offsets from the parent (metres for a 1.85 m player). The character faces +z; its left is +x.
const OFF = {
  hips: [0, 0.98, 0], spine: [0, 0.1, 0], chest: [0, 0.2, 0], neck: [0, 0.22, 0], head: [0, 0.07, 0],
  shL: [0.07, 0.16, 0], uaL: [0.13, 0, 0], faL: [0, -0.29, 0], hdL: [0, -0.26, 0],
  shR: [-0.07, 0.16, 0], uaR: [-0.13, 0, 0], faR: [0, -0.29, 0], hdR: [0, -0.26, 0],
  thL: [0.1, -0.04, 0], snL: [0, -0.44, 0], ftL: [0, -0.44, 0],
  thR: [-0.1, -0.04, 0], snR: [0, -0.44, 0], ftR: [0, -0.44, 0],
};
const SKINS = ['#f1c9a5', '#e0ac85', '#c98e64', '#a86d45', '#7a4b2c', '#5a3620'];
const HAIR = ['#1a1410', '#2b1d14', '#3a2a1c', '#6a4a2a', '#1a1410', '#141414'];

function worldOf(name) { let p = [0, 0, 0], n = name; while (n) { const o = OFF[n]; p = [p[0] + o[0], p[1] + o[1], p[2] + o[2]]; n = PARENT[n]; } return p; }

// one body part: a geometry placed in bind-pose model space, skinned to one bone, painted one colour
function part(geo, bone, color, pos, rot) {
  const g = geo.toNonIndexed ? geo.toNonIndexed() : geo;
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  g.translate(...pos);
  const n = g.attributes.position.count, bi = BONES.indexOf(bone);
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
const cap = (r, len, seg = 7) => new THREE.CapsuleGeometry(r, len, 3, seg);

// A player model. look: { jersey, pants, socks, cap, under, skin, hair, ump, glove: 'L'|'R'|null, num }
export function buildPlayer(look, mat) {
  const W = (n) => worldOf(n);
  const J = look.jersey, P = look.pants, S = look.socks, U = look.under, K = look.skin;
  const parts = [];
  const hips = W('hips'), spine = W('spine'), chest = W('chest'), neck = W('neck'), head = W('head');
  // trunk
  parts.push(part(cap(0.155, 0.12, 9), 'hips', P, [hips[0], hips[1] - 0.01, hips[2]], [0, 0, Math.PI / 2]));
  parts.push(part(new THREE.CylinderGeometry(0.165, 0.165, 0.045, 12), 'hips', '#1d1d1d', [0, hips[1] + 0.07, 0]));
  parts.push(part(cap(0.16, 0.1, 9), 'spine', J, [0, spine[1] + 0.07, 0.005]));
  parts.push(part(cap(0.175, 0.16, 9), 'chest', J, [0, chest[1] + 0.07, 0], [0, 0, Math.PI / 2]));
  parts.push(part(new THREE.BoxGeometry(0.34, 0.04, 0.02), 'chest', look.trim, [0, chest[1] + 0.05, 0.168]));
  // number patch on the back
  parts.push(part(new THREE.BoxGeometry(0.05, 0.13, 0.01), 'chest', look.trim, [-0.04, chest[1] + 0.06, -0.178]));
  parts.push(part(new THREE.BoxGeometry(0.05, 0.13, 0.01), 'chest', look.trim, [0.04, chest[1] + 0.06, -0.178]));
  parts.push(part(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), 'neck', K, [0, neck[1] + 0.02, 0]));
  // head, hair, cap and bill (or the umpire's mask)
  parts.push(part(new THREE.SphereGeometry(0.105, 12, 10), 'head', K, [0, head[1] + 0.09, 0.005]));
  parts.push(part(new THREE.SphereGeometry(0.107, 10, 8, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.35), 'head', look.hair, [0, head[1] + 0.085, -0.008]));
  parts.push(part(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), 'head', look.cap, [0, head[1] + 0.12, 0]));
  parts.push(part(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12, 1, false, -Math.PI / 2, Math.PI), 'head', look.cap, [0, head[1] + 0.12, 0.06], [0, 0, 0]));
  parts.push(part(new THREE.SphereGeometry(0.018, 6, 4), 'head', '#2a1a12', [0.037, head[1] + 0.1, 0.098]));
  parts.push(part(new THREE.SphereGeometry(0.018, 6, 4), 'head', '#2a1a12', [-0.037, head[1] + 0.1, 0.098]));
  if (look.ump) parts.push(part(new THREE.BoxGeometry(0.17, 0.15, 0.04), 'head', '#202020', [0, head[1] + 0.08, 0.11]));
  // arms
  for (const s of ['L', 'R']) {
    const sh = W('sh' + s), ua = W('ua' + s), fa = W('fa' + s), hd = W('hd' + s), sg = s === 'L' ? 1 : -1;
    parts.push(part(new THREE.SphereGeometry(0.075, 9, 7), 'sh' + s, J, [sh[0] + sg * 0.1, sh[1] - 0.01, 0]));
    parts.push(part(cap(0.058, 0.18), 'ua' + s, U, [ua[0], ua[1] - 0.14, 0]));
    parts.push(part(new THREE.CylinderGeometry(0.068, 0.062, 0.12, 8), 'ua' + s, J, [ua[0], ua[1] - 0.06, 0]));
    parts.push(part(cap(0.047, 0.17), 'fa' + s, U, [fa[0], fa[1] - 0.13, 0]));
    parts.push(part(new THREE.BoxGeometry(0.075, 0.1, 0.04), 'hd' + s, look.batGlove && !look.glove ? look.batGlove : K, [hd[0], hd[1] - 0.04, 0.005]));
    if (look.glove === s) {
      // the mitt: a fat padded paddle on the hand, opening toward the palm
      const g = new THREE.SphereGeometry(0.11, 10, 8); g.scale(0.62, 1.15, 0.95);
      parts.push(part(g, 'hd' + s, look.gloveColor || '#7a4a22', [hd[0] + sg * 0.01, hd[1] - 0.09, 0.03]));
    }
  }
  // legs
  for (const s of ['L', 'R']) {
    const th = W('th' + s), sn = W('sn' + s), ft = W('ft' + s);
    parts.push(part(cap(0.085, 0.3), 'th' + s, P, [th[0], th[1] - 0.22, 0]));
    parts.push(part(cap(0.066, 0.12), 'sn' + s, P, [sn[0], sn[1] - 0.09, 0]));
    parts.push(part(cap(0.056, 0.22), 'sn' + s, S, [sn[0], sn[1] - 0.25, -0.005]));
    parts.push(part(new THREE.BoxGeometry(0.1, 0.075, 0.27), 'ft' + s, look.shoes || '#141414', [ft[0], ft[1] + 0.0, 0.06]));
  }
  const geo = mergeGeometries(parts, false);
  geo.computeBoundingSphere(); geo.boundingSphere.radius = 2.5;
  const bones = {};
  for (const n of BONES) { const b = new THREE.Bone(); b.name = n; b.position.set(...OFF[n]); bones[n] = b; }
  for (const n of BONES) if (PARENT[n]) bones[PARENT[n]].add(bones[n]);
  const skel = new THREE.Skeleton(BONES.map((n) => bones[n]));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.add(bones.hips);
  mesh.bind(skel);
  mesh.frustumCulled = false;
  const group = new THREE.Group(); group.add(mesh);
  return { group, mesh, bones, pose: newPose(), look };
}

// ----------------------------------------------------------------------------------------------- props
export function makeBat(mat) {
  const pts = [];
  // a profile from knob to barrel end (length 0.86 m), lathed
  const prof = [[0.0, 0.0], [0.024, 0.0], [0.026, 0.012], [0.013, 0.02], [0.012, 0.25], [0.016, 0.42], [0.026, 0.58], [0.032, 0.7], [0.033, 0.84], [0.03, 0.86], [0.0, 0.862]];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 10);
  const m = new THREE.Mesh(g, mat); m.castShadow = true;
  return m;
}

// ----------------------------------------------------------------------------------------------- poses
const ZERO = () => [0, 0, 0];
export function newPose() { const p = { y: 0, lean: 0, yaw: 0 }; for (const n of BONES) p[n] = ZERO(); return p; }
const D = Math.PI / 180;
// pose from a compact description in degrees: { bone: [x, y, z] }, y = hip height offset (m)
function P(o) { const p = newPose(); for (const k in o) { if (k === 'y' || k === 'yaw') p[k] = o[k]; else p[k] = o[k].map((v) => v * D); } return p; }
function mix(a, b, t) { const p = newPose(); p.y = a.y + (b.y - a.y) * t; p.yaw = a.yaw + (b.yaw - a.yaw) * t; for (const n of BONES) for (let i = 0; i < 3; i++) p[n][i] = a[n][i] + (b[n][i] - a[n][i]) * t; return p; }
const ease = (t) => t * t * (3 - 2 * t);
function keys(frames, t) { // frames: [[time, pose], ...]
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 0; i < frames.length - 1; i++) { const [t0, a] = frames[i], [t1, b] = frames[i + 1]; if (t <= t1) return mix(a, b, ease((t - t0) / (t1 - t0))); }
  return frames[frames.length - 1][1];
}

// --- static poses
const STAND = P({ uaL: [0, 0, 8], uaR: [0, 0, -8], faL: [-10, 0, 0], faR: [-10, 0, 0] });
const READY = P({ y: -0.13, spine: [22, 0, 0], chest: [8, 0, 0], neck: [-25, 0, 0], head: [-5, 0, 0], uaL: [-35, 0, 18], faL: [-45, 0, 0], uaR: [-35, 0, -18], faR: [-45, 0, 0], thL: [-38, 0, 10], snL: [55, 0, 0], ftL: [-15, 0, 0], thR: [-38, 0, -10], snR: [55, 0, 0], ftR: [-15, 0, 0] });
const CROUCH = P({ y: -0.56, spine: [20, 0, 0], neck: [-22, 0, 0], uaL: [-62, 0, 22], faL: [-35, 0, 0], uaR: [-10, 0, -20], faR: [-60, 0, 0], thL: [-105, 0, 22], snL: [135, 0, 0], ftL: [-28, 0, 0], thR: [-105, 0, -22], snR: [135, 0, 0], ftR: [-28, 0, 0] });
const UMP = P({ y: -0.3, spine: [28, 0, 0], neck: [-28, 0, 0], uaL: [10, 0, 10], faL: [-90, 0, 0], uaR: [10, 0, -10], faR: [-90, 0, 0], thL: [-60, 0, 22], snL: [80, 0, 0], ftL: [-18, 0, 0], thR: [-60, 0, -22], snR: [80, 0, 0], ftR: [-18, 0, 0] });
const SET = P({ y: -0.02, uaL: [-40, 0, 8], faL: [-80, 0, 0], uaR: [-38, 0, -8], faR: [-85, 0, 0], neck: [0, 0, 0], thL: [-4, 0, 6], thR: [-2, 0, -6] });
const LEAD = P({ y: -0.12, yaw: 0, spine: [18, 0, 0], neck: [-18, 0, 0], uaL: [-10, 0, 25], faL: [-30, 0, 0], uaR: [-10, 0, -25], faR: [-30, 0, 0], thL: [-30, 0, 18], snL: [45, 0, 0], ftL: [-12, 0, 0], thR: [-30, 0, -18], snR: [45, 0, 0], ftR: [-12, 0, 0] });

// --- the batter. Model faces the plate; the pitcher is to the model's left for a right-handed hitter.
// (mirrored for a left-handed hitter by mirrorPose)
const STANCE = P({ y: -0.07, yaw: 0, spine: [14, 10, 0], chest: [4, 12, 0], neck: [-12, 60, 0], head: [0, 12, 0],
  uaL: [-60, 0, -35], faL: [-90, 30, 0], hdL: [0, 0, 0], uaR: [-30, 0, -70], faR: [-110, 0, 0], hdR: [0, 0, 0],
  thL: [-18, 0, 16], snL: [30, 0, 0], ftL: [-10, 0, 0], thR: [-18, 0, -16], snR: [30, 0, 0], ftR: [-10, 0, 0] });
const LOAD = P({ y: -0.09, spine: [14, -6, 0], chest: [4, -8, 0], neck: [-12, 74, 0], head: [0, 12, 0],
  uaL: [-55, 0, -45], faL: [-85, 35, 0], uaR: [-25, 0, -78], faR: [-115, 0, 0],
  thL: [-34, 0, 8], snL: [40, 0, 0], ftL: [-10, 0, 0], thR: [-20, 0, -18], snR: [34, 0, 0], ftR: [-10, 0, 0] });
const CONTACT = P({ y: -0.12, spine: [16, 55, 0], chest: [4, 40, 0], neck: [-10, -20, 0], head: [8, -10, 0],
  uaL: [-80, 0, 5], faL: [-10, 0, 0], uaR: [-75, 0, -20], faR: [-35, 0, 0],
  thL: [-36, 0, 12], snL: [12, 0, 0], ftL: [-6, 0, 0], thR: [-8, 0, -14], snR: [52, 0, 0], ftR: [20, 0, 0] });
const FINISH = P({ y: -0.08, spine: [8, 95, 0], chest: [0, 50, 0], neck: [-8, -55, 0], head: [6, -20, 0],
  uaL: [-120, 0, 50], faL: [-80, 0, 0], uaR: [-120, 0, -10], faR: [-70, 0, 0],
  thL: [-20, 0, 10], snL: [6, 0, 0], ftL: [0, 0, 0], thR: [5, 0, -10], snR: [62, 0, 0], ftR: [42, 0, 0] });
const BUNT = P({ y: -0.16, spine: [22, 70, 0], chest: [4, 20, 0], neck: [-18, -20, 0], uaL: [-75, 0, 20], faL: [-25, 0, 0], uaR: [-60, 0, -25], faR: [-55, 0, 0], thL: [-35, 0, 14], snL: [50, 0, 0], ftL: [-12, 0, 0], thR: [-35, 0, -14], snR: [50, 0, 0], ftR: [-12, 0, 0] });
// the bat in the right hand, relative to the hand bone (degrees about x y z), per batting pose
export const BAT_GRIP = { stance: [-38, 0, 30], load: [-30, 0, 40], contact: [-90, 0, 0], finish: [-150, 0, -30], bunt: [-90, 0, -80] };

// --- the pitcher (right-handed; mirrored for lefties). Faces home (+z in model space).
const WIND = [
  [0.0, SET],
  [0.25, P({ y: 0, spine: [-4, -30, 0], chest: [0, -20, 0], neck: [0, 40, 0], uaL: [-40, 0, 10], faL: [-85, 0, 0], uaR: [-40, 0, -10], faR: [-85, 0, 0], thL: [-85, 0, 10], snL: [95, 0, 0], ftL: [-20, 0, 0], thR: [-4, 0, -4], snR: [10, 0, 0] })],
  [0.55, P({ y: -0.12, spine: [0, -70, 0], chest: [-6, -20, 0], neck: [0, 70, 0], uaL: [-90, 0, 40], faL: [-20, 0, 0], uaR: [20, 0, -80], faR: [-40, 0, 0], thL: [-50, 0, 30], snL: [40, 0, 0], ftL: [-10, 0, 0], thR: [-20, 0, -10], snR: [40, 0, 0] })],
  [0.8, P({ y: -0.22, spine: [-8, -40, 0], chest: [-12, -30, 0], neck: [0, 55, 0], uaL: [-70, 0, 50], faL: [-30, 0, 0], uaR: [-10, 0, -95], faR: [-110, 0, 0], thL: [-60, 0, 10], snL: [35, 0, 0], ftL: [10, 0, 0], thR: [20, 0, -15], snR: [70, 0, 0], ftR: [30, 0, 0] })],
  [1.0, P({ y: -0.28, spine: [30, 20, 0], chest: [10, 20, 0], neck: [-25, 0, 0], uaL: [-20, 0, 30], faL: [-80, 0, 0], uaR: [-150, 0, -30], faR: [-30, 0, 0], thL: [-55, 0, 6], snL: [30, 0, 0], ftL: [10, 0, 0], thR: [30, 0, -10], snR: [80, 0, 0], ftR: [40, 0, 0] })],
];
const FOLLOW = [
  [0.0, WIND[4][1]],
  [0.18, P({ y: -0.3, spine: [55, 35, 0], chest: [10, 20, 0], neck: [-40, -10, 0], uaL: [-10, 0, 40], faL: [-90, 0, 0], uaR: [-60, 0, 30], faR: [-30, 0, 0], thL: [-60, 0, 6], snL: [40, 0, 0], ftL: [10, 0, 0], thR: [-10, 0, -20], snR: [100, 0, 0], ftR: [50, 0, 0] })],
  [0.6, P({ y: -0.14, spine: [25, 0, 0], neck: [-20, 0, 0], uaL: [-35, 0, 20], faL: [-60, 0, 0], uaR: [-35, 0, -20], faR: [-60, 0, 0], thL: [-30, 0, 12], snL: [40, 0, 0], thR: [-30, 0, -12], snR: [40, 0, 0], ftL: [-10, 0, 0], ftR: [-10, 0, 0] })],
];
// --- throws (right-handed): crow hop, arm back, release, follow through
const THROW = [
  [0.0, P({ y: -0.08, spine: [10, -50, 0], neck: [0, 50, 0], uaL: [-80, 0, 30], faL: [-20, 0, 0], uaR: [10, 0, -85], faR: [-100, 0, 0], thL: [-40, 0, 10], snL: [30, 0, 0], thR: [-5, 0, -15], snR: [30, 0, 0] })],
  [0.16, P({ y: -0.12, spine: [10, -60, 0], neck: [0, 60, 0], uaL: [-90, 0, 40], faL: [-10, 0, 0], uaR: [-20, 0, -95], faR: [-115, 0, 0], thL: [-50, 0, 10], snL: [35, 0, 0], thR: [10, 0, -15], snR: [45, 0, 0] })],
  [0.3, P({ y: -0.16, spine: [35, 25, 0], neck: [-25, -10, 0], uaL: [-20, 0, 30], faL: [-80, 0, 0], uaR: [-140, 0, -25], faR: [-25, 0, 0], thL: [-45, 0, 8], snL: [30, 0, 0], thR: [25, 0, -10], snR: [70, 0, 0], ftR: [30, 0, 0] })],
  [0.6, P({ y: -0.12, spine: [30, 20, 0], neck: [-20, 0, 0], uaL: [-20, 0, 25], faL: [-70, 0, 0], uaR: [-50, 0, 20], faR: [-30, 0, 0], thL: [-35, 0, 8], snL: [35, 0, 0], thR: [-5, 0, -12], snR: [50, 0, 0] })],
];
const FIELD = [ // a grounder: down with the glove, two hands
  [0.0, P({ y: -0.42, spine: [62, 0, 0], neck: [-50, 0, 0], uaL: [-62, 0, 15], faL: [-10, 0, 0], uaR: [-58, 0, -12], faR: [-14, 0, 0], thL: [-80, 0, 28], snL: [100, 0, 0], ftL: [-20, 0, 0], thR: [-80, 0, -28], snR: [100, 0, 0], ftR: [-20, 0, 0] })],
  [0.35, P({ y: -0.3, spine: [40, 0, 0], neck: [-35, 0, 0], uaL: [-50, 0, 20], faL: [-60, 0, 0], uaR: [-45, 0, -20], faR: [-70, 0, 0], thL: [-60, 0, 20], snL: [80, 0, 0], thR: [-60, 0, -20], snR: [80, 0, 0], ftL: [-15, 0, 0], ftR: [-15, 0, 0] })],
];
const CATCH = [ // a ball in the air: glove up, the other hand covering
  [0.0, P({ y: -0.02, spine: [-6, 0, 0], neck: [12, 0, 0], uaL: [-150, 0, 10], faL: [-20, 0, 0], uaR: [-130, 0, -10], faR: [-40, 0, 0], thL: [-10, 0, 6], thR: [4, 0, -6], snR: [10, 0, 0] })],
  [0.4, P({ y: -0.06, spine: [10, 0, 0], neck: [-6, 0, 0], uaL: [-90, 0, 15], faL: [-60, 0, 0], uaR: [-80, 0, -15], faR: [-70, 0, 0], thL: [-14, 0, 6], snL: [16, 0, 0], thR: [-8, 0, -6], snR: [16, 0, 0] })],
];
const DIVE = [ // laid out, glove arm reaching
  [0.0, P({ y: -0.25, spine: [40, 0, 0], neck: [-30, 0, 0], uaL: [-150, 0, 15], faL: [0, 0, 0], uaR: [-60, 0, -40], faR: [-30, 0, 0], thL: [-40, 0, 5], snL: [60, 0, 0], thR: [10, 0, -5], snR: [20, 0, 0] })],
  [0.25, P({ y: -0.74, hips: [78, 0, 0], spine: [4, 0, 0], neck: [-70, 0, 0], head: [-10, 0, 0], uaL: [-170, 0, 5], faL: [0, 0, 0], uaR: [-120, 0, -30], faR: [-20, 0, 0], thL: [5, 0, 8], snL: [20, 0, 0], thR: [25, 0, -6], snR: [40, 0, 0], ftL: [40, 0, 0], ftR: [40, 0, 0] })],
];
const GETUP = [
  [0.0, DIVE[1][1]],
  [0.35, P({ y: -0.6, spine: [70, 0, 0], neck: [-50, 0, 0], uaL: [-60, 0, 20], faL: [-30, 0, 0], uaR: [-40, 0, -20], faR: [-30, 0, 0], thL: [-110, 0, 20], snL: [130, 0, 0], thR: [-60, 0, -10], snR: [140, 0, 0] })],
  [0.6, READY],
];
const JUMP = [
  [0.0, P({ y: -0.18, spine: [20, 0, 0], uaL: [-30, 0, 20], faL: [-40, 0, 0], uaR: [-30, 0, -20], faR: [-40, 0, 0], thL: [-50, 0, 8], snL: [80, 0, 0], thR: [-50, 0, -8], snR: [80, 0, 0], ftL: [-20, 0, 0], ftR: [-20, 0, 0] })],
  [0.25, P({ y: 0.02, spine: [-12, 0, 0], neck: [25, 0, 0], uaL: [-178, 0, 5], faL: [0, 0, 0], uaR: [-100, 0, -30], faR: [-20, 0, 0], thL: [-30, 0, 4], snL: [60, 0, 0], thR: [10, 0, -4], snR: [30, 0, 0], ftL: [30, 0, 0], ftR: [30, 0, 0] })],
  [0.7, P({ y: -0.1, spine: [10, 0, 0], uaL: [-90, 0, 15], faL: [-60, 0, 0], uaR: [-80, 0, -15], faR: [-70, 0, 0], thL: [-30, 0, 6], snL: [50, 0, 0], thR: [-30, 0, -6], snR: [50, 0, 0] })],
];
const OUTSIG = [[0, UMP], [0.2, P({ y: -0.05, spine: [0, -20, 0], uaR: [-30, 0, -80], faR: [-130, 0, 0], uaL: [0, 0, 10], faL: [-20, 0, 0] })], [0.35, P({ y: -0.08, spine: [5, -30, 0], uaR: [-10, 0, -100], faR: [-140, 0, 0], hdR: [0, 0, 0], uaL: [0, 0, 10], faL: [-20, 0, 0], thR: [-30, 0, -10], snR: [40, 0, 0] })], [1.2, P({ y: -0.08, spine: [5, -30, 0], uaR: [-10, 0, -100], faR: [-140, 0, 0], uaL: [0, 0, 10], faL: [-20, 0, 0], thR: [-30, 0, -10], snR: [40, 0, 0] })]];
const SAFESIG = [[0, UMP], [0.18, P({ y: -0.1, spine: [15, 0, 0], uaL: [-90, 0, 10], faL: [-30, 0, 0], uaR: [-90, 0, -10], faR: [-30, 0, 0] })], [0.4, P({ y: -0.14, spine: [18, 0, 0], uaL: [-80, 0, 85], faL: [0, 0, 0], uaR: [-80, 0, -85], faR: [0, 0, 0], thL: [-30, 0, 15], snL: [40, 0, 0], thR: [-30, 0, -15], snR: [40, 0, 0] })], [1.2, P({ y: -0.14, spine: [18, 0, 0], uaL: [-80, 0, 85], faL: [0, 0, 0], uaR: [-80, 0, -85], faR: [0, 0, 0], thL: [-30, 0, 15], snL: [40, 0, 0], thR: [-30, 0, -15], snR: [40, 0, 0] })]];
const CHEER = [[0, STAND], [0.3, P({ uaL: [-170, 0, 20], faL: [-10, 0, 0], uaR: [-170, 0, -20], faR: [-10, 0, 0] })]];

function runCycle(t, speed, back) {
  const f = speed > 6 ? 1.55 : 1.3, ph = t * f * Math.PI * 2, s = Math.sin(ph), c = Math.cos(ph);
  const amp = Math.min(1, speed / 7.5), sg = back ? -1 : 1;
  return P({ y: -0.05 - 0.04 * amp + Math.abs(c) * 0.06 * amp, spine: [14 * amp * sg, 0, 0], chest: [4, -s * 12 * amp, 0], neck: [-12 * amp, s * 8, 0],
    uaL: [-s * 55 * amp * sg, 0, 10], faL: [-75, 0, 0], uaR: [s * 55 * amp * sg, 0, -10], faR: [-75, 0, 0],
    thL: [s * 50 * amp * sg - 10, 0, 4], snL: [(s > 0 ? 25 : 85) * amp + 10, 0, 0], ftL: [-10, 0, 0],
    thR: [-s * 50 * amp * sg - 10, 0, -4], snR: [(s < 0 ? 25 : 85) * amp + 10, 0, 0], ftR: [-10, 0, 0] });
}

function mirrorPose(p) { // left-right mirror: swap L/R, negate y and z rotations
  const q = newPose(); q.y = p.y; q.yaw = -p.yaw;
  for (const n of BONES) {
    const m = n.endsWith('L') ? n.slice(0, -1) + 'R' : n.endsWith('R') ? n.slice(0, -1) + 'L' : n;
    q[m] = [p[n][0], -p[n][1], -p[n][2]];
  }
  return q;
}

// The pose for an actor's animation at time t (s). opt: { lefty, dur, speed, gloveHigh }
export function poseFor(anim, t, opt = {}) {
  let p, grip = null;
  switch (anim) {
    case 'ready': p = mix(READY, mix(READY, STAND, 0.25), (Math.sin(t * 2) + 1) * 0.1); break;
    case 'idle': p = STAND; break;
    case 'crouch': p = CROUCH; break;
    case 'ump': p = UMP; break;
    case 'set': p = SET; break;
    case 'lead': p = LEAD; break;
    case 'windup': p = keys(WIND, Math.min(1, t / (opt.dur || 1.1))); break;
    case 'pitch': p = keys(FOLLOW, t); break;
    case 'throw': p = keys(THROW, t); break;
    case 'field': p = keys(FIELD, t); break;
    case 'catch': p = keys(CATCH, t); break;
    case 'dive': case 'diveCatch': p = keys(DIVE, t); break;
    case 'getup': p = keys(GETUP, t); break;
    case 'jump': case 'jumpCatch': p = keys(JUMP, t); break;
    case 'stumble': p = keys(FIELD, 0.1); break;
    case 'run': p = runCycle(t, 6, false); break;
    case 'sprint': p = runCycle(t, 8, false); break;
    case 'runBack': p = runCycle(t, 5, false); break;
    case 'out': p = keys(OUTSIG, t); break;
    case 'safe': p = keys(SAFESIG, t); break;
    case 'cheer': p = keys(CHEER, t); break;
    case 'stance': { const w = (Math.sin(t * 2.4) + 1) * 0.5; p = mix(STANCE, LOAD, w * 0.25); grip = mixGrip(BAT_GRIP.stance, BAT_GRIP.load, w * 0.25); break; }
    case 'swing': {
      // load 0..0.06, to contact at 0.15, finish by 0.42
      if (t < 0.06) { p = mix(STANCE, LOAD, ease(t / 0.06)); grip = mixGrip(BAT_GRIP.stance, BAT_GRIP.load, t / 0.06); }
      else if (t < 0.15) { const k = ease((t - 0.06) / 0.09); p = mix(LOAD, CONTACT, k); grip = mixGrip(BAT_GRIP.load, BAT_GRIP.contact, k); }
      else if (t < 0.42) { const k = ease((t - 0.15) / 0.27); p = mix(CONTACT, FINISH, k); grip = mixGrip(BAT_GRIP.contact, BAT_GRIP.finish, k); }
      else { p = FINISH; grip = BAT_GRIP.finish; }
      break;
    }
    case 'check': { const k = Math.min(1, t / 0.1); p = mix(LOAD, mix(LOAD, CONTACT, 0.35), k); grip = mixGrip(BAT_GRIP.load, BAT_GRIP.contact, 0.3 * k); break; }
    case 'bunt': case 'buntHit': p = BUNT; grip = BAT_GRIP.bunt; break;
    default: p = STAND;
  }
  if (opt.lefty) p = mirrorPose(p);
  return { pose: p, grip };
}
function mixGrip(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

// Blend the rig toward a target pose (k = 1 snaps).
export function applyPose(rig, target, k) {
  const cur = rig.pose;
  cur.y += (target.y - cur.y) * k;
  for (const n of BONES) { const a = cur[n], b = target[n]; a[0] += (b[0] - a[0]) * k; a[1] += (b[1] - a[1]) * k; a[2] += (b[2] - a[2]) * k; rig.bones[n].rotation.set(a[0], a[1], a[2], 'YXZ'); }
  rig.bones.hips.position.y = OFF.hips[1] + cur.y;
}
export const SKIN_TONES = SKINS, HAIR_TONES = HAIR;

// ----------------------------------------------------------------------------------------------- the bat path + arm IK
// The bat is placed procedurally in the batter's model space (faces +z toward the plate; the pitcher is to the model's
// left, +x, for a right-handed hitter): H is where the hands grip, D the knob-to-barrel direction. Both arms are then
// solved with two-bone IK onto the handle, so the hands always hold the bat whatever the torso is doing.
const BK = {
  stance: { H: [-0.2, 1.36, 0.1], D: [-0.38, 0.84, -0.3] },
  load: { H: [-0.27, 1.34, 0.02], D: [-0.25, 0.86, -0.42] },
  launch: { H: [-0.16, 1.16, 0.2], D: [-0.9, 0.38, -0.1] },
  contact: { H: [0.06, 0.98, 0.36], D: [-0.12, -0.12, 0.98] },
  extend: { H: [0.28, 1.05, 0.28], D: [0.75, 0.05, 0.6] },
  finish: { H: [0.24, 1.42, -0.05], D: [-0.2, 0.35, -0.9] },
  bunt: { H: [0.02, 1.02, 0.42], D: [0.05, 0.12, 0.99] },
};
const nrm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function lerpK(a, b, t) { t = ease(Math.max(0, Math.min(1, t))); return { H: a.H.map((v, i) => v + (b.H[i] - v) * t), D: nrm3(a.D.map((v, i) => v + (b.D[i] - v) * t)) }; }
export function batPath(anim, t, aimY = 0.8) {
  let k;
  if (anim === 'stance') k = lerpK(BK.stance, BK.load, (Math.sin(t * 2.4) + 1) * 0.12);
  else if (anim === 'swing') {
    if (t < 0.06) k = lerpK(BK.stance, BK.load, t / 0.06);
    else if (t < 0.11) k = lerpK(BK.load, BK.launch, (t - 0.06) / 0.05);
    else if (t < 0.15) k = lerpK(BK.launch, BK.contact, (t - 0.11) / 0.04);
    else if (t < 0.22) k = lerpK(BK.contact, BK.extend, (t - 0.15) / 0.07);
    else k = lerpK(BK.extend, BK.finish, (t - 0.22) / 0.2);
  } else if (anim === 'check') k = lerpK(BK.load, BK.launch, Math.min(1, t / 0.08) * 0.6);
  else if (anim === 'bunt' || anim === 'buntHit') k = BK.bunt;
  else return null;
  // the swing plane drops for a low pitch and rises for a high one
  const dy = (aimY - 0.8) * 0.8;
  if (anim === 'swing' && t > 0.08 && t < 0.3) k = { H: [k.H[0], k.H[1] + dy, k.H[2]], D: k.D };
  if (anim === 'bunt' || anim === 'buntHit') k = { H: [k.H[0], k.H[1] + (aimY - 0.8) * 0.9, k.H[2]], D: k.D };
  return k;
}

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), DOWN = new THREE.Vector3(0, -1, 0);
function aimBone(bone, from, to) {
  // rotate the bone so its rest direction (-y, toward the child) points from 'from' to 'to' (world)
  const dir = _v.copy(to).sub(from).normalize();
  bone.parent.getWorldQuaternion(_pq);
  dir.applyQuaternion(_pq.invert());
  bone.quaternion.setFromUnitVectors(DOWN, dir);
  bone.updateMatrixWorld(true);
}
export function armIK(rig, s, target, pole) {
  const ua = rig.bones['ua' + s], fa = rig.bones['fa' + s], hd = rig.bones['hd' + s];
  const S = ua.getWorldPosition(new THREE.Vector3()), E0 = fa.getWorldPosition(new THREE.Vector3()), H0 = hd.getWorldPosition(new THREE.Vector3());
  const L1 = S.distanceTo(E0), L2 = E0.distanceTo(H0) + 0.04 * rig.group.scale.x;
  const toT = _a.copy(target).sub(S); let d = toT.length();
  d = Math.min(d, (L1 + L2) * 0.999); d = Math.max(d, Math.abs(L1 - L2) + 0.01);
  const dir = toT.normalize();
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), A = Math.acos(Math.max(-1, Math.min(1, cosA)));
  // bend plane from the pole direction
  const p = _b.copy(pole).sub(S); p.sub(dir.clone().multiplyScalar(p.dot(dir))).normalize();
  const E = S.clone().add(dir.clone().multiplyScalar(Math.cos(A) * L1)).add(p.multiplyScalar(Math.sin(A) * L1));
  const T = S.clone().add(dir.clone().multiplyScalar(d));
  aimBone(ua, S, E);
  aimBone(fa, E, T);
}
export function placeBat(rig, bat, k, lefty) {
  const g = rig.group;
  const H = new THREE.Vector3(lefty ? -k.H[0] : k.H[0], k.H[1], k.H[2]);
  const D = new THREE.Vector3(lefty ? -k.D[0] : k.D[0], k.D[1], k.D[2]).normalize();
  if (bat.parent !== g) g.add(bat);
  bat.position.copy(H).addScaledVector(D, -0.12 / g.scale.x * 1);
  bat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), D);
  bat.scale.setScalar(1 / g.scale.x);
  g.updateMatrixWorld(true);
  // the hands: bottom hand nearer the knob; elbows point down and out
  const bottom = lefty ? 'R' : 'L', top = lefty ? 'L' : 'R';
  const hb = g.localToWorld(H.clone().addScaledVector(D, -0.05)), ht = g.localToWorld(H.clone().addScaledVector(D, 0.05));
  const sideX = (s) => (s === 'L' ? 0.6 : -0.6);
  armIK(rig, bottom, hb, g.localToWorld(new THREE.Vector3(sideX(bottom), 0.6, -0.1)));
  armIK(rig, top, ht, g.localToWorld(new THREE.Vector3(sideX(top), 0.5, -0.3)));
}
