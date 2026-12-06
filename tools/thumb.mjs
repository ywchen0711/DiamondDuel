// The 960x540 lobby thumbnail: the batter's view of a pitch on its way, rendered headless, then the title laid over it (tools/thumb.py).
//   node tools/thumb.mjs && python tools/thumb.py
import { launch } from './lib.mjs';
const T = await launch({ w: 960, h: 540, query: 'lang=zh' });
await T.ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 9 }));
await T.ev(() => {
  const d = window.__dd, g = d.game;
  for (let i = 0; i < 6000 && !(g.phase === 'pitch' && g.pitchT > 0.24); i++) d.sim(1);
  d.setAim(g.pitch.cross.x, g.pitch.cross.y);
  document.getElementById('hud').hidden = true;
});
await T.shot('thumb_raw');
console.log('errors', T.errors);
await T.browser.close();
