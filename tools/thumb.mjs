// The 1280x720 lobby thumbnail: low over the batter's shoulder as the pitch comes in, the park and sky behind, rendered
// headless at high quality; then the title is laid over it (tools/thumb.py).
//   node tools/thumb.mjs && python tools/thumb.py
import { launch } from './lib.mjs';
const T = await launch({ w: 1280, h: 720, query: 'lang=zh&q=high' });
await T.ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 9 }));
const ok = await T.ev(() => {
  const d = window.__dd, g = d.game;
  for (let i = 0; i < 9000 && !(g.phase === 'pitch' && g.pitchT > 0.2); i++) d.sim(1);
  return g.phase === 'pitch';
});
await T.ev(() => {
  const d = window.__dd, g = d.game, V = d.view, b = g.actors().find((a) => a.key === 'batter') || { x: 0.9, z: 0 };
  const s = Math.sign(b.x) || 1;
  V.customCam = { pos: [b.x + s * 1.5, 1.05, b.z - 2.6], look: [b.x * 0.15, 1.75, 12], fov: 44 };
  document.getElementById('hud').hidden = true;
  d.render = () => { V.setCam('custom'); V.camCut = true; for (let i = 0; i < 12; i++) V.update(g, { excite: 0.3 }, 1 / 30); };
});
await T.shot('thumb_raw');
console.log('contact', ok, 'errors', T.errors);
await T.browser.close();
