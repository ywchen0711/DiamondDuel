// The 3D view: renderer, lights, the ballpark, a rig per player, the ball (with seams that spin about the real spin axis),
// its trail and shadow, the strike zone and swing cursor, markers, broadcast cameras and the home-run replay.
import * as THREE from '../lib/three.module.min.js';
import { buildStadium, SUN_DIR } from './stadium.js';
import { buildPlayer, makeBat, makeGlove, makeHeadwear, makeMask, catcherGear, kitTexture, poseFor, applyPose, batPath, placeBat, isMocap } from './rig.js';
import { loadClips, makePose, copyPose, strideFrame, fk, ballInHand } from './mocap.js';
import { releasePoint } from './game.js';
import { CONTACT_Z } from './batting.js';
import { PLATE_FRONT, ZONE, BALL_R, BASES, MOUND, POS_NAMES } from './field.js';
import { PITCHES, pathAt } from './physics.js';

export const QUALITY = {
  low: { dpr: 1, shadows: false, shadowMap: 0, ibl: false, normals: false, aniso: 2, fieldTex: 1536, infTex: 1024, rows: 14, crowdFill: 0.45, crowdDetail: false, aa: false, seg: 8, city: false },
  med: { dpr: 1.5, shadows: true, shadowMap: 2048, ibl: true, normals: true, aniso: 4, fieldTex: 2048, infTex: 2048, rows: 20, crowdFill: 0.65, crowdDetail: true, aa: true, seg: 12, city: true },
  high: { dpr: 2, shadows: true, shadowMap: 4096, ibl: true, normals: true, aniso: 8, fieldTex: 4096, infTex: 2048, rows: 26, crowdFill: 0.8, crowdDetail: true, aa: true, seg: 14, city: true },
};


function seamTexture() {
  const W = 512, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'); c.fillStyle = '#f4f1e6'; c.fillRect(0, 0, W, H);
  const a = 0.62, b = 0.38, k = 2 * Math.sqrt(a * b);
  const P = (t) => { const x = a * Math.cos(t) + b * Math.cos(3 * t), y = a * Math.sin(t) - b * Math.sin(3 * t), z = k * Math.sin(2 * t); return [x, y, z]; };
  const UV = ([x, y, z]) => [(Math.atan2(x, z) / (2 * Math.PI) + 0.5) * W, (0.5 - Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI) * H];
  c.strokeStyle = '#c8282c'; c.lineWidth = 3;
  const N = 220;
  for (let i = 0; i < N; i++) {
    const t = i / N * Math.PI * 2, p = P(t), q = P(t + 0.01);
    const [u, v] = UV(p), [u2, v2] = UV(q);
    if (Math.abs(u2 - u) > W / 2) continue;
    const dx = u2 - u, dy = v2 - v, l = Math.hypot(dx, dy) || 1, nx = -dy / l * 7, ny = dx / l * 7;
    c.beginPath(); c.moveTo(u - nx + dx / l * 3, v - ny + dy / l * 3); c.lineTo(u + nx - dx / l * 3, v + ny - dy / l * 3); c.stroke();
  }
  c.strokeStyle = 'rgba(160,30,30,0.55)'; c.lineWidth = 1.5; c.beginPath();
  for (let i = 0; i <= 400; i++) { const [u, v] = UV(P(i / 400 * Math.PI * 2)); if (i && Math.abs(u - UV(P((i - 1) / 400 * Math.PI * 2))[0]) > W / 2) c.moveTo(u, v); else if (i) c.lineTo(u, v); else c.moveTo(u, v); }
  c.stroke();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// the height of the mound's surface under (x, z) (same profile as the mound mesh), so the pitcher stands on top of it
// crossfade lengths (s) between animations when a motion-captured clip is involved
function fadeDur(from, to) {
  if (!from) return 0;
  if (from === 'windup' && to === 'pitch') return 0; // continuous: the follow-through starts on the release frame
  if (from === 'set' && to === 'windup') return 0.16;
  if (from === 'stance' && to === 'stride') return 0.12;
  if ((from === 'stride' || from === 'stance') && to === 'swing') return 0.05;
  if (to === 'check') return 0.12;
  if (from === 'pitch' && to === 'set') return 0.7;
  if (to === 'stance' || to === 'set') return 0.35;
  if (to === 'bunt' || from === 'bunt') return 0.2;
  return 0.25;
}
function moundY(x, z) { const d = Math.hypot(x - MOUND.x, z - MOUND.z) / MOUND.r; return d < 1 ? MOUND.h * (1 - Math.pow(d, 2.2)) : 0; }

export class View {
  constructor(canvas, quality = 'med') {
    this.canvas = canvas; this.qname = quality; this.Q = QUALITY[quality] || QUALITY.med;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.Q.aa, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.Q.dpr));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
    r.shadowMap.enabled = this.Q.shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const s = this.scene = new THREE.Scene();
    s.fog = new THREE.Fog('#c6d3e0', 220, 950);
    this.cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    this.hemi = new THREE.HemisphereLight('#cfe2ff', '#5f6b3e', 0.55); s.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight('#fff1dc', 3.1);
    sun.position.copy(SUN_DIR).multiplyScalar(150); sun.target.position.set(0, 0, 0); s.add(sun, sun.target);
    this.shadowSize = 0;
    if (this.Q.shadows) { sun.castShadow = true; sun.shadow.mapSize.set(this.Q.shadowMap, this.Q.shadowMap); const sc = sun.shadow.camera; sc.near = 20; sc.far = 320; sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035; sun.shadow.radius = 2; this.setShadowSize(40); }
    this.propMat = {
      bat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 }),
      glove: new THREE.MeshStandardMaterial({ color: '#7a4a22', roughness: 0.62, metalness: 0 }),
      catchGlove: new THREE.MeshStandardMaterial({ color: '#3a2a20', roughness: 0.6, metalness: 0 }),
      mask: new THREE.MeshStandardMaterial({ color: '#1c1d20', roughness: 0.45, metalness: 0.5 }),
    };
    this.capMats = new Map();
    this.rigs = new Map();
    this.camMode = 'tv'; this.camPos = new THREE.Vector3(0, 6, -20); this.camLook = new THREE.Vector3(0, 1, 20);
    this.replayBuf = []; this.replay = null;
    this.makeBall(); this.makeOverlays(); this.makeUmps();
    this.blobs = new THREE.InstancedMesh(new THREE.CircleGeometry(0.42, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: this.Q.shadows ? 0.16 : 0.28, depthWrite: false }), 40);
    this.blobs.renderOrder = 1; this.blobs.frustumCulled = false; s.add(this.blobs);
    this.shake = 0;
  }
  async init() {
    await loadClips();
    this.stadium = await buildStadium(this.scene, this.Q);
    // image-based ambient light and reflections from the sky panorama over a grass-and-stands ground (on low quality a
    // brighter sky/ground fill stands in for it: the per-pixel environment lookups are the costliest part on weak GPUs)
    if (this.Q.ibl) {
      const pm = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pm.fromScene(this.stadium.envScene, 0.035).texture;
      pm.dispose();
    } else { this.hemi.intensity = 1.35; this.hemi.color.set('#d8e6ff'); }
  }
  // the sun's shadow box follows the action, so a 2k map stays crisp wherever the camera looks
  setShadowSize(sz) {
    if (!this.Q.shadows || Math.abs(sz - this.shadowSize) < 0.5) return;
    this.shadowSize = sz; const sc = this.sun.shadow.camera; sc.left = -sz; sc.right = sz; sc.top = sz; sc.bottom = -sz; sc.updateProjectionMatrix();
  }
  updateSun(look) {
    if (!this.Q.shadows) return;
    const sz = this.replay ? 60 : { bat: 34, pitch: 30, custom: 30, tv: 34, field: 62, overview: 150, menu: 150 }[this.camMode] || 60;
    this.setShadowSize(sz);
    // snap the target to whole shadow-map texels so shadows do not crawl as the camera pans
    const step = (2 * sz) / this.Q.shadowMap, t = this.sun.target.position;
    const tgt = this.camMode === 'overview' || this.camMode === 'menu' ? new THREE.Vector3(0, 0, 50) : look;
    t.set(Math.round(tgt.x / step) * step, 0, Math.round(tgt.z / step) * step);
    this.sun.position.copy(t).addScaledVector(SUN_DIR, 150);
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------------------------------------- the ball
  makeBall() {
    const s = this.scene;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 20, 14), new THREE.MeshStandardMaterial({ map: seamTexture(), roughness: 0.55, metalness: 0, emissive: '#3a3a3a' }));
    this.ball.castShadow = false; s.add(this.ball);
    { const hc = document.createElement('canvas'); hc.width = hc.height = 64; const x = hc.getContext('2d'); const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), depthWrite: false, transparent: true })); this.halo.renderOrder = 5; s.add(this.halo); }
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.4, depthWrite: false }));
    this.ballShadow.renderOrder = 2; s.add(this.ballShadow);
    // the trail: a camera-facing ribbon that tapers and fades behind the ball
    const N = 28; this.trailN = N;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const ti = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; ti.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setIndex(ti);
    this.trail = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.trail.frustumCulled = false; this.trail.renderOrder = 4; s.add(this.trail); this.trailPts = [];
    this.ballQ = new THREE.Quaternion();
  }

  makeOverlays() {
    const s = this.scene;
    const lineMat = (c, o = 1) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false });
    // strike zone frame + a faint 3x3 grid
    const zg = new THREE.BufferGeometry(); zg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(16 * 3 * 2), 3));
    this.zone = new THREE.LineSegments(zg, lineMat('#ffffff', 0.85)); this.zone.renderOrder = 10; s.add(this.zone);
    // swing cursor (plate coverage indicator): an oval ring with a centre dot
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.095, 32), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
    ring.scale.set(1.9, 1, 1);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), new THREE.MeshBasicMaterial({ color: '#ffe066', depthTest: false, side: THREE.DoubleSide }));
    this.pci = new THREE.Group(); this.pci.add(ring, dot); this.pci.renderOrder = 11; ring.renderOrder = 11; dot.renderOrder = 12; s.add(this.pci);
    this.aimMark = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.07, 24), new THREE.MeshBasicMaterial({ color: '#7cf', transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }));
    this.aimMark.renderOrder = 11; s.add(this.aimMark);
    // where the last pitches crossed
    this.dots = [];
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.CircleGeometry(BALL_R * 1.1, 16), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide })); m.renderOrder = 10; m.visible = false; s.add(m); this.dots.push(m); }
    // release-point flash
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, depthWrite: false }));
    s.add(this.flash);
    // landing / catch-spot marker and the controlled-fielder ring
    this.landMark = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd23c', transparent: true, opacity: 0.7, depthWrite: false }));
    this.landMark.renderOrder = 3; s.add(this.landMark);
    this.ctrlRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4fd1ff', transparent: true, opacity: 0.9, depthWrite: false }));
    this.ctrlRing.renderOrder = 3; s.add(this.ctrlRing);
  }

  makeUmps() {
    const look = { jersey: '#1a1b1f', pants: '#50545b', socks: '#111214', cap: '#141416', under: '#1a1b1f', skin: '#e0ac85', hair: '#222', trim: '#2b2d33', shoes: '#0e0e10', shoeTrim: '#0e0e10', ump: true, bulk: 1.08 };
    this.umps = [
      { key: 'HP', x: 0, z: -2.05, face: 0, base: 0 }, { key: '1B', x: -23.5, z: 21.5, face: Math.atan2(23.5, -21.5 + 5), base: 1 },
      { key: '2B', x: -4, z: 44, face: Math.PI, base: 2 }, { key: '3B', x: 23.5, z: 21.5, face: Math.atan2(-23.5, -21.5 + 5), base: 3 },
    ].map((u, i) => {
      const lk = { ...look, skin: ['#e0ac85', '#c98e64', '#f1c9a5', '#a86d45'][i] };
      const rig = buildPlayer(lk, this.kitMat(lk), { seg: this.Q.seg }); rig.mesh.castShadow = this.Q.shadows;
      const hw = makeHeadwear(this.capMat(look.cap, 0.75), this.capMat(look.cap, 0.3)); rig.bones.head.add(hw.cap);
      if (u.key === 'HP') { catcherGear(rig, this.kitMat(null), { main: '#202226', edge: '#3b3e45' }, false).castShadow = this.Q.shadows; const m = makeMask(this.propMat.mask); rig.bones.head.add(m); }
      rig.group.position.set(u.x, 0, u.z); rig.group.rotation.y = u.face; this.scene.add(rig.group); return { ...u, rig, anim: u.key === 'HP' ? 'ump' : 'ready', at: 0 };
    });
  }
  umpSignal(call, x, z) {
    let u = this.umps[0];
    if (x != null) { let bd = 1e9; for (const v of this.umps) { const d = Math.hypot(v.x - x, v.z - z); if (d < bd) { bd = d; u = v; } } }
    u.anim = call === 'safe' ? 'safe' : 'out'; u.at = 0; u.hold = 1.6;
  }

  // ---------------------------------------------------------------------------------------------- players
  lookFor(player, teamIdx, game) {
    const side = game.sides[teamIdx], t = side.team, homeSide = teamIdx === 1;
    const tone = ['#f1c9a5', '#e0ac85', '#c98e64', '#a86d45', '#7a4b2c', '#5a3620'][Math.floor(player.skin * 6)];
    const hair = ['#1a1410', '#2b1d14', '#3a2a1c', '#6a4a2a', '#141414'][Math.floor(player.hair * 5)];
    const name = (player.en || '').split(' ')[0], team = t.en.split(' ').pop();
    const bulk = 0.95 + Math.max(0, Math.min(1, ((player.power || 50) - 30) / 60)) * 0.12;
    return homeSide
      ? { jersey: '#f5f4ef', pants: '#f5f4ef', socks: t.c1, cap: t.cap, under: t.c1, trim: t.c1, skin: tone, hair, bulk, letters: { name, num: player.num, team, fg: t.c1, outline: t.c2 } }
      : { jersey: t.c1, pants: '#c3c7cd', socks: t.c1, cap: t.cap, under: t.cap, trim: t.c2, skin: tone, hair, bulk, letters: { name, num: player.num, team, fg: '#ffffff', outline: t.c2 } };
  }
  kitMat(look) {
    return new THREE.MeshStandardMaterial({ vertexColors: true, map: look ? kitTexture(look) : null, roughness: 0.8, metalness: 0, envMapIntensity: 0.9 });
  }
  capMat(color, rough) {
    const k = color + rough; let m = this.capMats.get(k);
    if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, side: rough < 0.5 ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: rough < 0.5 ? 1.3 : 0.8 }); this.capMats.set(k, m); }
    return m;
  }
  rigFor(a, game) {
    const id = a.player.id + ':' + a.team;
    let r = this.rigs.get(id);
    if (!r) {
      const look = this.lookFor(a.player, a.team, game);
      r = buildPlayer(look, this.kitMat(look), { seg: this.Q.seg });
      const sc = (a.player.height || 1.85) / 1.85; r.group.scale.setScalar(sc);
      r.mesh.castShadow = this.Q.shadows;
      // glove on the non-throwing hand
      const lg = a.player.throws === 'L';
      r.glove = makeGlove(this.propMat.glove, lg ? -1 : 1);
      (lg ? r.bones.hdR : r.bones.hdL).add(r.glove);
      r.bat = makeBat(this.propMat.bat);
      const hw = makeHeadwear(this.capMat(look.cap, 0.75), this.capMat(look.cap, 0.28));
      r.cap = hw.cap; r.helmet = hw.helmet; r.bones.head.add(r.cap, r.helmet);
      this.scene.add(r.group); this.rigs.set(id, r);
    }
    return r;
  }

  syncActors(actors, game, dt, extraPose) {
    const seen = new Set();
    this.heldBall = null;
    let bi = 0; const m4 = new THREE.Matrix4();
    for (const a of actors) {
      const r = this.rigFor(a, game); seen.add(r);
      r.group.visible = true;
      r.group.position.set(a.x, (a.y || 0) + moundY(a.x, a.z), a.z);
      // turn smoothly toward the facing
      let d = a.face - r.group.rotation.y; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      r.group.rotation.y += d * Math.min(1, dt * 14);
      const lefty = a.bat ? a.side < 0 : (a.pos === 1 || a.anim === 'throw' || a.anim === 'windup' || a.anim === 'pitch') ? a.player.throws === 'L' : false;
      const pitcher = a.pos === 1 && a.key === 'f1';
      const sc = r.group.scale.x, gy = moundY(a.x, a.z);
      // world -> this actor's model space (bind-pose units; the facing it is turning to, not the one it has reached)
      const toModel = (w) => { const dx = w[0] - a.x, dy = w[1] - gy, dz = w[2] - a.z, c = Math.cos(a.face), sn = Math.sin(a.face); return [(dx * c - dz * sn) / sc, dy / sc, (dx * sn + dz * c) / sc]; };
      const opt = { lefty, dur: a.dur, id: a.player.id, bat: !!a.bat, pitcher };
      let key = a.anim;
      if (pitcher) {
        opt.target = toModel(releasePoint(a.player.throws));
        const c = Math.cos(a.face), sn = Math.sin(a.face);
        opt.ground = (x, z) => (moundY(a.x + (x * c + z * sn) * sc, a.z + (-x * sn + z * c) * sc) - gy) / sc;
      }
      if (a.bat) {
        opt.sf = a.anim === 'stance' ? strideFrame(a.wu, a.pt, a.tc) : null;
        if (opt.sf != null) key = 'stride';
        opt.aim = toModel([a.aimX || 0, a.aimY || 0.8, CONTACT_Z]);
      }
      if (a.anim === 'pitch' && !pitcher) key = 'pitch*';
      const res = poseFor(a.anim, a.at, opt, r.tpose || (r.tpose = makePose()));
      // crossfades into, out of and between the motion-captured clips; the keyframed motions keep their own easing
      if (r.akey !== key) {
        const from = r.akey; r.akey = key;
        if (r.cq && (res.mocap || r.amocap)) {
          const dur = fadeDur(from, key);
          if (dur > 0) r.fade = { pose: copyPose(r.fade ? r.fade.pose : makePose(), { q: r.cq, root: r.croot }), t: 0, dur, rdur: from === 'pitch' ? Math.max(dur, 0.6) : dur, bat: r.batNow ? { H: r.batNow.H.slice(), D: r.batNow.D.slice() } : null };
        }
      }
      r.amocap = res.mocap;
      let pose = res.pose, bk = a.bat ? (res.mocap ? res.bat : batPath(a.anim, a.at, a.aimY)) : null;
      if (r.fade) {
        const F = r.fade; F.t += dt;
        const e = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }, w = e(F.t / F.dur), wr = e(F.t / F.rdur);
        const out = r.bpose || (r.bpose = makePose());
        for (let i = 0; i < out.q.length; i++) out.q[i].copy(F.pose.q[i]).slerp(pose.q[i], w);
        out.root.copy(F.pose.root).lerp(pose.root, wr);
        pose = out;
        if (bk && F.bat) { const H = F.bat.H.map((v, i) => v + (bk.H[i] - v) * w), D = F.bat.D.map((v, i) => v + (bk.D[i] - v) * w), l = Math.hypot(...D) || 1; bk = { H, D: D.map((v) => v / l) }; }
        if (F.t >= Math.max(F.dur, F.rdur)) r.fade = null;
        applyPose(r, pose, 1);
      } else {
        const snap = ['swing', 'windup', 'pitch', 'throw', 'check', 'dive', 'diveCatch', 'jump', 'jumpCatch', 'out', 'safe'].includes(a.anim);
        applyPose(r, pose, res.mocap ? 1 : snap ? Math.min(1, dt * 40) : Math.min(1, dt * 12));
      }
      // the pitcher holds the ball in his throwing hand until he lets it go
      if (pitcher && a.hasBall) { const { W, P } = fk({ q: r.cq, root: r.croot }); const b = ballInHand(W, P, lefty); r.group.updateMatrixWorld(true); this.heldBall = r.group.localToWorld(b); }
      const grip = res.grip;
      // props
      const fielding = a.key && a.key[0] === 'f', isC = fielding && a.pos === 2;
      if (isC && !r.gear) {
        const t = game.sides[a.team].team;
        r.gear = catcherGear(r, this.kitMat(null), { main: t.cap, edge: t.c2 }); r.gear.castShadow = this.Q.shadows;
        r.mask = makeMask(this.propMat.mask); r.bones.head.add(r.mask);
        r.glove.material = this.propMat.catchGlove; r.glove.scale.set(1.15, 1.05, 1.2);
      }
      if (r.gear) { r.gear.visible = isC; r.mask.visible = isC; }
      r.glove.visible = fielding;
      r.helmet.visible = !fielding || isC; r.cap.visible = fielding && !isC;
      r.helmet.rotation.y = isC ? Math.PI : 0;
      r.helmet.scale.x = a.bat && a.side < 0 ? -1 : 1;
      if (bk) { r.group.updateMatrixWorld(true); placeBat(r, r.bat, bk, lefty, res.mocap ? res.poles : null); r.bat.visible = true; r.batNow = bk; }
      else if (r.bat.parent) r.bat.parent.remove(r.bat);
      void grip;
      if (bi < 40) { m4.makeTranslation(a.x, 0.02, a.z); if (this.Q.shadows) m4.scale(new THREE.Vector3(0.75, 1, 0.75)); this.blobs.setMatrixAt(bi++, m4); }
    }
    for (const r of this.rigs.values()) if (!seen.has(r)) r.group.visible = false;
    for (const u of this.umps) {
      u.at += dt;
      if (u.hold != null) { u.hold -= dt; if (u.hold <= 0) { u.hold = null; u.anim = u.key === 'HP' ? 'ump' : 'ready'; u.at = 0; } }
      const { pose } = poseFor(u.anim, u.at, {}, u.rig.tpose || (u.rig.tpose = makePose())); applyPose(u.rig, pose, Math.min(1, dt * 12));
      if (bi < 40) { m4.makeTranslation(u.x, 0.02, u.z); this.blobs.setMatrixAt(bi++, m4); }
    }
    this.blobs.count = bi; this.blobs.instanceMatrix.needsUpdate = true;
    void extraPose;
  }

  // ---------------------------------------------------------------------------------------------- per frame
  update(game, ui, dt) {
    const rp = this.replay;
    let actors, ballP, ballMode;
    if (rp) {
      rp.t += dt * rp.speed;
      const f = this.replayFrame(rp.t);
      if (!f || rp.t > rp.end) { this.replay = null; if (rp.done) rp.done(); return this.update(game, ui, 0); }
      actors = f.actors; ballP = f.ball; ballMode = f.mode;
    } else {
      actors = game.actors();
      // the pitcher's windup is drawn over the windup's real length
      const P = actors.find((a) => a.key === 'f1'); if (P && (P.anim === 'windup' || P.anim === 'set' || P.anim === 'pitch')) P.dur = game.windupT();
      ballP = game.ball.p; ballMode = game.ball.mode;
      this.record(game, actors);
    }
    if (this.debugActors) actors = this.debugOnly ? this.debugActors : actors.concat(this.debugActors);
    this.syncActors(actors, game, dt);
    // ball
    const visible = ballMode !== 'dead' && !!ballP && !(ballMode === 'held');
    this.ball.visible = visible || ballMode === 'held';
    if (ballP) this.ball.position.set(ballP[0], Math.max(BALL_R, ballP[1]), ballP[2]);
    if (ballMode === 'held' && this.heldBall) this.ball.position.copy(this.heldBall);
    const spin = game.ball.spin || [0, 0, 0], ws = Math.hypot(...spin);
    if (ws > 1 && (ballMode === 'pitch' || ballMode === 'batted')) {
      // shown at a tenth of the real rate so the seams read (40 rev/s would only flicker)
      const ax = new THREE.Vector3(spin[0] / ws, spin[1] / ws, spin[2] / ws);
      this.ballQ.setFromAxisAngle(ax, ws * 0.1 * dt * (rp ? rp.speed : 1));
      this.ball.quaternion.premultiply(this.ballQ);
    }
    const camD = ballP ? this.cam.position.distanceTo(this.ball.position) : 10;
    this.ball.scale.setScalar(Math.max(1, camD * (this.cam.fov / 40) * 0.0075));
    // a soft halo keeps a far-away ball readable
    this.halo.visible = this.ball.visible && ballMode !== 'held' && camD > 12; if (this.halo.visible) { this.halo.position.copy(this.ball.position); this.halo.scale.setScalar(camD * (this.cam.fov / 40) * 0.028); }
    this.ballShadow.visible = !!(visible && ballP && ballP[1] > 0.1);
    if (ballP) { this.ballShadow.position.set(ballP[0], 0.03, ballP[2]); const sc = Math.max(0.5, Math.min(2.5, 1 + ballP[1] * 0.02)); this.ballShadow.scale.setScalar(sc); this.ballShadow.material.opacity = Math.max(0.12, 0.45 - ballP[1] * 0.008); }
    // trail
    if (visible && (ballMode === 'pitch' || ballMode === 'batted' || ballMode === 'thrown')) this.trailPts.push(ballP.slice()); else this.trailPts.length = 0;
    while (this.trailPts.length > this.trailN) this.trailPts.shift();
    const tp = this.trail.geometry.attributes.position, tc = this.trail.geometry.attributes.color;
    const col = new THREE.Color(ui.trailColor || '#ffffff'), cp = this.cam.position, N = this.trailN, np = this.trailPts.length;
    const pt = (i) => this.trailPts[Math.max(0, np - N + i)] || ballP || [0, -10, 0];
    const _d = new THREE.Vector3(), _e = new THREE.Vector3(), _s = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const p = pt(i), q = pt(Math.min(N - 1, i + 1)), o = pt(Math.max(0, i - 1));
      _d.set(q[0] - o[0], q[1] - o[1], q[2] - o[2]); _e.set(p[0] - cp.x, p[1] - cp.y, p[2] - cp.z);
      const camD = _e.length(); _s.crossVectors(_d, _e); const sl = _s.length();
      const k = np ? Math.max(0, (i - (N - np)) / N) : 0;
      const w = sl > 1e-9 ? Math.max(BALL_R * 0.9, camD * (this.cam.fov / 40) * 0.0018) * k / sl : 0;
      tp.setXYZ(i * 2, p[0] + _s.x * w, p[1] + _s.y * w, p[2] + _s.z * w); tp.setXYZ(i * 2 + 1, p[0] - _s.x * w, p[1] - _s.y * w, p[2] - _s.z * w);
      const a = k * k * 0.75; tc.setXYZ(i * 2, col.r * a, col.g * a, col.b * a); tc.setXYZ(i * 2 + 1, col.r * a, col.g * a, col.b * a);
    }
    tp.needsUpdate = tc.needsUpdate = true;
    // overlays
    this.updateZone(game, ui);
    this.flash.material.opacity = Math.max(0, this.flash.material.opacity - dt * 3);
    // landing marker for the human's fielder
    const lm = ui.landing; this.landMark.visible = !!lm && !rp;
    if (lm) { this.landMark.position.set(lm[0], 0.04, lm[1]); this.landMark.rotation.y += dt; }
    const ctrl = !rp && actors.find((a) => a.ctrl);
    this.ctrlRing.visible = !!ctrl;
    if (ctrl) this.ctrlRing.position.set(ctrl.x, 0.05, ctrl.z);
    // crowd motion
    if (this.stadium) { const u = this.stadium.crowd.uniforms; u.uTime.value += dt; u.uExcite.value += ((ui.excite || 0) - u.uExcite.value) * Math.min(1, dt * 2); }
    this.updateCamera(game, ui, dt);
    this.adapt();
    this.renderer.render(this.scene, this.cam);
  }
  // if frames run long for a few seconds, render fewer pixels (never during scripted/headless captures)
  adapt() {
    if (typeof window !== 'undefined' && window.__ddFreeze) return;
    const now = performance.now(), last = this._lastFrame || now; this._lastFrame = now;
    const ft = Math.min(0.25, (now - last) / 1000); this._ft = this._ft == null ? 1 / 60 : this._ft * 0.97 + ft * 0.03;
    this._adaptT = (this._adaptT || 0) + ft;
    if (this._adaptT > 3 && this._ft > 1 / 26) {
      const r = this.renderer, pr = r.getPixelRatio();
      if (pr > 0.76) { r.setPixelRatio(Math.max(0.75, pr - 0.25)); this.resize(); }
      this._adaptT = 0;
    }
  }

  updateZone(game, ui) {
    const show = !!ui.showZone && !this.replay;
    this.zone.visible = show;
    if (show) {
      const z = PLATE_FRONT, l = ZONE.halfW, b = game.zoneBot, t = game.zoneTop;
      const p = this.zone.geometry.attributes.position; let i = 0;
      const seg = (x0, y0, x1, y1) => { p.setXYZ(i++, x0, y0, z); p.setXYZ(i++, x1, y1, z); };
      seg(-l, b, l, b); seg(l, b, l, t); seg(l, t, -l, t); seg(-l, t, -l, b);
      const h = (t - b) / 3, w = 2 * l / 3;
      seg(-l + w, b, -l + w, t); seg(-l + 2 * w, b, -l + 2 * w, t); seg(-l, b + h, l, b + h); seg(-l, b + 2 * h, l, b + 2 * h);
      while (i < 32) { p.setXYZ(i++, 0, -5, 0); }
      p.needsUpdate = true;
    }
    this.pci.visible = !!ui.pci && !this.replay;
    if (ui.pci) { this.pci.position.set(ui.pci.x, ui.pci.y, PLATE_FRONT - 0.01); this.pci.rotation.y = Math.PI; this.pci.children[0].material.color.set(ui.pciColor || '#ffe066'); this.pci.children[1].material.color.set(ui.pciColor || '#ffe066'); }
    this.aimMark.visible = !!ui.aimMark && !this.replay;
    if (ui.aimMark) { this.aimMark.position.set(ui.aimMark.x, ui.aimMark.y, PLATE_FRONT - 0.02); this.aimMark.rotation.y = Math.PI; }
    const dots = ui.dots || [];
    this.dots.forEach((m, i) => { const d = dots[i]; m.visible = show && !!d; if (d) { m.position.set(d.x, d.y, PLATE_FRONT - 0.015 - i * 0.001); m.rotation.y = Math.PI; m.material.color.set(d.color); m.material.opacity = i === 0 ? 0.95 : 0.45; } });
  }

  releaseFlash(p, color) { this.flash.position.set(...p); this.flash.material.color.set(color); this.flash.material.opacity = 0.9; }

  // ---------------------------------------------------------------------------------------------- cameras
  setCam(mode) { if (mode !== this.camMode) { this.camMode = mode; this.camCut = true; } }
  updateCamera(game, ui, dt) {
    const c = this.cam, aspect = c.aspect;
    let pos, look, fov = 40;
    const narrow = aspect < 1.5; // phones held sideways are ~2.1; tablets ~1.33
    const ballP = game.ball.p || [0, 1, 18];
    if (this.replay) {
      const f = this.replayFrame(this.replay.t), b = f ? f.ball : ballP;
      const side = this.replay.side;
      if (this.replay.t < this.replay.start + 0.7) { pos = new THREE.Vector3(side * 6, 1.4, -4); look = new THREE.Vector3(0, 1.1, 1); fov = 40; }
      else { pos = new THREE.Vector3(b[0] * 0.55 + side * 28, Math.max(4, b[1] * 0.6 + 3), b[2] * 0.55 - 8); look = new THREE.Vector3(b[0], b[1], b[2]); fov = 34; }
      this.camCut = this.replay.t < this.replay.start + 0.72 && this.replay.t > this.replay.start + 0.68 ? true : this.camCut;
    } else switch (this.camMode) {
      case 'bat': pos = new THREE.Vector3(0, 2.75, -4.9); look = new THREE.Vector3(0, 1.1, 8); fov = narrow ? 40 : 33; break;
      case 'pitch': pos = new THREE.Vector3(0.9, 3.9, MOUND.z + 11.5); look = new THREE.Vector3(0, 1.3, 0); fov = narrow ? 24 : 20; break;
      case 'custom': pos = new THREE.Vector3(...this.customCam.pos); look = new THREE.Vector3(...this.customCam.look); fov = this.customCam.fov || 40; break;
      case 'tv': pos = new THREE.Vector3(-1.6, 5.4, 132); look = new THREE.Vector3(0.3, 1.05, -0.5); fov = narrow ? 6.5 : 5.4; break;
      case 'overview': pos = new THREE.Vector3(70, 62, -60); look = new THREE.Vector3(0, 0, 45); fov = 50; break;
      case 'menu': { const t = performance.now() / 1000 * 0.05; pos = new THREE.Vector3(Math.sin(t) * 95, 42, Math.cos(t) * 95 * 0.6 - 25); look = new THREE.Vector3(0, 2, 45); fov = 50; break; }
      case 'field': default: {
        const tgt = ui.camTarget || ballP;
        const lx = tgt[0], lz = tgt[2], dist = Math.hypot(lx, lz);
        look = new THREE.Vector3(lx * 0.94, Math.max(0.5, Math.min(tgt[1], 25) * 0.55), lz * 0.94);
        pos = new THREE.Vector3(lx * 0.55, 8 + dist * 0.13 + Math.min(tgt[1], 40) * 0.25, -13 + lz * 0.5);
        fov = narrow ? 52 : 46;
        break;
      }
    }
    if (this.camCut) { this.camPos.copy(pos); this.camLook.copy(look); c.fov = fov; this.camCut = false; }
    else { const k = Math.min(1, dt * (this.camMode === 'field' ? 3.2 : 6)); this.camPos.lerp(pos, k); this.camLook.lerp(look, Math.min(1, k * 1.6)); c.fov += (fov - c.fov) * k; }
    c.position.copy(this.camPos);
    if (this.shake > 0) { this.shake -= dt; c.position.x += (Math.random() - 0.5) * this.shake * 0.3; c.position.y += (Math.random() - 0.5) * this.shake * 0.3; }
    c.lookAt(this.camLook); c.updateProjectionMatrix();
    this.updateSun(this.camLook);
    // the umpire behind the plate would block the catcher's-eye camera
    this.umps[0].rig.group.visible = this.camMode !== 'bat' || !!this.replay;
  }
  // world direction for a stick push in screen space (x right, y up) on the current camera
  stickToWorld(sx, sy) {
    const f = new THREE.Vector3(); this.cam.getWorldDirection(f); f.y = 0; f.normalize();
    const r = new THREE.Vector3(-f.z, 0, f.x); // camera right on the ground (forward x up)
    return { x: f.x * sy + r.x * sx, z: f.z * sy + r.z * sx };
  }
  // the point on the strike-zone plane under a screen position (normalised device coords)
  zonePoint(ndcX, ndcY) {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.cam);
    const o = ray.ray.origin, d = ray.ray.direction; if (Math.abs(d.z) < 1e-6) return null;
    const t = (PLATE_FRONT - o.z) / d.z; return { x: o.x + d.x * t, y: o.y + d.y * t };
  }
  project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(this.cam); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, behind: v.z > 1 }; }

  // ---------------------------------------------------------------------------------------------- replay
  record(game, actors) {
    const t = game.t;
    const last = this.replayBuf[this.replayBuf.length - 1];
    if (last && t - last.t < 1 / 30) return;
    this.replayBuf.push({ t, actors: actors.map((a) => ({ ...a })), ball: game.ball.p ? game.ball.p.slice() : null, mode: game.ball.mode });
    while (this.replayBuf.length && t - this.replayBuf[0].t > 12) this.replayBuf.shift();
  }
  replayFrame(t) {
    const B = this.replayBuf; if (!B.length) return null;
    let lo = 0, hi = B.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (B[m].t <= t) lo = m; else hi = m - 1; }
    return B[lo];
  }
  startReplay(from, to, side, done) {
    if (!this.replayBuf.length) { if (done) done(); return; }
    this.replay = { t: from, start: from, end: to, speed: 0.6, side, done }; this.camCut = true;
  }
}
export { POS_NAMES, BASES, PITCHES, pathAt };
