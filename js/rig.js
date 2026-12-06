// Ballplayers built in code: a 19-bone skeleton with smoothly skinned body parts (lathed jersey, baggy pants, stirrup
// socks, cleats, a modelled head and hands), merged into one SkinnedMesh per player (one draw call), coloured per team
// through vertex colours and a per-player kit texture carrying the name, number and club wordmark. Baseball motions (windup and delivery, stance, swing,
// check swing, bunt, run, slide-free base running, ready crouch, catcher's squat, fielding a grounder, catches, dives, wall
// jumps, throws, umpire signals) are authored here as joint-angle keyframes and procedural cycles, then blended. The pitching
// delivery and the batting stance, stride and swing are motion capture (js/mocap.js) when its clips have loaded.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/BufferGeometryUtils.js';
import { CLIP, pitchPose, swingPose, makePose } from './mocap.js';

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

// ----------------------------------------------------------------------------------------------- body construction
// Every body part is an indexed geometry placed in bind-pose model space, painted one colour and skinned by a weight
// function of the vertex position: limbs blend smoothly between the two bones either side of a joint (linear blend
// skinning), so knees, elbows, hips and the waist bend as one continuous surface instead of separate capsules.
const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// weights for a vertical chain: list of [bone, yTop] from the top down; each joint blends over +-hw around yTop of the lower bone
function chainW(list, hw) {
  return (x, y) => {
    for (let i = list.length - 1; i > 0; i--) {
      const [lo, yj] = list[i], h = Array.isArray(hw) ? hw[i - 1] : hw;
      if (y < yj + h) { const up = list[i - 1][0], k = sstep(yj - h, yj + h, y); return k > 0 ? [[lo, 1 - k], [up, k]] : [[lo, 1]]; }
    }
    return [[list[0][0], 1]];
  };
}
const ONE = (b) => () => [[b, 1]];
const WHITE_UV = [0.97, 0.03]; // a pure white texel in every player's kit texture

function finish(g, wfn, color, keepUV) {
  const n = g.attributes.position.count, pos = g.attributes.position;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const w = wfn(pos.getX(i), pos.getY(i), pos.getZ(i));
    for (let k = 0; k < w.length && k < 4; k++) { si[i * 4 + k] = BONES.indexOf(w[k][0]); sw[i * 4 + k] = w[k][1]; }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!keepUV || !g.attributes.uv) { const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = WHITE_UV[0]; uv[i * 2 + 1] = WHITE_UV[1]; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.index) { const idx = []; for (let i = 0; i < n; i++) idx.push(i); g.setIndex(idx); }
  return g;
}
// a lathed tube: prof = [[radius, y], ...] from the bottom up, an elliptical cross-section (sx, sz), centred on (cx, cz)
function tube(prof, seg, sx = 1, sz = 1, cx = 0, cz = 0) {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), seg);
  g.scale(sx, 1, sz); g.translate(cx, 0, cz); return g;
}
const ball = (r, seg, sx, sy, sz, x, y, z) => { const g = new THREE.SphereGeometry(r, seg, Math.max(4, Math.round(seg * 0.7))); g.scale(sx, sy, sz); g.translate(x, y, z); return g; };
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz))); g.translate(x, y, z); return g; };

// The torso surface: radius (x half-width) by height, and the depth ratio. Used for the jersey and for the lettering
// patches, which follow the same surface a few millimetres proud of it.
const TORSO = [[0.96, 0.162], [1.04, 0.158], [1.14, 0.152], [1.24, 0.16], [1.33, 0.172], [1.4, 0.18], [1.45, 0.172], [1.49, 0.14], [1.52, 0.09], [1.54, 0.068]];
const TORSO_D = 0.64;
function torsoR(y) { for (let i = 0; i < TORSO.length - 1; i++) { const [y0, r0] = TORSO[i], [y1, r1] = TORSO[i + 1]; if (y <= y1) return r0 + (r1 - r0) * Math.max(0, (y - y0) / (y1 - y0)); } return TORSO[TORSO.length - 1][1]; }
const torsoW = chainW([['neck', 9], ['chest', 1.5], ['spine', 1.27], ['hips', 1.09]], [0.035, 0.06, 0.06]);
// a patch of the torso surface for theta in [t0, t1] (theta = +pi/2 is the chest, -pi/2 the back), y in [y0, y1],
// textured with the canvas rectangle [px0, py0, px1, py1] of a W x H texture
function torsoPatch(t0, t1, y0, y1, rect, W, H, bulk, lift = 0.004) {
  const nu = 10, nv = 6, pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const th = t1 - (t1 - t0) * i / nu, y = y0 + (y1 - y0) * j / nv, r = torsoR(y) * bulk + lift;
    pos.push(r * Math.cos(th), y, r * TORSO_D * Math.sin(th));
    uv.push((rect[0] + (rect[2] - rect[0]) * i / nu) / W, 1 - (rect[3] - (rect[3] - rect[1]) * j / nv) / H);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  // make sure the faces point outward
  const n = g.attributes.normal, p = g.attributes.position; const mid = Math.floor(p.count / 2);
  if (n.getX(mid) * p.getX(mid) + n.getZ(mid) * p.getZ(mid) < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k]; idx[k] = idx[k + 1]; idx[k + 1] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}

// The kit texture of one player: the name and number on the back, the club's wordmark on the chest, white elsewhere.
const KIT_W = 512, KIT_H = 256;
export function kitTexture(look) {
  const cv = document.createElement('canvas'); cv.width = KIT_W; cv.height = KIT_H; const c = cv.getContext('2d');
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, KIT_W, KIT_H);
  c.fillStyle = look.jersey; c.fillRect(0, 0, 448, KIT_H);
  const L = look.letters || {}, fg = L.fg || '#ffffff', ol = L.outline || '#000000';
  const txt = (s, x, y, font, w, maxW) => { c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = w; c.strokeStyle = ol; const m = c.measureText(s).width, sx = maxW && m > maxW ? maxW / m : 1; c.save(); c.translate(x, y); c.scale(sx, 1); c.strokeText(s, 0, 0); c.fillStyle = fg; c.fillText(s, 0, 0); c.restore(); };
  // back: name arched over the number
  if (L.name) txt(L.name.toUpperCase(), 128, 38, 'bold 50px Oswald, Arial Narrow, Arial', 7, 226);
  if (L.num != null) txt(String(L.num), 128, 160, 'bold 140px Oswald, Arial Narrow, Arial', 12, 220);
  // chest: wordmark with a small number below-left
  if (L.team) txt(L.team, 352, 52, 'italic bold 52px Georgia, "Times New Roman", serif', 7, 176);
  if (L.num != null) txt(String(L.num), 300, 128, 'bold 60px Oswald, Arial Narrow, Arial', 6, 80);
  // piping strip and sleeve band in the trim colour
  c.fillStyle = look.trim; c.fillRect(256, 200, 192, 56);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const TRIM_UV = [352 / KIT_W, 1 - 228 / KIT_H];

// A player model. look: { jersey, pants, socks, cap, under, trim, skin, hair, ump, shoes, bulk, letters: { name, num, team, fg, outline } }
// opt.seg: tessellation (lower on weak devices)
export function buildPlayer(look, mat, opt = {}) {
  const W = (n) => worldOf(n), seg = opt.seg || 14, bulk = look.bulk || 1;
  const J = look.jersey, P = look.pants, S = look.socks, U = look.under, K = look.skin;
  const parts = [];
  const add = (g, w, col, keepUV) => parts.push(finish(g, w, col, keepUV));
  const head = W('head');
  // ---- trunk: the jersey, belt and the seat of the pants
  add(tube(TORSO.map(([y, r]) => [r * bulk, y]).concat([[0.001, 1.545]]), seg + 4, 1, TORSO_D), torsoW, J);
  add(tube([[0.168 * bulk, 0.975], [0.17 * bulk, 0.985], [0.17 * bulk, 1.025], [0.166 * bulk, 1.035]], seg + 4, 1, TORSO_D + 0.03), ONE('hips'), '#1b1b1d');
  add(box(0.05, 0.035, 0.012, 0, 1.005, 0.168 * bulk * (TORSO_D + 0.03) + 0.004), ONE('hips'), '#c9c9c9');
  const pelvisW = (x, y) => { if (y < 0.93 && Math.abs(x) > 0.02) { const k = sstep(0.93, 0.83, y) * 0.55; return [['hips', 1 - k], [x > 0 ? 'thL' : 'thR', k]]; } return [['hips', 1]]; };
  add(tube([[0.001, 0.8], [0.07 * bulk, 0.808], [0.13 * bulk, 0.835], [0.16 * bulk, 0.88], [0.168 * bulk, 0.93], [0.168 * bulk, 0.985]], seg + 4, 1, 0.7), pelvisW, P);
  // jersey trim: placket down the front and the collar
  { const g = torsoPatch(Math.PI / 2 - 0.035, Math.PI / 2 + 0.035, 0.99, 1.47, [260, 205, 444, 250], KIT_W, KIT_H, bulk, 0.003); add(g, torsoW, '#ffffff', true); }
  add(tube([[0.128 * bulk, 1.497], [0.13 * bulk, 1.504], [0.1, 1.522], [0.092, 1.516]], seg + 4, 1, TORSO_D * 1.04), torsoW, look.trim);
  // back: name and number; chest: wordmark
  if (look.letters) {
    add(torsoPatch(-Math.PI / 2 - 0.95, -Math.PI / 2 + 0.95, 1.1, 1.45, [6, 4, 250, 250], KIT_W, KIT_H, bulk), torsoW, '#ffffff', true);
    add(torsoPatch(Math.PI / 2 - 1.05, Math.PI / 2 + 1.05, 1.24, 1.42, [260, 6, 444, 100], KIT_W, KIT_H, bulk), torsoW, '#ffffff', true);
    add(torsoPatch(Math.PI / 2 + 0.25, Math.PI / 2 + 0.75, 1.12, 1.22, [262, 96, 340, 160], KIT_W, KIT_H, bulk), torsoW, '#ffffff', true);
  }
  // ---- neck and head
  add(tube([[0.07, 1.46], [0.066, 1.53], [0.062, 1.6], [0.056, 1.645]], seg, 1, 1.05, 0, -0.008), chainW([['head', 9], ['neck', 1.6], ['chest', 1.5]], 0.03), K);
  const HY = head[1] + 0.095;
  const HW = ONE('head');
  add(ball(0.1, seg + 2, 0.9, 1.08, 1.0, 0, HY, 0.0), HW, K);
  add(ball(0.07, seg, 0.95, 0.75, 0.9, 0, HY - 0.06, 0.035), HW, K); // jaw and chin
  add(new THREE.ConeGeometry(0.017, 0.045, 6).rotateX(Math.PI / 2 + 0.35).translate(0, HY - 0.012, 0.104), HW, K); // nose
  for (const s of [1, -1]) {
    add(ball(0.024, 8, 0.45, 1, 0.75, s * 0.09, HY - 0.005, -0.005), HW, K); // ears
    add(ball(0.0125, 8, 1.2, 0.8, 0.6, s * 0.035, HY + 0.012, 0.092), HW, '#f4f1ea'); // eye whites
    add(ball(0.0075, 6, 1, 1, 0.6, s * 0.035, HY + 0.012, 0.0985), HW, '#20160f'); // irises
    add(box(0.034, 0.008, 0.01, s * 0.036, HY + 0.033, 0.094, 0.15, 0, -s * 0.08), HW, look.hair); // brows
  }
  add(box(0.03, 0.006, 0.006, 0, HY - 0.052, 0.098), HW, '#8a4b3c'); // mouth
  // hair at the back and sides, below the cap line
  add(new THREE.SphereGeometry(0.103, seg, 8, Math.PI * 0.85, Math.PI * 1.3, Math.PI * 0.3, Math.PI * 0.3).scale(0.92, 1.08, 1.02).translate(0, HY, -0.003), HW, look.hair);
  // ---- arms: sleeve, deltoid, upper arm, forearm (the undershirt), hand
  for (const s of ['L', 'R']) {
    const ua = W('ua' + s), hd = W('hd' + s), sg = s === 'L' ? 1 : -1, x = ua[0];
    const armW = chainW([['chest', 9], ['ua' + s, 1.445], ['fa' + s, 1.15], ['hd' + s, 0.89]], [0.02, 0.045, 0.025]);
    add(ball(0.066, seg, 1, 1.05, 1.02, x - sg * 0.012, 1.42, 0), ONE('ua' + s), J);
    add(tube([[0.001, 1.235], [0.074, 1.24], [0.072, 1.27], [0.072, 1.36], [0.07, 1.44], [0.04, 1.47]], seg, 1, 1, x, 0), armW, J);
    add(tube([[0.074, 1.235], [0.0755, 1.248], [0.0745, 1.262], [0.073, 1.258]], seg, 1, 1, x, 0), armW, look.trim);
    add(tube([[0.038, 0.885], [0.041, 0.93], [0.047, 1.02], [0.05, 1.1], [0.051, 1.17], [0.054, 1.26]], seg, 1, 1, x, 0), armW, U);
    // hand: palm, fingers and thumb, palm facing the body
    const hc = look.batGlove && !look.glove ? look.batGlove : K;
    add(box(0.032, 0.085, 0.078, x, hd[1] - 0.045, 0.004), ONE('hd' + s), hc);
    add(box(0.028, 0.075, 0.074, x - sg * 0.006, hd[1] - 0.115, 0.008, 0, 0, sg * 0.18), ONE('hd' + s), hc);
    add(box(0.022, 0.06, 0.024, x - sg * 0.016, hd[1] - 0.05, 0.048, -0.5, 0, sg * 0.35), ONE('hd' + s), hc);
    if (look.glove === s) { const g = gloveGeo(sg); g.translate(x, hd[1], 0); add(g, ONE('hd' + s), look.gloveColor || '#7a4a22'); }
  }
  // ---- legs: baggy pant leg over thigh and knee, stirrup socks, cleats
  for (const s of ['L', 'R']) {
    const th = W('th' + s), ft = W('ft' + s), x = th[0];
    const legW = chainW([['hips', 9], ['th' + s, 0.94], ['sn' + s, 0.5], ['ft' + s, 0.08]], [0.05, 0.06, 0.035]);
    add(tube([[0.001, 0.33], [0.064, 0.335], [0.07, 0.36], [0.074, 0.42], [0.078, 0.5], [0.083, 0.6], [0.09, 0.72], [0.096 * bulk, 0.84], [0.1 * bulk, 0.93], [0.06, 0.97]], seg, 1, 1.02, x, 0.002), legW, P);
    // socks in the club colour with a band of stripes below the pant leg
    add(tube([[0.043, 0.07], [0.047, 0.11], [0.056, 0.2], [0.06, 0.28], [0.062, 0.36], [0.058, 0.38]], seg, 1, 1.05, x, -0.004), legW, S);
    add(tube([[0.0605, 0.262], [0.0665, 0.27], [0.0675, 0.3], [0.0618, 0.307]], seg, 1, 1.05, x, -0.004), legW, look.trim === S ? '#f4f4f0' : look.trim);
    // cleat: rounded upper, sole, heel
    add(ball(0.06, seg, 0.85, 0.72, 2.25, x, 0.052, 0.048), ONE('ft' + s), look.shoes || '#141416');
    add(box(0.098, 0.022, 0.285, x, 0.012, 0.05), ONE('ft' + s), '#e8e8e4');
    add(box(0.101, 0.012, 0.12, x, 0.06, 0.035), ONE('ft' + s), look.shoeTrim || '#e8e8e4');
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
  return { group, mesh, bones, skel, pose: newPose(), look };
}

// Extra skinned layers bound to a rig's skeleton (catcher's gear, the plate umpire's protector). parts: [[geo, weightFn, colour]]
function layer(rig, parts, mat) {
  const geo = mergeGeometries(parts.map(([g, w, c]) => finish(g, w, c)), false);
  const m = new THREE.SkinnedMesh(geo, mat); m.frustumCulled = false;
  rig.group.add(m); rig.group.updateMatrixWorld(true); m.bind(rig.skel, rig.mesh.bindMatrix);
  return m;
}
// catcher's (or umpire's) chest protector and shin guards
export function catcherGear(rig, mat, colors = {}, shins = true) {
  const c1 = colors.main || '#1d2433', c2 = colors.edge || '#9aa3ad';
  const p = [];
  const torsoFront = (y0, y1, t0, t1, lift, col) => { const g = torsoPatch(t0, t1, y0, y1, [0, 0, 1, 1], 1, 1, rig.look.bulk || 1, lift); p.push([g, torsoW, col]); };
  torsoFront(1.02, 1.5, Math.PI / 2 - 1.15, Math.PI / 2 + 1.15, 0.03, c1);
  torsoFront(1.0, 1.02, Math.PI / 2 - 1.1, Math.PI / 2 + 1.1, 0.031, c2);
  p.push([ball(0.1, 10, 1.25, 0.32, 0.6, 0, 1.49, 0.07), ONE('chest'), c1]);
  if (shins) for (const s of ['L', 'R']) {
    const x = worldOf('th' + s)[0], legW = chainW([['th' + s, 9], ['sn' + s, 0.5], ['ft' + s, 0.08]], [0.03, 0.03]);
    p.push([tube([[0.001, 0.1], [0.07, 0.11], [0.082, 0.2], [0.086, 0.34], [0.084, 0.44], [0.001, 0.47]], 10, 1.05, 0.8, x, 0.03), legW, c1]);
    p.push([ball(0.06, 10, 1.1, 1.1, 0.9, x, 0.5, 0.06), legW, c1]);
    p.push([box(0.12, 0.05, 0.16, x, 0.09, 0.07), ONE('ft' + s), c1]);
  }
  return layer(rig, p, mat);
}

// ----------------------------------------------------------------------------------------------- props
// A fielder's glove around the hand origin (hand hangs along -y, palm facing the body; sg = +1 for the left hand).
function gloveGeo(sg) {
  const parts = [];
  // the palm pad and back, as one fat paddle
  parts.push(ball(0.1, 12, 0.42, 1.0, 0.68, -sg * 0.004, -0.11, 0.01));
  // four fingers fanned at the top
  for (let i = 0; i < 4; i++) { const g = new THREE.CapsuleGeometry(0.022, 0.1, 3, 8); g.rotateX((i - 1.5) * 0.12); g.translate(-sg * 0.006, -0.19 - Math.abs(i - 1.5) * -0.008, -0.045 + i * 0.03); parts.push(g); }
  // thumb out to the front, web between thumb and fingers
  { const g = new THREE.CapsuleGeometry(0.024, 0.09, 3, 8); g.rotateX(-0.75); g.translate(-sg * 0.01, -0.11, 0.085); parts.push(g); }
  parts.push(box(0.012, 0.07, 0.06, -sg * 0.026, -0.17, 0.062, 0.4, 0, 0));
  // wrist strap
  parts.push(ball(0.05, 10, 0.8, 0.5, 1.0, 0, -0.035, 0.004));
  return mergeGeometries(parts.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g.index ? g : g; }), false);
}
export function makeGlove(mat, sg) {
  const g = gloveGeo(sg); const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}

// Headwear on the head bone (local space; the head centre is ~0.095 m above the bone). Returns { cap, helmet }.
export function makeHeadwear(capMat, helmetMat) {
  const HY = 0.095;
  // ball cap: a soft crown, a curved brim, the button, and the club initial on the front panel
  const crown = new THREE.SphereGeometry(0.106, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.5); crown.scale(0.97, 0.78, 1.04); crown.translate(0, HY + 0.028, -0.004);
  const brim = new THREE.CylinderGeometry(0.1, 0.1, 0.008, 18, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
  { const p = brim.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setXYZ(i, x * 0.92, p.getY(i) - Math.max(0, z) * 0.12 - x * x * 1.6, z * 0.75 + 0.012); } brim.computeVertexNormals(); }
  brim.translate(0, HY + 0.03, 0.05);
  const button = new THREE.SphereGeometry(0.01, 6, 4).translate(0, HY + 0.11, -0.004);
  const cap = new THREE.Group();
  cap.add(new THREE.Mesh(mergeGeometries([crown, brim, button].map((g) => { g.deleteAttribute('uv'); return g; })), capMat));
  // batting helmet: glossy shell, short brim, the ear flap on the side facing the pitcher (+x for a right-handed hitter)
  const shell = new THREE.SphereGeometry(0.124, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6); shell.scale(0.98, 0.92, 1.08); shell.translate(0, HY + 0.012, -0.01);
  const hb = new THREE.CylinderGeometry(0.115, 0.115, 0.01, 16, 1, false, -Math.PI * 0.32, Math.PI * 0.64);
  { const p = hb.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, p.getY(i) - Math.max(0, z) * 0.1); } hb.computeVertexNormals(); }
  hb.translate(0, HY + 0.012, 0.035);
  const flap = new THREE.SphereGeometry(0.126, 12, 8, Math.PI * 0.72, Math.PI * 0.4, Math.PI * 0.5, Math.PI * 0.26); flap.scale(1.0, 1.05, 1.06); flap.translate(0, HY + 0.01, -0.012);
  const helmet = new THREE.Group();
  helmet.add(new THREE.Mesh(mergeGeometries([shell, hb, flap].map((g) => { g.deleteAttribute('uv'); return g; })), helmetMat));
  for (const m of [...cap.children, ...helmet.children]) m.castShadow = true;
  return { cap, helmet };
}
// A catcher's/umpire's mask: padded frame and a bar cage, worn over a backwards helmet (catcher) or cap (umpire).
export function makeMask(mat) {
  const HY = 0.095, parts = [];
  for (let i = 0; i < 4; i++) parts.push(new THREE.TorusGeometry(0.11, 0.0055, 4, 16, Math.PI * 0.8).rotateZ(Math.PI * 0.1).rotateX(Math.PI / 2).scale(1, 1, 1).translate(0, HY + 0.04 - i * 0.045, 0.0).scale(0.95, 1, 1.12));
  for (const x of [-0.035, 0.035]) parts.push(new THREE.BoxGeometry(0.007, 0.18, 0.007).translate(x, HY - 0.025, 0.125));
  parts.push(new THREE.TorusGeometry(0.1, 0.014, 5, 18).scale(0.85, 1.1, 1).translate(0, HY - 0.02, 0.105));
  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }));
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}

export function makeBat(mat) {
  // a profile from knob to barrel end (length 0.86 m), lathed: grip tape up the handle, maple barrel, a cupped end
  const prof = [[0.0, 0.0], [0.024, 0.0], [0.026, 0.006], [0.025, 0.014], [0.013, 0.022], [0.012, 0.25], [0.016, 0.42], [0.026, 0.58], [0.032, 0.7], [0.033, 0.84], [0.031, 0.856], [0.02, 0.858], [0.016, 0.85], [0.0, 0.852]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 14);
  const p = g.attributes.position, n = p.count, col = new Float32Array(n * 3), wood = new THREE.Color('#c99a5b'), tape = new THREE.Color('#1d1d1f'), knob = new THREE.Color('#2a2a2c');
  for (let i = 0; i < n; i++) { const y = p.getY(i); const c = y < 0.024 ? knob : y < 0.28 ? tape : wood; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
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

// The pose for an actor's animation at time t (s). opt: { lefty, dur, id, target, ground, sf, aim }
// Returns { pose, grip, bat, poles, mocap }: pose is { q: [19 quaternions], root } in the rig's model space.
const MOCAP_PITCH = new Set(['set', 'windup', 'pitch']), MOCAP_BAT = new Set(['stance', 'swing', 'check']);
export function isMocap(anim, bat) { return bat ? MOCAP_BAT.has(anim) && !!CLIP.swing : MOCAP_PITCH.has(anim) && !!CLIP.pitch; }
export function poseFor(anim, t, opt = {}, out = makePose()) {
  if (opt.bat && isMocap(anim, true)) { const p = swingPose(anim, t, opt, out); if (p) return { pose: p, bat: p.bat, poles: p.poles, mocap: true }; }
  if (!opt.bat && opt.pitcher && isMocap(anim, false)) { const p = pitchPose(anim, t, opt, out); if (p) return { pose: p, mocap: true }; }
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
  return { pose: eulerToQ(p, out), grip, mocap: false };
}
function mixGrip(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
const _eu = new THREE.Euler();
// a keyframed (joint-angle) pose as quaternions and a hip position
function eulerToQ(p, out) {
  BONES.forEach((n, i) => { const a = p[n]; out.q[i].setFromEuler(_eu.set(a[0], a[1], a[2], 'YXZ')); });
  out.root.set(0, OFF.hips[1] + p.y, 0); out.mocap = false;
  return out;
}

// Blend the rig toward a target pose (k = 1 snaps). The blend state is kept apart from the bones, so the arm IK that
// later holds the bat never feeds back into it.
export function applyPose(rig, target, k) {
  if (!rig.cq) { rig.cq = BONES.map((n) => rig.bones[n].quaternion.clone()); rig.croot = rig.bones.hips.position.clone(); }
  BONES.forEach((n, i) => { const c = rig.cq[i]; if (k >= 1) c.copy(target.q[i]); else c.slerp(target.q[i], k); rig.bones[n].quaternion.copy(c); });
  if (k >= 1) rig.croot.copy(target.root); else rig.croot.lerp(target.root, k);
  rig.bones.hips.position.copy(rig.croot);
}
export const SKIN_TONES = SKINS, HAIR_TONES = HAIR;
export { BONES, PARENT, OFF };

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
export function placeBat(rig, bat, k, lefty, poles = null) {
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
  // the elbows bend toward the poles: the captured elbows when the swing is motion capture, else down and out
  const pole = (s, y, z) => g.localToWorld(poles ? poles[s].clone() : new THREE.Vector3(sideX(s), y, z));
  armIK(rig, bottom, hb, pole(bottom, 0.6, -0.1));
  armIK(rig, top, ht, pole(top, 0.5, -0.3));
}
