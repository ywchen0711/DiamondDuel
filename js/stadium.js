// The ballpark, built in code: the playing surface painted into two canvas textures (the whole field, and a sharper one of
// the infield), with mow stripes, the dirt, chalk lines and boxes; the mound, plate, bases and rubber; the outfield wall
// with distance markers, the batter's eye, foul poles; a seating bowl and outfield bleachers with an instanced crowd that
// can cheer; dugouts, backstop net, light towers, a scoreboard, the concourse and roof, a city, hills and a photographed
// sky (a Poly Haven panorama) that also lights the scene. Static meshes are merged per material.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/BufferGeometryUtils.js';
import { BASES, BASE, MOUND, fenceDist, wallHeight, INFIELD_DIRT_R, TRACK_W, POLE_H, BACKSTOP_Z, FT } from './field.js';
import { asset } from './assets.js';

// The sun of the sky panorama: behind the plate on the third-base side, ~48 degrees up, so the batter's view is
// front-lit and shadows fall out toward right field. The sky dome is turned so the photo's sun sits in this direction.
export const SUN_DIR = new THREE.Vector3(0.52, 0.74, -0.42).normalize();
const SKY_SUN_U = 0.5951; // where the sun is across assets/tex/sky.jpg (measured from the HDR)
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
  if (img.dirt) { c.save(); pathPoly(trk); c.clip(); c.globalAlpha = 0.5; const pat = c.createPattern(img.dirt, 'repeat'); const m = new DOMMatrix(); m.scaleSelf(S(2.2) / img.dirt.width, S(2.2) / img.dirt.width); pat.setTransform(m); c.fillStyle = pat; c.fillRect(0, 0, W, H); c.restore(); c.globalAlpha = 1; }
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
  const [grass, dirt, skyImg] = await Promise.all([loadImg(asset('assets/tex/grass.jpg')), loadImg(asset('assets/tex/dirt.jpg')), loadImg(asset('assets/tex/sky.jpg'))]);
  const img = { grass, dirt };
  const tl = new THREE.TextureLoader();
  const nrm = (f, rep) => { if (!Q.normals) return null; const t = tl.load(asset(f)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); t.anisotropy = aniso; return t; };
  const group = new THREE.Group(); scene.add(group);
  // ---- the ground: whole field and the sharp infield
  const F = { x0: -112, x1: 112, z0: -32, z1: 140 };
  const fieldCv = paintField(Q.fieldTex, Math.round(Q.fieldTex * (F.z1 - F.z0) / (F.x1 - F.x0)), F.x0, F.x1, F.z0, F.z1, img);
  const fieldMat = new THREE.MeshStandardMaterial({ map: canvasTex(fieldCv, aniso), normalMap: nrm('assets/tex/grass_n.jpg', [(F.x1 - F.x0) / 1.6, (F.z1 - F.z0) / 1.6]), normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.96, metalness: 0, envMapIntensity: 0.7 });
  group.add(groundPlane(F.x0, F.x1, F.z0, F.z1, 0, fieldMat));
  const I = { x0: -34, x1: 34, z0: -14, z1: 54 };
  const infCv = paintField(Q.infTex, Q.infTex, I.x0, I.x1, I.z0, I.z1, img);
  const infMat = new THREE.MeshStandardMaterial({ map: canvasTex(infCv, aniso), normalMap: nrm('assets/tex/dirt_n.jpg', [(I.x1 - I.x0) / 1.8, (I.z1 - I.z0) / 1.8]), normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95, metalness: 0, envMapIntensity: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  group.add(groundPlane(I.x0, I.x1, I.z0, I.z1, 0.004, infMat));
  // the far ground beyond the field (under the stands)
  group.add(buildGrounds(Q));
  // crisp chalk foul lines all the way out (the whole-field texture is too coarse for them in the outfield)
  { const fd = fenceDist(Math.PI / 4), g = [];
    for (const sg of [1, -1]) { const L = new THREE.PlaneGeometry(0.1, fd - 0.4).rotateX(-Math.PI / 2); L.translate(0, 0, (fd - 0.4) / 2 + 0.4); L.rotateY(sg * Math.PI / 4); g.push(L); }
    const lines = new THREE.Mesh(mergeGeometries(g), new THREE.MeshStandardMaterial({ color: '#f4f2ea', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    lines.position.y = 0.006; lines.receiveShadow = true; group.add(lines); }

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
  { const pe = new THREE.ExtrudeGeometry(plate, { depth: 0.012, bevelEnabled: false }); pe.scale(1.08, 1.08, 1); pe.rotateX(Math.PI / 2); pe.translate(0, 0.011, -0.016); solid.push(colorize(pe, '#1c1c1c')); }
  { const sq = new THREE.Shape(); const h = 0.17; sq.moveTo(-h, -h); sq.lineTo(h, -h); sq.lineTo(h, h); sq.lineTo(-h, h); sq.lineTo(-h, -h);
    for (const b of BASES.slice(1)) {
      const g = new THREE.ExtrudeGeometry(sq, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.02, bevelSegments: 2 });
      g.rotateX(-Math.PI / 2); g.rotateY(Math.PI / 4); g.translate(b.x, 0.018, b.z); solid.push(colorize(g, '#fbfbf7'));
      solid.push(colorize(new THREE.BoxGeometry(0.44, 0.02, 0.44).rotateY(Math.PI / 4).translate(b.x, 0.01, b.z), '#d9d6cc'));
    } }
  // ---- the outfield wall, batter's eye, foul poles
  const wallPad = [], wallTop = [], padGeo = [];
  for (let a = -45; a < 45; a += 1) {
    const r0 = a * Math.PI / 180, r1 = (a + 1) * Math.PI / 180, d0 = fenceDist(r0), d1 = fenceDist(r1), h0 = wallHeight(r0), h1 = wallHeight(r1);
    const p0 = [Math.sin(r0) * d0, Math.cos(r0) * d0], p1 = [Math.sin(r1) * d1, Math.cos(r1) * d1];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], 0, p0[1], p1[0], 0, p1[1], p1[0], h1, p1[1], p0[0], h0, p0[1]], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.computeVertexNormals();
    { const arc0 = (a + 45) * Math.PI / 180 * 110 / 2.2, arc1 = arc0 + Math.PI / 180 * 110 / 2.2; g.setAttribute('uv', new THREE.Float32BufferAttribute([arc0, 0, arc1, 0, arc1, 1, arc0, 1], 2)); padGeo.push(g); }
    const t = new THREE.BufferGeometry(), e = 0.22;
    t.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], h0 - e, p0[1], p1[0], h1 - e, p1[1], p1[0], h1, p1[1], p0[0], h0, p0[1]], 3)); t.setIndex([0, 2, 1, 0, 3, 2]); t.computeVertexNormals();
    wallTop.push(colorize(t, '#f2c230'));
    // the wall's thickness and back
    const k = 0.5; const q0 = [p0[0] * (1 + k / d0), p0[1] * (1 + k / d0)], q1 = [p1[0] * (1 + k / d1), p1[1] * (1 + k / d1)];
    const tp = new THREE.BufferGeometry(); tp.setAttribute('position', new THREE.Float32BufferAttribute([p0[0], h0, p0[1], p1[0], h1, p1[1], q1[0], h1, q1[1], q0[0], h0, q0[1]], 3)); tp.setIndex([0, 2, 1, 0, 3, 2]); tp.computeVertexNormals();
    wallPad.push(colorize(tp, '#173326'));
  }
  solid.push(...wallPad, ...wallTop);
  { const pm = new THREE.Mesh(mergeGeometries(padGeo), new THREE.MeshStandardMaterial({ map: padTexture(aniso), roughness: 0.85, metalness: 0, envMapIntensity: 0.6 })); pm.receiveShadow = true; group.add(pm); }
  // advertising panels on the outfield wall (invented brands), between the distance markers and clear of the batter's eye
  { const ads = adAtlas(); const g = []; let k = 0;
    for (const [c0, c1] of [[13, 20], [25, 33], [-20, -13], [-33, -25], [35.5, 39.2], [-39.2, -35.5]]) {
      for (let a = c0; a < c1 - 1e-6; a += 0.5) {
        const a1 = Math.min(c1, a + 0.5), r0 = a * Math.PI / 180, r1 = a1 * Math.PI / 180, d0 = fenceDist(r0) - 0.04, d1 = fenceDist(r1) - 0.04, h = wallHeight(r0);
        const q = new THREE.BufferGeometry(), y0 = 0.35, y1 = h - 0.45;
        q.setAttribute('position', new THREE.Float32BufferAttribute([Math.sin(r0) * d0, y0, Math.cos(r0) * d0, Math.sin(r1) * d1, y0, Math.cos(r1) * d1, Math.sin(r1) * d1, y1, Math.cos(r1) * d1, Math.sin(r0) * d0, y1, Math.cos(r0) * d0], 3));
        // the panel reads left-to-right from home: u runs from the larger angle (left field, +x) to the smaller
        const u0 = (k % 8 + (c1 - a) / (c1 - c0)) / 8, u1 = (k % 8 + (c1 - a1) / (c1 - c0)) / 8;
        q.setAttribute('uv', new THREE.Float32BufferAttribute([u0, 0, u1, 0, u1, 1, u0, 1], 2)); q.setIndex([0, 2, 1, 0, 3, 2]); q.computeVertexNormals(); g.push(q);
      }
      k += 1;
    }
    const m = new THREE.Mesh(mergeGeometries(g), new THREE.MeshStandardMaterial({ map: ads, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.6 })); m.receiveShadow = true; group.add(m);
    // and a ribbon board along the front of the stands, down both lines
    group.add(ribbonBoards(ads)); }
  // batter's eye: a dark screen behind the centre-field wall
  const be = []; for (let a = -9; a < 9; a += 1) { const r0 = a * Math.PI / 180, r1 = (a + 1) * Math.PI / 180, d0 = fenceDist(r0) + 3, d1 = fenceDist(r1) + 3; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([Math.sin(r0) * d0, 0, Math.cos(r0) * d0, Math.sin(r1) * d1, 0, Math.cos(r1) * d1, Math.sin(r1) * d1, 11, Math.cos(r1) * d1, Math.sin(r0) * d0, 11, Math.cos(r0) * d0], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); g.computeVertexNormals(); be.push(colorize(g, '#16281f')); }
  solid.push(...be);
  const poleNets = [];
  for (const s of [1, -1]) {
    const r = s * Math.PI / 4, d = fenceDist(r) + 0.2;
    solid.push(colorize(new THREE.CylinderGeometry(0.16, 0.2, POLE_H, 8).translate(Math.sin(r) * d, POLE_H / 2, Math.cos(r) * d), '#f4c81c'));
    const fin = new THREE.PlaneGeometry(1.1, POLE_H - 4); fin.translate(-0.6 * s, (POLE_H - 4) / 2 + 3.5, 0); fin.rotateY(r + Math.PI / 2); fin.translate(Math.sin(r) * d, 0, Math.cos(r) * d);
    poleNets.push(fin);
    solid.push(colorize(new THREE.CylinderGeometry(0.035, 0.035, POLE_H - 4, 4).translate(-1.15 * s, (POLE_H - 4) / 2 + 3.5, 0).rotateY(r + Math.PI / 2).translate(Math.sin(r) * d, 0, Math.cos(r) * d), '#f4c81c'));
  }
  { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); c.strokeStyle = '#f4c81c'; c.lineWidth = 5; c.strokeRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.1 / 0.12, (POLE_H - 4) / 0.12);
    group.add(new THREE.Mesh(mergeGeometries(poleNets), new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }))); }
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
  solid.push(...structure(standsFront(), Q.rows, 1.3, 0.44, 0.86, (p, n) => [-n[0], -n[1]], true));
  solid.push(...structure(outfieldFront(), Math.round(Q.rows * 0.6), 3.4, 0.46, 0.86, (p, n) => n, false));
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
    // roof fascia, the bench and the steps down, posts along the rail
    const fas = new THREE.BoxGeometry(14.4, 0.32, 0.08); fas.rotateY(-s * Math.PI / 4); fas.translate(cx - s * 1.0, 1.45, cz + 1.0); solid.push(colorize(fas, '#1b4f8f'));
    const bench = new THREE.BoxGeometry(12, 0.45, 0.5); bench.rotateY(-s * Math.PI / 4); bench.translate(cx + s * 1.9, -0.3, cz - 1.9); solid.push(colorize(bench, '#6b5844'));
    const floor = new THREE.BoxGeometry(14, 0.05, 3.0); floor.rotateY(-s * Math.PI / 4); floor.translate(cx + s * 0.4, -0.55, cz - 0.4); solid.push(colorize(floor, '#3a3f46'));
    for (let k = -3; k <= 3; k++) { const p = new THREE.BoxGeometry(0.07, 1.0, 0.07); p.translate(k * 2.3, 0.5, 0); p.rotateY(-s * Math.PI / 4); p.translate(cx - s * 0.4, 0, cz + 0.4); solid.push(colorize(p, '#b9c0c8')); }
  }
  // ---- light towers
  const lights = [];
  for (const [deg, d] of [[-62, 112], [62, 112], [-28, 152], [28, 152], [-110, 70], [110, 70]]) {
    const r = deg * Math.PI / 180, x = Math.sin(r) * d, z = Math.cos(r) * d;
    solid.push(...latticeTower(x, z, 46, Math.atan2(-x, -z + 40)));
    const bank = new THREE.BoxGeometry(9.6, 5.0, 0.5); bank.translate(0, 0, -0.1); bank.rotateY(Math.atan2(-x, -z + 40)); bank.translate(x, 47, z);
    solid.push(colorize(bank, '#3b4048'));
    lights.push([x, 47, z, Math.atan2(-x, -z + 40)]);
  }
  const lampGeo = []; for (const [x, y, z, yaw] of lights) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { const g = new THREE.CircleGeometry(0.62, 10); g.translate(-3.9 + i * 1.56, -1.5 + j * 1.5, 0.2); g.rotateY(yaw); g.translate(x, y, z); lampGeo.push(g); }
  const lampMesh = new THREE.Mesh(mergeGeometries(lampGeo), new THREE.MeshBasicMaterial({ color: '#fffaf0', fog: false })); group.add(lampMesh);
  // ---- the scoreboard (texture redrawn by updateBoard)
  const boardCv = document.createElement('canvas'); boardCv.width = 1024; boardCv.height = 420;
  const boardTex = canvasTex(boardCv, aniso);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(30, 12.3), new THREE.MeshBasicMaterial({ map: boardTex }));
  const bz = 152, by = 17;
  board.position.set(-30, by, bz - 6); board.rotation.y = Math.PI + 0.3; group.add(board);
  solid.push(colorize(new THREE.BoxGeometry(32, 14.5, 1.2).rotateY(0.3).translate(-30 - Math.sin(0.3) * 0.7, by, bz - 6 + 0.7), '#20252d'));
  solid.push(...boardTower(-30, bz - 6 + 2.2, 0.3, 28, by - 7.2));
  // a second board on the right with the "now batting" line
  const vidCv = document.createElement('canvas'); vidCv.width = 768; vidCv.height = 384;
  const vidTex = canvasTex(vidCv, aniso);
  const vid = new THREE.Mesh(new THREE.PlaneGeometry(22, 11), new THREE.MeshBasicMaterial({ map: vidTex }));
  vid.position.set(32, 17, 146); vid.rotation.y = Math.PI - 0.3; group.add(vid);
  solid.push(colorize(new THREE.BoxGeometry(24, 13, 1.2).rotateY(-0.3).translate(32 + Math.sin(0.3) * 0.7, 17, 146 + 0.7), '#20252d'));
  solid.push(...boardTower(32, 146 + 2.2, -0.3, 20, 17 - 6.5));

  const solidMesh = new THREE.Mesh(mergeGeometries(solid.map((g) => (g.index ? g.toNonIndexed() : g)), false), new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, envMapIntensity: 0.8 }));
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
  // ---- city, hills and sky
  const back = buildBackdrop(skyImg, Q); group.add(back.group);
  return {
    group, crowd, envScene: back.envScene,
    updateBoard(info) { drawBoard(boardCv, info); boardTex.needsUpdate = true; drawVid(vidCv, info); vidTex.needsUpdate = true; },
  };
}

// ---------------------------------------------------------------------------------------------- wall, ads, structure
function padTexture(aniso) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#2a5e44'); g.addColorStop(0.5, '#21503a'); g.addColorStop(1, '#1a4230'); c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  const R = mulberry(77); for (let i = 0; i < 2500; i++) { c.fillStyle = `rgba(${R() < 0.5 ? '0,0,0' : '255,255,255'},${0.025 + R() * 0.03})`; c.fillRect(R() * 256, R() * 256, 2, 2); }
  // panel seams with a soft bulge either side, and stitch rows near the top and bottom
  const sg = c.createLinearGradient(0, 0, 18, 0); sg.addColorStop(0, 'rgba(0,0,0,0.55)'); sg.addColorStop(0.25, 'rgba(0,0,0,0.15)'); sg.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = sg; c.fillRect(0, 0, 18, 256);
  const sg2 = c.createLinearGradient(238, 0, 256, 0); sg2.addColorStop(0, 'rgba(0,0,0,0)'); sg2.addColorStop(1, 'rgba(0,0,0,0.35)'); c.fillStyle = sg2; c.fillRect(238, 0, 18, 256);
  c.strokeStyle = 'rgba(0,0,0,0.35)'; c.setLineDash([5, 4]); c.lineWidth = 1.5; for (const y of [18, 238]) { c.beginPath(); c.moveTo(0, y); c.lineTo(256, y); c.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}
// Eight invented sponsors of the invented island league (no real company), as one atlas of 512 x 128 panels.
const ADS = [
  { bg: '#0f5c8c', fg: '#ffffff', ac: '#ffd23c', zh: '潮峰茶', en: 'TIDEPEAK TEA' },
  { bg: '#f2f2ee', fg: '#1d3b2a', ac: '#2f8f4e', zh: '榕樹銀行', en: 'BANYAN TRUST' },
  { bg: '#c2271d', fg: '#ffffff', ac: '#ffe28a', zh: '湧寶拉麵', en: 'YUMBO NOODLES' },
  { bg: '#1b1d24', fg: '#f6c445', ac: '#ffffff', zh: '鐵羽輪胎', en: 'FERROVANE TIRES' },
  { bg: '#ffd23c', fg: '#16233a', ac: '#c2271d', zh: '日鳥鮮乳', en: 'SUNBIRD MILK' },
  { bg: '#3d2a78', fg: '#ffffff', ac: '#7fe0ff', zh: '錦鯉行動', en: 'KOIWAVE MOBILE' },
  { bg: '#e8eef4', fg: '#0d4f8f', ac: '#e04848', zh: '紅樹航空', en: 'MANGROVE AIR' },
  { bg: '#1f6b4a', fg: '#ffffff', ac: '#f2c14e', zh: '蘭嶼鐵道', en: 'ORCHID RAIL' },
];
function adAtlas() {
  const cv = document.createElement('canvas'); cv.width = 4096; cv.height = 128; const c = cv.getContext('2d');
  ADS.forEach((a, i) => {
    const x = i * 512; c.fillStyle = a.bg; c.fillRect(x, 0, 512, 128);
    c.fillStyle = a.ac; c.fillRect(x, 108, 512, 8); c.beginPath(); c.arc(x + 70, 58, 38, 0, Math.PI * 2); c.fill();
    c.fillStyle = a.bg; c.beginPath(); c.arc(x + 70, 58, 24, 0, Math.PI * 2); c.fill(); c.fillStyle = a.ac; c.beginPath(); c.arc(x + 70, 58, 12, 0, Math.PI * 2); c.fill();
    c.fillStyle = a.fg; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.save(); c.translate(x + 124, 42); c.scale(0.8, 1); c.font = 'bold 50px "Noto Sans TC", sans-serif'; c.fillText(a.zh, 0, 0); c.restore();
    c.save(); c.translate(x + 126, 86); c.scale(0.8, 1); c.font = 'bold 30px Oswald, Arial Narrow, Arial'; c.fillText(a.en, 0, 0); c.restore();
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x + 510, 0, 2, 128);
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
// LED-style ribbon of the same ads along the front wall of the seating bowl
function ribbonBoards(tex) {
  const front = standsFront(), pos = [], uv = [], idx = []; let L = 0;
  for (let i = 0; i < front.length; i++) {
    const a = front[Math.max(0, i - 1)], b = front[Math.min(front.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const n = [dz, -dx], p = front[i]; if (i) L += Math.hypot(p[0] - front[i - 1][0], p[1] - front[i - 1][1]);
    const x = p[0] + n[0] * 0.03, z = p[1] + n[1] * 0.03, u = -L / 5.2 / 8;
    pos.push(x, 0.22, z, x, 1.12, z); uv.push(u, 0, u, 1);
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: true }));
}
// The outside of a stand: the back wall (with a concourse band and piers), end caps, and for the bowl a cantilevered
// roof over the upper rows behind the plate.
function structure(front, rows, y0, rise, run, outward, roofed) {
  const out = [], N = front.length, D = rows * run, top = y0 + rows * rise;
  const nrm = front.map((p, i) => { const a = front[Math.max(0, i - 1)], b = front[Math.min(N - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; return outward(p, [dz, -dx]); });
  const back = front.map((p, i) => [p[0] + nrm[i][0] * D, p[1] + nrm[i][1] * D]);
  const quad = (A, B, C, Dd, col) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...A, ...B, ...C, ...Dd], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); out.push(colorize(g, col)); };
  const roofAt = (p) => roofed && Math.hypot(p[0], p[1]) < 30;
  for (let i = 0; i < N - 1; i++) {
    const a = back[i], b = back[i + 1], ra = roofAt(front[i]) && roofAt(front[i + 1]);
    const hTop = top + (ra ? 6.5 : 2.2);
    quad([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], top - 0.6, b[1]], [a[0], top - 0.6, a[1]], '#8e959d');
    quad([a[0], top - 0.6, a[1]], [b[0], top - 0.6, b[1]], [b[0], top + 0.4, b[1]], [a[0], top + 0.4, a[1]], '#5b636d');
    quad([a[0], top + 0.4, a[1]], [b[0], top + 0.4, b[1]], [b[0], hTop, b[1]], [a[0], hTop, a[1]], ra ? '#3d4855' : '#a3a9b0');
    // a pier every segment, standing proud of the wall outside
    const o = [nrm[i][0] * 0.35, nrm[i][1] * 0.35];
    if (i % 3 === 0) out.push(colorize(new THREE.BoxGeometry(0.7, hTop, 0.7).translate(a[0] + o[0], hTop / 2, a[1] + o[1]), '#9aa1a8'));
    if (ra) {
      // the roof: from the back wall top, reaching forward over ~60% of the rows, sloping up toward the field
      const f = 0.4, fa = [front[i][0] + nrm[i][0] * D * (1 - f), front[i][1] + nrm[i][1] * D * (1 - f)], fb = [front[i + 1][0] + nrm[i + 1][0] * D * (1 - f), front[i + 1][1] + nrm[i + 1][1] * D * (1 - f)];
      quad([a[0], hTop, a[1]], [b[0], hTop, b[1]], [fb[0], hTop + 1.4, fb[1]], [fa[0], hTop + 1.4, fa[1]], '#7d858e');
      quad([fa[0], hTop + 1.4, fa[1]], [fb[0], hTop + 1.4, fb[1]], [fb[0], hTop + 0.7, fb[1]], [fa[0], hTop + 0.7, fa[1]], '#1b4f8f');
    }
  }
  // end caps
  for (const i of [0, N - 1]) { const f = front[i], b = back[i]; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([f[0], 0, f[1], f[0], y0, f[1], b[0], top + 0.4, b[1], b[0], 0, b[1]], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals(); out.push(colorize(g, '#8e959d')); }
  return out;
}
function beam(p0, p1, r, col) {
  const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1), len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 4, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return colorize(g, col);
}
// a tapered steel lattice light tower with a catwalk under the lamp bank
function latticeTower(x, z, h, yaw) {
  const out = [], col = '#9aa1a9', secs = 9, w0 = 2.4, w1 = 0.8;
  const corner = (k, y) => { const w = w0 + (w1 - w0) * (y / h), a = yaw + Math.PI / 4 + k * Math.PI / 2; return [x + Math.sin(a) * w, y, z + Math.cos(a) * w]; };
  for (let k = 0; k < 4; k++) out.push(beam(corner(k, 0), corner(k, h), 0.13, col));
  for (let s = 0; s <= secs; s++) {
    const y = h * s / secs, y2 = h * (s + 1) / secs;
    for (let k = 0; k < 4; k++) {
      out.push(beam(corner(k, y), corner((k + 1) % 4, y), 0.06, col));
      if (s < secs) { out.push(beam(corner(k, y), corner((k + 1) % 4, y2), 0.045, col)); out.push(beam(corner((k + 1) % 4, y), corner(k, y2), 0.045, col)); }
    }
  }
  const cw = new THREE.BoxGeometry(10.4, 0.18, 1.6); cw.translate(0, -2.9, 0.4); cw.rotateY(yaw); cw.translate(x, h + 1, z); out.push(colorize(cw, '#5d646d'));
  out.push(colorize(new THREE.BoxGeometry(3.4, 0.6, 3.4).translate(x, 0.3, z), '#b9bec4'));
  return out;
}
// the steel frame a scoreboard stands on: two legs, girders and cross bracing, on a concrete plinth
function boardTower(cx, cz, yaw, width, height) {
  const out = [], col = '#59616b', hw = width / 2 - 2.5;
  const P = (lx, y, lz) => { const v = new THREE.Vector3(lx, y, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw); return [cx + v.x, y, cz + v.z]; };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(beam(P(sx * hw, 0, sz * 1.1), P(sx * hw, height, sz * 1.1), 0.32, col));
  for (let y = 0; y < height - 0.5; y += 3.2) for (const sz of [-1, 1]) {
    out.push(beam(P(-hw, y + 3.2, sz * 1.1), P(hw, y + 3.2, sz * 1.1), 0.16, col));
    out.push(beam(P(-hw, y, sz * 1.1), P(hw, Math.min(height, y + 3.2), sz * 1.1), 0.1, col));
    out.push(beam(P(hw, y, sz * 1.1), P(-hw, Math.min(height, y + 3.2), sz * 1.1), 0.1, col));
  }
  const pl = new THREE.BoxGeometry(width - 2, 0.8, 4); pl.rotateY(yaw); pl.translate(cx, 0.4, cz); out.push(colorize(pl, '#a9aeb3'));
  return out;
}

// ---------------------------------------------------------------------------------------------- the grounds around
function buildGrounds(Q) {
  const g = new THREE.Group();
  // plaza and parking around the park, grass beyond
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
  c.fillStyle = '#a7a59f'; c.fillRect(0, 0, 256, 256); const R = mulberry(9);
  for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(0,0,0,${R() * 0.06})`; c.fillRect(R() * 256, R() * 256, 2, 2); }
  c.strokeStyle = 'rgba(60,60,60,0.35)'; c.lineWidth = 2; for (let k = 0; k <= 256; k += 64) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, 256); c.stroke(); c.beginPath(); c.moveTo(0, k); c.lineTo(256, k); c.stroke(); }
  const pt = new THREE.CanvasTexture(cv); pt.colorSpace = THREE.SRGBColorSpace; pt.wrapS = pt.wrapT = THREE.RepeatWrapping; pt.repeat.set(60, 60); pt.anisotropy = Q.aniso;
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(240, 64), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.95, envMapIntensity: 0.6 }));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = -0.06; plaza.receiveShadow = true; g.add(plaza);
  const lawn = new THREE.Mesh(new THREE.RingGeometry(238, 1000, 64, 1), new THREE.MeshStandardMaterial({ color: '#4f6f3e', roughness: 1, envMapIntensity: 0.5 }));
  lawn.rotation.x = -Math.PI / 2; lawn.position.y = -0.04; g.add(lawn);
  // parking bays behind the plate and down the lines
  const lots = [];
  const lotCv = document.createElement('canvas'); lotCv.width = 128; lotCv.height = 128; const lc = lotCv.getContext('2d'); lc.fillStyle = '#3f4246'; lc.fillRect(0, 0, 128, 128); lc.fillStyle = '#e8e6df'; for (let k = 0; k < 128; k += 16) lc.fillRect(k, 0, 2, 52); for (let k = 0; k < 128; k += 16) lc.fillRect(k, 76, 2, 52);
  const lt = new THREE.CanvasTexture(lotCv); lt.colorSpace = THREE.SRGBColorSpace; lt.wrapS = lt.wrapT = THREE.RepeatWrapping; lt.anisotropy = Q.aniso;
  for (const [x, z, w, d, rot] of [[0, -95, 150, 60, 0], [-125, 10, 60, 120, 0], [125, 10, 60, 120, 0]]) { const m = new THREE.PlaneGeometry(w, d); const uv = m.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 8, uv.getY(i) * d / 10); m.rotateX(-Math.PI / 2); m.rotateY(rot); m.translate(x, -0.03, z); lots.push(m); }
  const lotMesh = new THREE.Mesh(mergeGeometries(lots), new THREE.MeshStandardMaterial({ map: lt, roughness: 0.9, envMapIntensity: 0.5 })); lotMesh.receiveShadow = true; g.add(lotMesh);
  // cars in the lots (instanced boxes with a cabin)
  { const body = new THREE.BoxGeometry(1.8, 0.7, 4.3).translate(0, 0.55, 0), cab = new THREE.BoxGeometry(1.6, 0.6, 2.2).translate(0, 1.15, -0.2);
    const geo = mergeGeometries([body, cab].map((x) => { x.deleteAttribute('uv'); return x; }));
    const spots = []; const Rc = mulberry(31);
    for (const [x, z, w, d] of [[0, -95, 150, 60], [-125, 10, 60, 120], [125, 10, 60, 120]]) for (let i = -w / 2 + 2; i < w / 2 - 2; i += 2.5) for (const row of [-d / 4, d / 4]) if (Rc() < 0.62) spots.push([x + i, z + row + (Rc() - 0.5) * 0.4, Math.PI * (Rc() < 0.5 ? 0 : 1)]);
    const cars = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4, envMapIntensity: 1 }), spots.length);
    const m4 = new THREE.Matrix4(), cc = new THREE.Color(), pal = ['#e8e8e6', '#1d1f24', '#8c9299', '#b02a2a', '#2c4f8c', '#d8d2c4', '#3c3f45', '#f0f0ee'];
    spots.forEach(([x, z, r], i) => { m4.makeRotationY(r); m4.setPosition(x, 0, z); cars.setMatrixAt(i, m4); cars.setColorAt(i, cc.set(pal[Math.floor(Rc() * pal.length)])); });
    cars.receiveShadow = true; g.add(cars); }
  // trees ringing the plaza
  { const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5).translate(0, 1.5, 0), crown = new THREE.IcosahedronGeometry(2.6, 0).translate(0, 4.6, 0);
    const tc = colorizeKeep(trunk, '#6b4a2e'), cr = colorizeKeep(crown, '#ffffff');
    const geo = mergeGeometries([tc, cr]);
    const n = Q.city ? 420 : 180, Rt = mulberry(5), m4 = new THREE.Matrix4(), cc = new THREE.Color();
    const trees = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, envMapIntensity: 0.6 }), n);
    let k = 0;
    while (k < n) {
      const a = Rt() * Math.PI * 2, r = 165 + Rt() * 85, x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (Math.abs(x) < 82 && z < -60 && z > -130) continue; // keep the front lot clear
      if (Math.abs(Math.abs(x) - 125) < 34 && Math.abs(z - 10) < 64) continue;
      const s = 0.8 + Rt() * 0.7; m4.makeRotationY(Rt() * 6); m4.scale(new THREE.Vector3(s, s * (0.9 + Rt() * 0.4), s)); m4.setPosition(x, 0, z); trees.setMatrixAt(k, m4);
      cc.setHSL(0.24 + Rt() * 0.08, 0.38 + Rt() * 0.2, 0.22 + Rt() * 0.1); trees.setColorAt(k, cc); k++;
    }
    trees.castShadow = false; g.add(trees); }
  return g;
}
function colorizeKeep(g, col) { const n = g.attributes.position.count, c = new THREE.Color(col), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }

function buildCrowd(seats, Q) {
  // a seated fan: thighs and shins, a tapered torso, head and hair, and two arms that swing up when the crowd cheers.
  // aPart: 0 shirt (instance colour), 1 skin, 2 hair or cap, 3 trousers; aArm: -1/+1 for the right/left arm
  const parts = [];
  const add = (g, part, arm = 0) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); const n = g.attributes.position.count; g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1)); g.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(n).fill(arm), 1)); parts.push(g); };
  const det = Q.crowdDetail;
  // (kept to ~90 triangles: there are thousands of these)
  add(new THREE.BoxGeometry(0.36, 0.14, 0.42).translate(0, 0.43, 0.13), 3);
  // (no shins: the row in front hides them)
  add(new THREE.CylinderGeometry(0.165, 0.19, 0.52, det ? 6 : 4, 1, true).scale(1, 1, 0.68).translate(0, 0.76, -0.02), 0);
  add(new THREE.SphereGeometry(0.105, det ? 6 : 5, det ? 4 : 3).scale(0.92, 1.08, 1).translate(0, 1.15, 0.01), 1);
  add(new THREE.SphereGeometry(0.112, det ? 6 : 5, 2, 0, Math.PI * 2, 0, Math.PI * 0.45).scale(0.95, 1.05, 1.02).translate(0, 1.165, -0.005), 2);
  // shoulders: a cap over the open top of the torso
  add(new THREE.SphereGeometry(0.17, det ? 6 : 4, 2, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.35, 0.68).translate(0, 1.02, -0.02), 0);
  for (const s of [1, -1]) {
    add(new THREE.BoxGeometry(0.09, 0.46, 0.095).translate(s * 0.235, 0.78, 0.01), 0, s);
  }
  const geo = mergeGeometries(parts);
  const pick = [];
  const rnd = mulberry(4242);
  for (const s of seats) if (rnd() < Q.crowdFill) pick.push(s);
  const n = pick.length;
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uExcite = uniforms.uExcite;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aPhase; attribute float aPart; attribute float aArm; attribute vec3 aSkin; attribute vec3 aHair; attribute vec3 aPants;
varying vec3 vTint; varying float vPart;
uniform float uTime; uniform float uExcite;
vec3 rotZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float fan = step(0.3, fract(aPhase * 7.3));
float cheer = uExcite * fan;
float armA = aArm * cheer * (2.45 + 0.35 * sin(uTime * 9.0 + aPhase * 50.0)) + aArm * 0.06 * sin(uTime * 0.7 + aPhase * 20.0);
objectNormal = rotZ(objectNormal, armA);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 piv = vec3(0.235 * aArm, 1.0, 0.0);
if (aArm != 0.0) transformed = piv + rotZ(transformed - piv, armA);
float jump = max(0.0, sin(uTime * (7.0 + aPhase * 3.0) + aPhase * 40.0)) * 0.22 * cheer;
transformed.y += jump + cheer * 0.1 + sin(uTime * 1.1 + aPhase * 30.0) * 0.012;
vPart = aPart; vTint = aPart > 2.5 ? aPants : aPart > 1.5 ? aHair : aSkin;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying float vPart;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vPart > 0.5) diffuseColor.rgb = vTint;');
  };
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const phase = new Float32Array(n), skin = new Float32Array(n * 3), hair = new Float32Array(n * 3), pants = new Float32Array(n * 3);
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  const shirts = ['#1b4f8f', '#c4381f', '#f2f2f2', '#2a6fd6', '#e8e04a', '#1f7a4a', '#5b2d8e', '#e04848', '#202020', '#f2c14e', '#3a8c9e', '#ff8fb0', '#f2f2f2', '#9aa3ad'];
  const tones = ['#f1c9a5', '#e0ac85', '#c98e64', '#a86d45', '#7a4b2c', '#e8b892'];
  const hairs = ['#1a1410', '#2b1d14', '#3a2a1c', '#6a4a2a', '#141414', '#141414', '#8a7f74', '#b9b2a8'];
  const caps = ['#1b4f8f', '#c4381f', '#1f7a4a', '#14365f', '#1d1d1f', '#f2f2f2', '#5b2d8e'];
  const trous = ['#2b3a55', '#1f2633', '#3c3c40', '#6b5d48', '#26303f', '#4a4f57', '#d8d2c4'];
  const lin = (hex, arr, i) => { const t = new THREE.Color(hex).convertSRGBToLinear(); arr[i * 3] = t.r; arr[i * 3 + 1] = t.g; arr[i * 3 + 2] = t.b; };
  for (let i = 0; i < n; i++) {
    const [x, y, z, yaw] = pick[i];
    m4.makeRotationY(yaw + (rnd() - 0.5) * 0.25); m4.setPosition(x, y, z); mesh.setMatrixAt(i, m4);
    c.set(shirts[Math.floor(rnd() * shirts.length)]); { const hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h, hsl.s * 0.7, hsl.l * (0.78 + rnd() * 0.3)); } mesh.setColorAt(i, c);
    phase[i] = rnd();
    lin(tones[Math.floor(rnd() * tones.length)], skin, i);
    lin(rnd() < 0.2 ? caps[Math.floor(rnd() * caps.length)] : hairs[Math.floor(rnd() * hairs.length)], hair, i);
    lin(trous[Math.floor(rnd() * trous.length)], pants, i);
  }
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  geo.setAttribute('aSkin', new THREE.InstancedBufferAttribute(skin, 3));
  geo.setAttribute('aHair', new THREE.InstancedBufferAttribute(hair, 3));
  geo.setAttribute('aPants', new THREE.InstancedBufferAttribute(pants, 3));
  mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false;
  return { mesh, uniforms, count: n };
}

// The sky: the Poly Haven panorama on a dome (turned so its sun matches SUN_DIR), a city and two ridges of hills. Also
// returns a small scene of the same sky over grass and stands, which View turns into the image-based environment light.
function buildBackdrop(skyImg, Q) {
  const g = new THREE.Group();
  const skyGeo = (r) => {
    const s = new THREE.SphereGeometry(r, 64, 32); s.scale(-1, 1, 1);
    const uv = s.attributes.uv, p = s.attributes.position;
    for (let i = 0; i < uv.count; i++) { const el = Math.asin(Math.max(-1, Math.min(1, p.getY(i) / r))) * 180 / Math.PI; uv.setY(i, Math.max(0.002, Math.min(0.998, (el + 6) / 96))); }
    return s;
  };
  let skyMat;
  if (skyImg) { const t = new THREE.Texture(skyImg); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; skyMat = new THREE.MeshBasicMaterial({ map: t, depthWrite: false, fog: false, toneMapped: false }); }
  else skyMat = new THREE.MeshBasicMaterial({ color: '#8fb8e6', depthWrite: false, fog: false, toneMapped: false });
  const beta = 2 * Math.PI * SKY_SUN_U - Math.atan2(SUN_DIR.z, SUN_DIR.x);
  const sky = new THREE.Mesh(skyGeo(900), skyMat); sky.rotation.y = beta; sky.renderOrder = -1; g.add(sky);
  // the city: blocks of towers in a few sizes, windows painted on
  const wc = document.createElement('canvas'); wc.width = 64; wc.height = 128; const x = wc.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 128); const Rw = mulberry(12);
  for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { const v = 0.35 + Rw() * 0.25; x.fillStyle = `rgba(30,45,65,${v})`; x.fillRect(i * 8 + 1, j * 8 + 2, 6, 5); }
  const wt = new THREE.CanvasTexture(wc); wt.colorSpace = THREE.SRGBColorSpace; wt.wrapS = wt.wrapT = THREE.RepeatWrapping;
  const Rc = mulberry(21), cityN = Q.city ? 66 : 30, m4 = new THREE.Matrix4(), cc = new THREE.Color();
  for (const [w, h, rep] of [[16, 34, [2, 4]], [20, 56, [3, 7]], [14, 84, [2, 10]]]) {
    const bg = new THREE.BoxGeometry(w, h, w).translate(0, h / 2, 0);
    const uv = bg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep[0], uv.getY(i) * rep[1]);
    const n = Math.round(cityN / 3), im = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ map: wt, roughness: 0.7, metalness: 0.05, envMapIntensity: 0.7 }), n);
    for (let k = 0; k < n; k++) {
      // a downtown off beyond left-centre, thinning out around the rest of the horizon
      const down = Rc() < 0.75, a = down ? 0.95 + (Rc() - 0.5) * 0.6 : -1.3 + (Rc() - 0.5) * 0.5, r = 640 + Rc() * 60;
      const sy = (down ? 0.35 + Rc() * 0.55 : 0.25 + Rc() * 0.3);
      m4.makeRotationY(Rc() * 3); m4.scale(new THREE.Vector3(0.8 + Rc() * 0.6, sy, 0.8 + Rc() * 0.6)); m4.setPosition(Math.sin(a) * r, 0, Math.cos(a) * r); im.setMatrixAt(k, m4);
      cc.setHSL(0.56 + Rc() * 0.08, 0.06 + Rc() * 0.1, 0.42 + Rc() * 0.2); im.setColorAt(k, cc);
    }
    g.add(im);
  }
  // hills, two layers, hazy with distance
  for (const [r, hgt, col, seed] of [[860, 110, '#7f9aa6', 7], [720, 70, '#5d7b62', 3]]) {
    const pts = [], idx = []; const N = 160; const rnd = mulberry(seed);
    let hh = 0.5; const hs = [];
    for (let i = 0; i <= N; i++) { hh += (rnd() - 0.5) * 0.35; hh = Math.max(0.15, Math.min(1, hh)); hs.push(hh); }
    for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, h = hs[i] * hgt * (0.6 + 0.4 * Math.sin(i * 0.21 + seed)); pts.push(Math.sin(a) * r, -5, Math.cos(a) * r, Math.sin(a) * r, h, Math.cos(a) * r); }
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, fog: false })));
  }
  // environment scene for the PMREM: the same sky over grass, ringed by grey stands
  const envScene = new THREE.Scene();
  const es = new THREE.Mesh(skyGeo(60), skyMat); es.rotation.y = beta; envScene.add(es);
  const eg = new THREE.Mesh(new THREE.CircleGeometry(70, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#46573a' })); eg.position.y = -1.6; envScene.add(eg);
  const st = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 12, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#59616c', side: THREE.BackSide })); st.position.y = 4; envScene.add(st);
  return { group: g, envScene };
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
