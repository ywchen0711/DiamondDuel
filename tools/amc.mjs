// Reader for the CMU Graphics Lab motion-capture format (Acclaim ASF skeleton + AMC motion), with forward kinematics.
// ASF bone: direction (unit, in the skeleton's zero pose), length, axis (Euler angles of the bone's local frame, in the
// given order) and dofs. Per frame the bone's world rotation is  W = W_parent * C * M * C^-1  where C is the axis rotation
// and M the AMC dof rotation (Rz * Ry * Rx, i.e. rotate about x first). A bone starts at its parent's end and ends at
// start + W * direction * length. Lengths are in the file's units, converted to metres by 0.0254 / units.length.
import * as THREE from '../lib/three.module.min.js';

const D2R = Math.PI / 180;
// Euler angles applied about x, then y, then z (matrix Rz * Ry * Rx) for any of the six orders the ASF can name
function eulerQ(vals, order) {
  // vals keyed by axis letter, order like 'XYZ' = x first
  const q = new THREE.Quaternion(), t = new THREE.Quaternion();
  for (const ax of order) {
    const v = (vals[ax] || 0) * D2R;
    t.setFromAxisAngle(ax === 'X' ? X : ax === 'Y' ? Y : Z, v);
    q.premultiply(t); // later rotations act in the fixed frame
  }
  return q;
}
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export function parseASF(text) {
  const lines = text.split(/\r?\n/);
  let units = 1, i = 0, sec = '';
  const bones = {}, order = [];
  const root = { name: 'root', order: [], axisOrder: 'XYZ', axis: [0, 0, 0] };
  let cur = null;
  const hier = {};
  for (; i < lines.length; i++) {
    const L = lines[i].trim(); if (!L || L[0] === '#') continue;
    if (L[0] === ':') { sec = L.split(/\s+/)[0]; const r = L.split(/\s+/).slice(1); if (sec === ':units') { /* next lines */ } continue; }
    const w = L.split(/\s+/);
    if (sec === ':units' && w[0] === 'length') units = +w[1];
    else if (sec === ':root') {
      if (w[0] === 'order') root.order = w.slice(1);
      if (w[0] === 'axis') root.axisOrder = w[1];
    } else if (sec === ':bonedata') {
      if (w[0] === 'begin') cur = { dof: [] };
      else if (w[0] === 'end') { bones[cur.name] = cur; order.push(cur.name); cur = null; }
      else if (cur) {
        if (w[0] === 'name') cur.name = w[1];
        else if (w[0] === 'direction') cur.dir = w.slice(1, 4).map(Number);
        else if (w[0] === 'length') cur.len = +w[1];
        else if (w[0] === 'axis') { cur.axis = w.slice(1, 4).map(Number); cur.axisOrder = w[4]; }
        else if (w[0] === 'dof') cur.dof = w.slice(1);
      }
    } else if (sec === ':hierarchy') {
      if (w[0] === 'begin' || w[0] === 'end') continue;
      hier[w[0]] = w.slice(1);
    }
  }
  const scale = 0.0254 / units; // file units -> metres
  const parent = {};
  for (const p in hier) for (const c of hier[p]) parent[c] = p;
  for (const n of order) {
    const b = bones[n]; b.parent = parent[n];
    const a = { X: b.axis[0], Y: b.axis[1], Z: b.axis[2] };
    b.C = eulerQ(a, b.axisOrder); b.Ci = b.C.clone().invert();
    b.offset = new THREE.Vector3(...b.dir).multiplyScalar(b.len * scale);
  }
  // topological order from the root
  const topo = []; const visit = (n) => { for (const c of hier[n] || []) { topo.push(c); visit(c); } }; visit('root');
  return { bones, topo, root, scale, hier };
}

export function parseAMC(text) {
  const frames = []; let f = null;
  for (const raw of text.split(/\r?\n/)) {
    const L = raw.trim(); if (!L || L[0] === '#' || L[0] === ':') continue;
    if (/^\d+$/.test(L)) { f = {}; frames.push(f); continue; }
    const w = L.split(/\s+/); f[w[0]] = w.slice(1).map(Number);
  }
  return frames;
}

// World rotations (quaternions) and joint positions (bone start / end, metres) of one frame
export function fk(asf, fr) {
  const { bones, topo, root, scale } = asf;
  const rv = fr.root, rvals = {}; root.order.forEach((k, j) => { rvals[k] = rv[j]; });
  const rq = eulerQ({ X: rvals.RX, Y: rvals.RY, Z: rvals.RZ }, root.axisOrder);
  const rp = new THREE.Vector3(rvals.TX, rvals.TY, rvals.TZ).multiplyScalar(scale);
  const W = { root: rq }, end = { root: rp }, start = { root: rp };
  for (const n of topo) {
    const b = bones[n], vals = {}; (fr[n] || []).forEach((v, j) => { vals[b.dof[j][1].toUpperCase()] = v; });
    const M = eulerQ(vals, 'XYZ');
    const w = W[b.parent].clone().multiply(b.C).multiply(M).multiply(b.Ci);
    W[n] = w; start[n] = end[b.parent].clone(); end[n] = start[n].clone().add(b.offset.clone().applyQuaternion(w));
  }
  return { W, start, end };
}
