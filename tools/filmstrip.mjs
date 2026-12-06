// Frame-by-frame filmstrips of the motion-captured pitch and swing, rendered in the game itself (a lone player on the
// field, a fixed camera), from the side and from behind, right- and left-handed. Writes shots/film/<name>_NN.png; then
// tools/filmstrip.py lays them out as shots/filmstrip_<name>.png.          node tools/filmstrip.mjs [pitch|swing|all]
import fs from 'fs';
import path from 'path';
import { launch, ROOT } from './lib.mjs';

const which = process.argv[2] || 'all';
const W = 560, H = 420;
const d = await launch({ w: W, h: H, query: 'q=high' });
await d.ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 3 }));
await d.page.addStyleTag({ content: '#hud, #screen, #rotate { display: none !important; }' });
const outDir = path.join(ROOT, 'shots', 'film'); fs.mkdirSync(outDir, { recursive: true });

// the clip events, to choose the frames
const ev = await d.ev(async () => { const m = await import('./js/mocap.js'); return { p: m.CLIP.pitch && m.CLIP.pitch.ev, s: m.CLIP.swing && m.CLIP.swing.ev }; });
console.log(JSON.stringify(ev));

async function strip(name, actor, frames, cam) {
  await d.ev((a, cam) => {
    const D = window.__dd, V = D.view, g = D.game;
    V.debugActors = [{ ...a, player: { ...(g.fielders[0].player), ...a.player } }];
    V.debugOnly = true;
    V.customCam = cam; V.setCam('custom');
  }, actor, cam);
  for (let i = 0; i < frames.length; i++) {
    const fr = frames[i];
    await d.ev((fr) => { const V = window.__dd.view; Object.assign(V.debugActors[0], fr); }, fr);
    // settle: several updates at a fixed animation time (crossfades finish, the body turns to its facing)
    await d.ev((n) => { const D = window.__dd, V = D.view; V.camCut = true; for (let k = 0; k < n; k++) V.update(D.game, {}, 1 / 60); }, i === 0 ? 50 : 8);
    await d.page.screenshot({ path: path.join(outDir, `${name}_${String(i).padStart(2, '0')}.png`) });
  }
  console.log(name, frames.length);
}

const ID = { R: 'filmR', L: 'filmL' };
if (which === 'all' || which === 'pitch') {
  // the pitcher on the mound facing home; 12 frames: set, windup (incl. leg kick and stride), release, follow-through
  const dur = 1.25;
  const times = [['set', 0], ['windup', 0.15], ['windup', 0.4], ['windup', 0.6], ['windup', 0.8], ['windup', 0.95], ['windup', 1.08], ['windup', 1.18], ['windup', 1.25], ['pitch', 0.06], ['pitch', 0.2], ['pitch', 0.5]];
  for (const hand of ['R', 'L']) {
    const actor = { key: 'f1', pos: 1, team: 1, x: 0, y: 0, z: 18.0, face: Math.PI, anim: 'set', at: 0, dur, hasBall: true, player: { id: ID[hand], throws: hand, height: 1.88 } };
    const frames = times.map(([anim, at]) => ({ anim, at, hasBall: anim !== 'pitch' }));
    // side view from the first-base side (world -x), and from behind the mound
    await strip(`pitch${hand}_side`, actor, frames, { pos: [-4.6, 1.3, 17.1], look: [0, 1.0, 17.1], fov: 34 });
    await strip(`pitch${hand}_behind`, actor, frames, { pos: [0, 1.7, 22.6], look: [0, 1.05, 17.3], fov: 28 });
  }
}
if (which === 'all' || which === 'swing') {
  // the batter in the box; frames: stance, load, stride, launch, contact, follow-through, finish
  const tc = 0.45;
  const pre = [['stance', 0, null, null], ['stance', 0, 1.0, null], ['stance', 0, null, 0.05], ['stance', 0, null, 0.16], ['stance', 0, null, 0.3]];
  const sw = [0.03, 0.08, 0.12, 0.15, 0.19, 0.26, 0.4];
  for (const hand of ['R', 'L']) {
    const side = hand === 'R' ? 1 : -1;
    const actor = { key: 'batter', team: 0, x: side * 0.82, y: 0, z: 0.32, face: side > 0 ? -Math.PI / 2 : Math.PI / 2, anim: 'stance', at: 0, bat: true, side, aimY: 0.8, aimX: 0, player: { id: ID[hand], bats: hand, throws: hand, height: 1.85 } };
    const frames = pre.map(([anim, at, wu, pt]) => ({ anim, at, wu, pt, tc: pt != null ? tc : null })).concat(sw.map((at) => ({ anim: 'swing', at, wu: null, pt: null, tc: null })));
    // side: from the pitcher's side of the plate looking at the batter's front (the plate side); behind: the catcher's view
    await strip(`swing${hand}_front`, actor, frames, { pos: [-side * 3.2 + side * 0.82, 1.2, 4.6], look: [side * 0.6, 0.95, 0.3], fov: 34 });
    await strip(`swing${hand}_behind`, actor, frames, { pos: [side * 0.3, 1.5, -5.2], look: [side * 0.45, 0.95, 0.4], fov: 30 });
  }
}
console.log(d.errors.join('\n') || 'no errors');
await d.browser.close();
