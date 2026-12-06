// scratch: close-ups of players for iteration. args: outname, [pos x,y,z], [look x,y,z], fov, sim-condition
import { launch } from './lib.mjs';
const [out, pos, look, fov, cond, mode] = process.argv.slice(2);
const d = await launch({ w: 1280, h: 720, query: 'q=med' });
await d.ev((mode) => window.__dd.start(mode || 'quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 3 }), mode);
await d.ev((c) => { const d = window.__dd, g = d.game, f = new Function('g', 'return ' + c); for (let i = 0; i < 20000 && !f(g); i++) d.sim(1); }, cond || "g.phase === 'pitch' && g.pitchT > 0.2");
await d.ev((pos, look, fov) => { const d = window.__dd, g = d.game, V = d.view; V.customCam = { pos: JSON.parse(pos), look: JSON.parse(look), fov: +fov }; d.render = () => { V.setCam('custom'); V.camCut = true; for (let i = 0; i < 12; i++) V.update(g, { excite: 0 }, 1 / 30); }; }, pos, look, fov || '30');
await d.shot(out);
console.log(d.errors.join('\n') || 'no errors');
await d.browser.close();
