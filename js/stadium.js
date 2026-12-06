// The ballpark, built in code: the playing surface painted into two canvas textures (the whole field, and a sharper one of
// the infield), with mow stripes, the dirt, chalk lines and boxes; the mound, plate, bases and rubber; the outfield wall
// with distance markers, the batter's eye, foul poles; a seating bowl and outfield bleachers with an instanced crowd that
// can cheer; dugouts, backstop net, light towers, a scoreboard, mountains and sky. Static meshes are merged per material.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/BufferGeometryUtils.js';
import { BASES, BASE, MOUND, fenceDist, wallHeight, INFIELD_DIRT_R, TRACK_W, POLE_H, BACKSTOP_Z, FT } from './field.js';
import { asset } from './assets.js';

const GRASS_A = '#3f8a3a', GRASS_B = '#4c9a43', FOUL_GRASS = '#3a7f36', DIRT = '#b07a4f', DIRT_DARK = '#9c6a43', TRACK = '#8f6646', CHALK = '#f4f1e8';

function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }

// Paint the field into a canvas covering world x in [x0, x1], z in [z0, z1].
function paintField(W, H, x0, x1, z0, z1, img) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const sx = W / (x1 - x0), sz = H / (z1 - z0);
  const X = (x) => (x - x0) * sx, Z = (z) => (z1 - z) * sz, S = (m) => m * sx;
  const P = (x, z) => [X(x), Z(z)];
  const pathPoly = (pts) => { c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(...P(x, z)) : c.moveTo(...P(x, z)))); c.closePath(); };
  // foul-territory grass everywhere
  c.fillStyle = FOUL_GRASS; c.fillRect(0, 0, W, H);
  if (img.grass) { c.globalAlpha = 0.35; const pat = c.createPattern(img.grass, 'repeat'); const m = new DOMMatrix(); m.scaleSelf(S(5) / img.grass.width, S(5) / img.grass.width); pat.setTransform(m); c.fillStyle = pat; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  // fair territory: the fan out to the wall
  const fan = [[0, 0]]; for (let a = -45; a <= 45; a += 1) { const r = a * Math.PI / 180; const d = fenceDist(r) + 0.5; fan.push([Math.sin(r) * d, Math.cos(r) * d]); }
  c.save(); pathPoly(fan); c.clip();
  c.fillStyle = GRASS_A; c.fillRect(0, 0, W, H);
  // mow stripes: bands across the field, and a checker in the outfield
  c.fillStyle = GRASS_B;
  for (let k = -40; k < 40; k++) { const w = 4.6; const a = [k * w, 0], b = [k * w + w / 2, 0]; c.beginPath(); c.moveTo(...P(a[0] - 200, a[0] + 200)); c.lineTo(...P(b[0] - 200, b[0] + 200)); c.lineTo(...P(b[0] + 200, -b[0] + 200 - 400)); c.lineTo(...P(a[0] + 200, -a[0] + 200 - 400)); c.closePath(); }
  // diagonal stripes one way
  c.save(); c.globalAlpha = 0.55;
  for (let k = -60; k < 60; k += 2) { const w = 5; c.beginPath(); c.moveTo(...P(-150, k * w - 150)); c.lineTo(...P(150, k * w + 150)); c.lineTo(...P(150, k * w + w + 150)); c.lineTo(...P(-150, k * w + w - 150)); c.closePath(); c.fill(); }
  c.globalAlpha = 0.3;
  for (let k = -60; k < 60; k += 2) { const w = 5; c.beginPath(); c.moveTo(...P(150, k * w - 150)); c.lineTo(...P(-150, k * w + 150)); c.lineTo(...P(-150, k * w + w + 150)); c.lineTo(...P(150, k * w + w - 150)); c.closePath(); c.fill(); }
  c.restore();
  if (img.grass) { c.globalAlpha = 0.28; const pat = c.createPattern(img.grass, 'repeat'); const m = new DOMMatrix(); m.scaleSelf(S(4) / img.grass.width, S(4) / img.grass.width); pat.setTransform(m); c.fillStyle = pat; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  // warning track
  const trk = []; for (let a = -46; a <= 46; a += 1) { const r = a * Math.PI / 180, d = fenceDist(r) + 1; trk.push([Math.sin(r) * d, Math.cos(r) * d]); }
  for (let a = 46; a >= -46; a -= 1) { const r = a * Math.PI / 180, d = fenceDist(r) - TRACK_W; trk.push([Math.sin(r) * d, Math.cos(r) * d]); }
  pathPoly(trk); c.fillStyle = TRACK; c.fill();
  c.restore();
  // the infield dirt: an arc of 95 ft around the rubber, reaching a couple of metres outside the lines
  c.save(); pathPoly([[0, -2], [95, 93], [-95, 93]]); c.clip(); c.beginPath(); c.arc(...P(MOUND.x, MOUND.z), S(INFIELD_DIRT_R), 0, Math.PI * 2); c.fillStyle = DIRT; c.fill();
  if (img.dirt) { c.clip(); c.globalAlpha = 0.45; const pat = c.createPattern(img.dirt, 'repeat'); const m = new DOMMatrix(); m.scaleSelf(S(3) / img.dirt.width, S(3) / img.dirt.width); pat.setTransform(m); c.fillStyle = pat; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  c.restore();
  // the infield grass square, inset from the base paths
  const ins = 0.9, h = BASE / Math.SQRT2;
  const q = (u, v) => [(v - u) / Math.SQRT2, (u + v) / Math.SQRT2]; // (u, v) along the 1B/3B lines -> (x, z)
  c.save(); c.beginPath(); pathPoly([q(ins, ins), q(BASE - ins, ins), q(BASE - ins, BASE - ins), q(ins, BASE - ins)]);
  c.fillStyle = GRASS_A; c.fill(); c.clip(); c.fillStyle = GRASS_B; c.globalAlpha = 0.5;
  for (let k = -20; k < 20; k += 2) { c.beginPath(); c.moveTo(...P(-60, k * 2.5 - 60)); c.lineTo(...P(60, k * 2.5 + 60)); c.lineTo(...P(60, k * 2.5 + 62.5)); c.lineTo(...P(-60, k * 2.5 - 57.5)); c.closePath(); c.fill(); }
  c.globalAlpha = 1;
  if (img.grass) { c.globalAlpha = 0.25; const pat = c.createPattern(img.grass, 'repeat'); const m = new DOMMatrix(); m.scaleSelf(S(3) / img.grass.width, S(3) / img.grass.width); pat.setTransform(m); c.fillStyle = pat; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  c.restore();
  // cut-outs around the bases, the home circle, the mound, and the running lane to first
  const disc = (x, z, r, col = DIRT) => { c.beginPath(); c.arc(...P(x, z), S(r), 0, Math.PI * 2); c.fillStyle = col; c.fill(); };
  for (const b of BASES.slice(1)) disc(b.x, b.z, 2.9);
  disc(0, 0.3, 4.0);
  disc(MOUND.x, MOUND.z, MOUND.r, DIRT_DARK);
  disc(MOUND.x, MOUND.z, MOUND.r - 0.15, DIRT);
  if (img.dirt) { c.save(); c.beginPath(); c.arc(...P(0, 0.3), S(4), 0, Math.PI * 2); for (const b of BASES.slice(1)) { c.moveTo(...P(b.x + 2.9, b.z)); c.arc(...P(b.x, b.z), S(2.9), 0, Math.PI * 2); } c.moveTo(...P(MOUND.x + MOUND.r, MOUND.z)); c.arc(...P(MOUND.x, MOUND.z), S(MOUND.r), 0, Math.PI * 2); c.clip(); c.globalAlpha = 0.45; const pat = c.createPattern(img.dirt, 'repeat'); const m = new DOMMatrix(); m.scaleSelf(S(3) / img.dirt.width, S(3) / img.dirt.width); pat.setTransform(m); c.fillStyle = pat; c.fillRect(0, 0, W, H); c.restore(); c.globalAlpha = 1; }
  // chalk
  c.strokeStyle = CHALK; c.lineCap = 'butt';
  const line = (pts, w = 0.1) => { c.lineWidth = Math.max(1, S(w)); c.beginPath(); pts.forEach(([x, z], i) => (i ? c.lineTo(...P(x, z)) : c.moveTo(...P(x, z)))); c.stroke(); };
  const fd = fenceDist(Math.PI / 4);
  line([[0.3, 0.3], [Math.SQRT1_2 * fd, Math.SQRT1_2 * fd]]);
  line([[-0.3, 0.3], [-Math.SQRT1_2 * fd, Math.SQRT1_2 * fd]]);
  // batter's boxes (4 ft x 6 ft, 6 in from the plate), catcher's box
  for (const s of [1, -1]) { const x0b = s * (0.2159 + 0.15), x1b = x0b + s * 1.22; line([[x0b, -0.9], [x1b, -0.9], [x1b, 0.93 + 0.0], [x0b, 0.93], [x0b, -0.9]], 0.08); }
  line([[0.55, -0.9], [0.55, -3.3], [-0.55, -3.3], [-0.55, -0.9]], 0.08);
  // running lane: the last half of the way to first
  line([q(BASE / 2, -0.15), q(BASE, -0.15)], 0.07);
  line([q(BASE / 2, -1.0), q(BASE, -1.0)], 0.07);
  line([q(BASE / 2, -0.15), q(BASE / 2, -1.0)], 0.07);
  // coach's boxes and on-deck circles
  for (const s of [1, -1]) {
    const cx = s * (h + 6.5), cz = h - 4;
    c.lineWidth = Math.max(1, S(0.07)); c.strokeRect(X(cx) - S(1), Z(cz) - S(3), S(2), S(6));
    c.beginPath(); c.arc(...P(s * 11, -5), S(0.76), 0, Math.PI * 2); c.stroke();
  }
  return cv;
}

function canvasTex(cv, aniso) { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; }

function groundPlane(x0, x1, z0, z1, y, mat, segX = 1, segZ = 1) {
  const g = new THREE.BufferGeometry();
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= segZ; j++) for (let i = 0; i <= segX; i++) {
    const x = x0 + (x1 - x0) * i / segX, z = z0 + (z1 - z0) * j / segZ;
    pos.push(x, y, z); uv.push((x - x0) / (x1 - x0), (z - z0) / (z1 - z0));
  }
  for (let j = 0; j < segZ; j++) for (let i = 0; i < segX; i++) { const a = j * (segX + 1) + i, b = a + 1, c2 = a + segX + 1, d = c2 + 1; idx.push(a, c2, b, b, c2, d); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
}

function colorize(g, col) { const n = g.attributes.position.count, c = new THREE.Color(col), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }

// The seating front edge, from the left-field corner round behind the plate to the right-field corner.
function standsFront() {
  const pts = [];
  const u3 = [Math.SQRT1_2, Math.SQRT1_2], n3 = [Math.SQRT1_2, -Math.SQRT1_2];
  const fd = fenceDist(Math.PI / 4);
  for (let a = fd; a >= 6; a -= 4) { const perp = 17 - Math.max(0, Math.min(1, a / 95)) * 12 + 0.6; pts.push([u3[0] * a + n3[0] * perp, u3[1] * a + n3[1] * perp]); }
  for (let k = 0; k <= 12; k++) { const t = -Math.PI * 0.75 + (k / 12) * (Math.PI * 0.5); const r = 18.9; const ang = Math.PI * 0.25 + (k / 12) * Math.PI * 0.5; void t; pts.push([Math.cos(ang) * r * (k === 0 || k === 12 ? 1 : 1), -Math.sin(ang) * r]); }
  for (let a = 6; a <= fd; a += 4) { const perp = 17 - Math.max(0, Math.min(1, a / 95)) * 12 + 0.6; pts.push([-u3[0] * a - n3[0] * perp, u3[1] * a + n3[1] * perp]); }
  return pts;
}
function outfieldFront() { const pts = []; for (let a = 44; a >= -44; a -= 2) { const r = a * Math.PI / 180, d = fenceDist(r) + 1.2; pts.push([Math.sin(r) * d, Math.cos(r) * d]); } return pts; }

// Tiered seating along a polyline, offset outward (to the left of travel when ccw=false). Returns geometry + seat spots.
function tiers(front, rows, y0, rise, run, colors, outward, skip) {
  const geos = [], seats = [];
  const N = front.length;
  const nrm = front.map((p, i) => { const a = front[Math.max(0, i - 1)], b = front[Math.min(N - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; return outward(p, [dz, -dx]); });
  // front wall
  for (let i = 0; i < N - 1; i++) {
    if (skip && skip(front[i])) continue;
    const a = front[i], b = front[i + 1];
    const quad = (pa, pb, ya, yb, depth, col) => {
      const g = new THREE.BufferGeometry();
      const v = [pa[0], ya, pa[1], pb[0], ya, pb[1], pb[0], yb, pb[1], pa[0], yb, pa[1]];
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
      geos.push(colorize(g, col)); void depth;
    };
    quad(a, b, 0, y0, 0, '#2c3440');
    for (let r = 0; r < rows; r++) {
      const o0 = r * run, o1 = (r + 1) * run, yA = y0 + r * rise, yB = yA + rise;
      const pa0 = [a[0] + nrm[i][0] * o0, a[1] + nrm[i][1] * o0], pb0 = [b[0] + nrm[i + 1][0] * o0, b[1] + nrm[i + 1][1] * o0];
      const pa1 = [a[0] + nrm[i][0] * o1, a[1] + nrm[i][1] * o1], pb1 = [b[0] + nrm[i + 1][0] * o1, b[1] + nrm[i + 1][1] * o1];
      // tread
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([pa0[0], yA, pa0[1], pb0[0], yA, pb0[1], pb1[0], yA, pb1[1], pa1[0], yA, pa1[1]], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.computeVertexNormals();
      geos.push(colorize(g, colors(r, i)));
      // riser
      const g2 = new THREE.BufferGeometry();
      g2.setAttribute('position', new THREE.Float32BufferAttribute([pa1[0], yA, pa1[1], pb1[0], yA, pb1[1], pb1[0], yB, pb1[1], pa1[0], yB, pa1[1]], 3)); g2.setIndex([0, 1, 2, 0, 2, 3]); g2.computeVertexNormals();
      geos.push(colorize(g2, '#5d6570'));
      // seats along the tread
      const len = Math.hypot(pb0[0] - pa0[0], pb0[1] - pa0[1]), n = Math.floor(len / 0.62);
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; seats.push([pa0[0] + (pb0[0] - pa0[0]) * t + nrm[i][0] * run * 0.55, yA, pa0[1] + (pb0[1] - pa0[1]) * t + nrm[i][1] * run * 0.55, Math.atan2(-nrm[i][0], -nrm[i][1])]); }
    }
  }
  return { geo: mergeGeometries(geos, false), seats };
}

function textPanel(lines, w, h, bg, fg, font) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((l, i) => { c.font = l.font || font; c.fillText(l.t, w / 2, h * (i + 0.5) / lines.length); });
  return cv;
}

export async function buildStadium(scene, Q) {
  const aniso = Q.aniso;
  const img = { grass: await loadImg(asset('assets/tex/grass.jpg')), dirt: await loadImg(asset('assets/tex/dirt.jpg')) };
  const group = new THREE.Group(); scene.add(group);
  // ---- the ground: whole field and the sharp infield
  const F = { x0: -112, x1: 112, z0: -32, z1: 140 };
  const fieldCv = paintField(Q.fieldTex, Math.round(Q.fieldTex * (F.z1 - F.z0) / (F.x1 - F.x0)), F.x0, F.x1, F.z0, F.z1, img);
  const fieldMat = new THREE.MeshLambertMaterial({ map: canvasTex(fieldCv, aniso) });
  group.add(groundPlane(F.x0, F.x1, F.z0, F.z1, 0, fieldMat));
  const I = { x0: -34, x1: 34, z0: -14, z1: 54 };
  const infCv = paintField(Q.infTex, Q.infTex, I.x0, I.x1, I.z0, I.z1, img);
  const infMat = new THREE.MeshLambertMaterial({ map: canvasTex(infCv, aniso), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  group.add(groundPlane(I.x0, I.x1, I.z0, I.z1, 0.004, infMat));
  // the far ground beyond the field (under the stands)
  const far = new THREE.Mesh(new THREE.CircleGeometry(420, 48), new THREE.MeshLambertMaterial({ color: '#4d6b42' })); far.rotation.x = -Math.PI / 2; far.position.y = -0.05; group.add(far);

  const solid = []; // vertex-coloured static geometry, merged into one mesh
  // ---- mound, plate, rubber, bases
  const moundProf = []; for (let i = 0; i <= 12; i++) { const r = MOUND.r * i / 12; moundProf.push(new THREE.Vector2(r, MOUND.h * (1 - Math.pow(i / 12, 2.2)))); }
  moundProf.reverse(); moundProf.unshift(new THREE.Vector2(0, MOUND.h));
  const mound = new THREE.LatheGeometry(moundProf.map((v) => new THREE.Vector2(v.x, v.y)).reverse(), 32);
  const moundMesh = new THREE.Mesh(mound, new THREE.MeshLambertMaterial({ color: '#b98258', side: THREE.DoubleSide })); moundMesh.position.set(MOUND.x, 0, MOUND.z); moundMesh.receiveShadow = true; group.add(moundMesh);
  solid.push(colorize(new THREE.BoxGeometry(0.61, 0.05, 0.15).translate(0, MOUND.h + 0.01, MOUND.z), '#f6f6f2'));
  const plate = new THREE.Shape(); plate.moveTo(0, 0); plate.lineTo(0.2159, 0.2159); plate.lineTo(0.2159, 0.432); plate.lineTo(-0.2159, 0.432); plate.lineTo(-0.2159, 0.2159); plate.lineTo(0, 0);
  const pg = new THREE.ExtrudeGeometry(plate, { depth: 0.02, bevelEnabled: false }); pg.rotateX(Math.PI / 2); pg.translate(0, 0.022, 0);
  solid.push(colorize(pg, '#fbfbf7'));
  for (const b of BASES.slice(1)) solid.push(colorize(new THREE.BoxGeometry(0.38, 0.08, 0.38).rotateY(Math.PI / 4).translate(b.x, 0.04, b.z), '#fbfbf7'));
  // ---- the outfield wall, batter's eye, foul poles
  const wallPad = [], wallTop = [];
  for (let a = -45; a < 45; a += 1) {
    const r0 = a * Math.PI / 180, r1 = (a + 1) * Math.PI / 180, d0 = fenceDist(r0), d1 = fenceDist(r1), h0 = wallHeight(r0), h1 = wallHeight(r1);
    const p0 = [Math.sin(r0) * d0, Math.cos(r0) * d0], p1 = [Math.sin(r1) * d1, Math.cos(r1) * d1];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], 0, p0[1], p1[0], 0, p1[1], p1[0], h1, p1[1], p0[0], h0, p0[1]], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.computeVertexNormals();
    wallPad.push(colorize(g, Math.abs(a) < 12 ? '#1b3b2c' : '#21503a'));
    const t = new THREE.BufferGeometry(), e = 0.22;
    t.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], h0 - e, p0[1], p1[0], h1 - e, p1[1], p1[0], h1, p1[1], p0[0], h0, p0[1]], 3)); t.setIndex([0, 2, 1, 0, 3, 2]); t.computeVertexNormals();
    wallTop.push(colorize(t, '#f2c230'));
    // the wall's thickness and back
    const k = 0.5; const q0 = [p0[0] * (1 + k / d0), p0[1] * (1 + k / d0)], q1 = [p1[0] * (1 + k / d1), p1[1] * (1 + k / d1)];
    const tp = new THREE.BufferGeometry(); tp.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], h0, p0[1], p1[0], h1, p1[1], q1[0], h1, q1[1], q0[0], h0, q0[1]], 3)); tp.setIndex([0, 2, 1, 0, 3, 2]); tp.computeVertexNormals();
    wallPad.push(colorize(tp, '#173326'));
  }
  solid.push(...wallPad, ...wallTop);
  // batter's eye: a dark screen behind the centre-field wall
  const be = []; for (let a = -9; a < 9; a += 1) { const r0 = a * Math.PI / 180, r1 = (a + 1) * Math.PI / 180, d0 = fenceDist(r0) + 3, d1 = fenceDist(r1) + 3; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([Math.sin(r0) * d0, 0, Math.cos(r0) * d0, Math.sin(r1) * d1, 0, Math.cos(r1) * d1, Math.sin(r1) * d1, 11, Math.cos(r1) * d1, Math.sin(r0) * d0, 11, Math.cos(r0) * d0], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.computeVertexNormals(); be.push(colorize(g, '#16281f')); }
  solid.push(...be);
  for (const s of [1, -1]) {
    const r = s * Math.PI / 4, d = fenceDist(r) + 0.2;
    solid.push(colorize(new THREE.CylinderGeometry(0.16, 0.2, POLE_H, 8).translate(Math.sin(r) * d, POLE_H / 2, Math.cos(r) * d), '#f4c81c'));
    const fin = new THREE.BoxGeometry(0.04, POLE_H - 4, 0.9); fin.translate(0, (POLE_H - 4) / 2 + 3, -0.5); fin.rotateY(r + Math.PI / 2 * s * 0); fin.translate(Math.sin(r) * d, 0, Math.cos(r) * d);
    solid.push(colorize(fin, '#f4c81c'));
  }
  // ---- distance markers on the wall
  const markMat = [];
  for (const [deg, ft] of [[0, 400], [22.5, 380], [-22.5, 380], [40.5, 330], [-40.5, 330]]) {
    const r = deg * Math.PI / 180, d = fenceDist(r) - 0.06;
    const cv = textPanel([{ t: String(ft), font: 'bold 86px Arial' }, { t: Math.round(ft * FT) + ' m', font: 'bold 40px Arial' }], 256, 192, 'rgba(0,0,0,0)', '#f6f2e4', 'bold 60px Arial');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.8), new THREE.MeshBasicMaterial({ map: canvasTex(cv, aniso), transparent: true, depthWrite: false }));
    m.position.set(Math.sin(r) * d, wallHeight(r) * 0.52, Math.cos(r) * d); m.rotation.y = r + Math.PI; group.add(m); markMat.push(m);
  }
  // ---- the seating bowl and the bleachers
  const seatsCol = (r, i) => (r % 9 === 8 ? '#3b4250' : (Math.floor(i / 5) % 2 ? '#1f5c9e' : '#21539a'));
  const bowl = tiers(standsFront(), Q.rows, 1.3, 0.44, 0.86, seatsCol, (p, n) => [-n[0], -n[1]], null);
  const bleach = tiers(outfieldFront(), Math.round(Q.rows * 0.6), 3.4, 0.46, 0.86, (r) => (r % 7 === 6 ? '#3b4250' : '#2c7a56'), (p, n) => n, (p) => Math.abs(Math.atan2(p[0], p[1])) < 10 * Math.PI / 180);
  solid.push(bowl.geo, bleach.geo);
  // dugouts: recessed boxes at the front of the stands, both sides
  for (const s of [1, -1]) {
    const along = 24, perp = 17 - (along / 95) * 12 + 0.6;
    const cx = s * (along * Math.SQRT1_2 + perp * Math.SQRT1_2), cz = along * Math.SQRT1_2 - perp * Math.SQRT1_2;
    const back = new THREE.BoxGeometry(14, 2.3, 2.8); back.rotateY(-s * Math.PI / 4); back.translate(cx + s * 1.2, 0.2, cz - 1.2);
    solid.push(colorize(back, '#1c2027'));
    const roof = new THREE.BoxGeometry(14.4, 0.3, 3.2); roof.rotateY(-s * Math.PI / 4); roof.translate(cx + s * 0.6, 1.45, cz - 0.6);
    solid.push(colorize(roof, '#2a3240'));
    const rail = new THREE.BoxGeometry(14.4, 0.12, 0.12); rail.rotateY(-s * Math.PI / 4); rail.translate(cx - s * 0.4, 1.0, cz + 0.4);
    solid.push(colorize(rail, '#b9c0c8'));
  }
  // ---- light towers
  const lights = [];
  for (const [deg, d] of [[-62, 112], [62, 112], [-28, 152], [28, 152], [-110, 70], [110, 70]]) {
    const r = deg * Math.PI / 180, x = Math.sin(r) * d, z = Math.cos(r) * d;
    solid.push(colorize(new THREE.CylinderGeometry(0.5, 0.8, 46, 6).translate(x, 23, z), '#8c939c'));
    const bank = new THREE.BoxGeometry(9, 4.5, 0.6); bank.rotateY(Math.atan2(-x, -z + 40)); bank.translate(x, 47, z);
    solid.push(colorize(bank, '#4a5058'));
    lights.push([x, 47, z, Math.atan2(-x, -z + 40)]);
  }
  const lampGeo = []; for (const [x, y, z, yaw] of lights) for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const g = new THREE.PlaneGeometry(1.7, 1.6); g.translate(-3.3 + i * 2.2, -1 + j * 2, 0.32); g.rotateY(yaw); g.translate(x, y, z); lampGeo.push(g); }
  const lampMesh = new THREE.Mesh(mergeGeometries(lampGeo), new THREE.MeshBasicMaterial({ color: '#fff6dc' })); group.add(lampMesh);
  // ---- the scoreboard (texture redrawn by updateBoard)
  const boardCv = document.createElement('canvas'); boardCv.width = 1024; boardCv.height = 420;
  const boardTex = canvasTex(boardCv, aniso);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(30, 12.3), new THREE.MeshBasicMaterial({ map: boardTex }));
  const bz = 152, by = 17;
  board.position.set(-30, by, bz - 6); board.rotation.y = Math.PI + 0.3; group.add(board);
  solid.push(colorize(new THREE.BoxGeometry(32, 14.5, 1.2).rotateY(0.3).translate(-30 - Math.sin(0.3) * 0.7, by, bz - 6 + 0.7), '#20252d'));
  solid.push(colorize(new THREE.BoxGeometry(1.2, by - 6, 1.2).translate(-36, (by - 6) / 2, bz - 4), '#4d545e'));
  solid.push(colorize(new THREE.BoxGeometry(1.2, by - 6, 1.2).translate(-24, (by - 6) / 2, bz - 7), '#4d545e'));
  // a second board on the right with the "now batting" line
  const vidCv = document.createElement('canvas'); vidCv.width = 768; vidCv.height = 384;
  const vidTex = canvasTex(vidCv, aniso);
  const vid = new THREE.Mesh(new THREE.PlaneGeometry(22, 11), new THREE.MeshBasicMaterial({ map: vidTex }));
  vid.position.set(32, 17, 146); vid.rotation.y = Math.PI - 0.3; group.add(vid);
  solid.push(colorize(new THREE.BoxGeometry(24, 13, 1.2).rotateY(-0.3).translate(32 + Math.sin(0.3) * 0.7, 17, 146 + 0.7), '#20252d'));
  solid.push(colorize(new THREE.BoxGeometry(1.2, 11, 1.2).translate(28, 5.5, 147), '#4d545e'));
  solid.push(colorize(new THREE.BoxGeometry(1.2, 11, 1.2).translate(36, 5.5, 144), '#4d545e'));

  const solidMesh = new THREE.Mesh(mergeGeometries(solid.map((g) => (g.index ? g.toNonIndexed() : g)), false), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  solidMesh.receiveShadow = true; solidMesh.castShadow = Q.shadows; group.add(solidMesh);
  // ---- backstop net
  const netCv = document.createElement('canvas'); netCv.width = 64; netCv.height = 64; const nc = netCv.getContext('2d'); nc.strokeStyle = 'rgba(30,30,30,0.55)'; nc.lineWidth = 2; nc.strokeRect(0, 0, 64, 64);
  const netTex = new THREE.CanvasTexture(netCv); netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.repeat.set(160, 40);
  const netG = new THREE.CylinderGeometry(19.2, 19.2, 10, 24, 1, true, Math.PI * 0.72, Math.PI * 0.56); netG.translate(0, 6.3, 0);
  const net = new THREE.Mesh(netG, new THREE.MeshBasicMaterial({ map: netTex, transparent: true, depthWrite: false, side: THREE.DoubleSide })); group.add(net);
  // ---- crowd
  const seats = [...bowl.seats, ...bleach.seats];
  const crowd = buildCrowd(seats, Q);
  group.add(crowd.mesh);
  // ---- mountains and sky
  group.add(buildBackdrop());
  return {
    group, crowd,
    updateBoard(info) { drawBoard(boardCv, info); boardTex.needsUpdate = true; drawVid(vidCv, info); vidTex.needsUpdate = true; },
  };
}

function buildCrowd(seats, Q) {
  // a seated fan: body, shoulders and head in one small geometry
  const body = new THREE.BoxGeometry(0.44, 0.55, 0.3); body.translate(0, 0.62, 0);
  const head = Q.crowdDetail ? new THREE.SphereGeometry(0.12, 6, 5) : new THREE.BoxGeometry(0.2, 0.22, 0.2); head.translate(0, 1.04, 0.02);
  const legs = new THREE.BoxGeometry(0.4, 0.18, 0.4); legs.translate(0, 0.35, 0.16);
  const strip = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); return g; };
  const hcol = (g, v) => { const n = g.attributes.position.count, a = new Float32Array(n); a.fill(v); g.setAttribute('aHead', new THREE.BufferAttribute(a, 1)); return g; };
  const geo = mergeGeometries([hcol(strip(body), 0), hcol(strip(head), 1), hcol(strip(legs), 0.5)]);
  const pick = [];
  const rnd = mulberry(4242);
  for (const s of seats) if (rnd() < Q.crowdFill) pick.push(s);
  const n = pick.length;
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uExcite = uniforms.uExcite;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPhase;\nattribute float aHead;\nattribute vec3 aSkin;\nvarying vec3 vSkinMix;\nvarying float vHead;\nuniform float uTime;\nuniform float uExcite;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat jump = max(0.0, sin(uTime * (7.0 + aPhase * 3.0) + aPhase * 40.0)) * 0.32 * uExcite * step(0.3, fract(aPhase * 7.3));\ntransformed.y += jump + sin(uTime * 1.1 + aPhase * 30.0) * 0.012;\nvHead = aHead; vSkinMix = aSkin;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkinMix;\nvarying float vHead;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity );\n');
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (vHead > 0.75) diffuseColor.rgb = vSkinMix; else if (vHead > 0.25) diffuseColor.rgb *= 0.45;');
  };
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const phase = new Float32Array(n), skin = new Float32Array(n * 3);
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  const shirts = ['#1b4f8f', '#c4381f', '#f2f2f2', '#2a6fd6', '#e8e04a', '#1f7a4a', '#5b2d8e', '#e04848', '#202020', '#f2c14e', '#3a8c9e', '#ff8fb0'];
  const tones = ['#f1c9a5', '#e0ac85', '#c98e64', '#a86d45', '#7a4b2c'];
  for (let i = 0; i < n; i++) {
    const [x, y, z, yaw] = pick[i];
    m4.makeRotationY(yaw); m4.setPosition(x, y, z); mesh.setMatrixAt(i, m4);
    c.set(shirts[Math.floor(rnd() * shirts.length)]); { const hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h, hsl.s * 0.62, hsl.l * (0.75 + rnd() * 0.3)); } mesh.setColorAt(i, c);
    phase[i] = rnd();
    const t = new THREE.Color(tones[Math.floor(rnd() * tones.length)]).convertSRGBToLinear(); skin[i * 3] = t.r; skin[i * 3 + 1] = t.g; skin[i * 3 + 2] = t.b;
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
  mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false;
  return { mesh, uniforms, count: n };
}

function buildBackdrop() {
  const g = new THREE.Group();
  // sky dome with a vertical gradient
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color('#3d7fd0') }, mid: { value: new THREE.Color('#9cc6ec') }, bot: { value: new THREE.Color('#e9e2cf') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.7, h)) : mix(bot, mid, smoothstep(-0.05, 0.12, h)); gl_FragColor = vec4(c, 1.0); }',
  }));
  g.add(sky);
  // green mountain ridges on the horizon, two layers
  for (const [r, hgt, col, seed] of [[620, 90, '#6f8f9c', 7], [520, 60, '#4f7357', 3]]) {
    const pts = [], idx = []; const N = 140; const rnd = mulberry(seed);
    let hh = 0.5; const hs = [];
    for (let i = 0; i <= N; i++) { hh += (rnd() - 0.5) * 0.35; hh = Math.max(0.15, Math.min(1, hh)); hs.push(hh); }
    for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, h = hs[i] * hgt * (0.6 + 0.4 * Math.sin(i * 0.21 + seed)); pts.push(Math.sin(a) * r, -5, Math.cos(a) * r, Math.sin(a) * r, h, Math.cos(a) * r); }
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, fog: false })));
  }
  return g;
}

function drawBoard(cv, info) {
  const c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.fillStyle = '#0d1116'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#f2c230'; c.font = 'bold 40px Arial'; c.textAlign = 'left'; c.textBaseline = 'middle';
  c.fillText(info.title || 'DIAMOND DUEL', 24, 38);
  const cols = Math.max(9, info.innings || 9), x0 = 250, cw = (W - x0 - 190) / cols;
  c.font = 'bold 30px Arial'; c.fillStyle = '#9fb0c4'; c.textAlign = 'center';
  for (let i = 0; i < cols; i++) c.fillText(String(i + 1), x0 + cw * (i + 0.5), 100);
  ['R', 'H', 'E'].forEach((t, k) => c.fillText(t, W - 160 + k * 60, 100));
  (info.teams || []).forEach((t, r) => {
    const y = 170 + r * 80;
    c.fillStyle = t.color || '#fff'; c.fillRect(24, y - 30, 12, 60);
    c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.font = 'bold 42px Arial'; c.fillText(t.short, 50, y);
    c.textAlign = 'center'; c.font = 'bold 40px Arial'; c.fillStyle = '#ffe9a8';
    for (let i = 0; i < cols; i++) { const v = t.line[i]; if (v != null) c.fillText(String(v), x0 + cw * (i + 0.5), y); }
    c.fillStyle = '#ffffff'; [t.R, t.H, t.E].forEach((v, k) => c.fillText(String(v), W - 160 + k * 60, y));
  });
  c.fillStyle = '#9fb0c4'; c.font = 'bold 30px Arial'; c.textAlign = 'left';
  if (info.count) c.fillText(info.count, 24, H - 40);
}
function drawVid(cv, info) {
  const c = cv.getContext('2d'), W = cv.width, H = cv.height;
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#162236'); g.addColorStop(1, '#0b1018'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (info.big) { c.fillStyle = info.bigColor || '#ffd34d'; c.font = 'bold 120px Arial'; c.fillText(info.big, W / 2, H / 2); return; }
  c.fillStyle = '#7f93ad'; c.font = 'bold 30px Arial'; c.fillText(info.vidTop || 'NOW BATTING', W / 2, 50);
  c.fillStyle = '#ffffff'; c.font = 'bold 60px Arial'; c.fillText(info.batter || '', W / 2, 150);
  c.fillStyle = '#ffd34d'; c.font = 'bold 44px Arial'; c.fillText(info.batLine || '', W / 2, 240);
  c.fillStyle = '#9fb0c4'; c.font = 'bold 32px Arial'; c.fillText(info.pitchLine || '', W / 2, 320);
}

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export { mulberry };
