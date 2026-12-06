// Frames of a check swing and a bunt by a human hitter in a real game (shots/film/check_NN.png, bunt_NN.png; laid out by
// tools/filmstrip.py as shots/filmstrip_check.png), then a whole CPU-against-CPU game drawn at a low frame rate to make
// sure nothing throws.                                                        node tools/checkswing.mjs
import fs from 'fs';
import path from 'path';
import { launch, ROOT } from './lib.mjs';
const d = await launch({ w: 560, h: 420 });
const { ev } = d;
await d.page.addStyleTag({ content: '#hud, #screen, #rotate { display: none !important; }' });
const outDir = path.join(ROOT, 'shots', 'film'); fs.mkdirSync(outDir, { recursive: true });
const until = (cond, max = 40000) => ev((c, m) => { const D = window.__dd, f = new Function('g', 'return ' + c); for (let i = 0; i < m; i++) { if (f(D.game)) return true; D.sim(1); } return f(D.game); }, cond, max);
// advance the live game by s seconds, drawing every step
const run = (s) => ev((s) => { const D = window.__dd; for (let i = 0; i < Math.round(s * 120); i++) { if (D.game.phase !== 'pitch' && D.game.phase !== 'windup') break; D.sim(1); D.view.update(D.game, { excite: 0 }, 1 / 120); } }, s);
const shoot = async (name) => { await ev(() => { const D = window.__dd, V = D.view, g = D.game, s = g.batterSide(); V.customCam = { pos: [s * 0.82 - s * 3.0, 1.3, 3.6], look: [s * 0.5, 0.95, 0.3], fov: 36 }; V.setCam('custom'); V.camCut = true; V.update(g, { excite: 0 }, 0); }); await d.page.screenshot({ path: path.join(outDir, name + '.png') }); };
await ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 3 }));
await ev(() => { const D = window.__dd; D.render = () => {}; });
// ---- check swing: start the swing 0.3 s before contact, let go 0.05 s later
await until("g.phase === 'windup' && g.phaseT > g.windupT() - 0.25 && g.humanBats()");
await run(0.3);
await ev(() => { const D = window.__dd, g = D.game; while (g.pitchT < g.pitch.tContact - 0.3) { D.sim(1); D.view.update(g, {}, 1 / 120); } g.swing(); });
const marks = [0.02, 0.05, 0.08, 0.13, 0.2, 0.3, 0.45];
let t = 0, n = 0;
await shoot('check_' + String(n++).padStart(2, '0'));
for (const m of marks) { await run(m - t); t = m; if (Math.abs(m - 0.05) < 1e-6) await ev(() => window.__dd.game.release()); await shoot('check_' + String(n++).padStart(2, '0')); }
console.log('check', await ev(() => { const B = window.__dd.game.bat; return JSON.stringify({ check: B.check, checked: B.checked, swungThrough: B.swungThrough }); }));
// ---- bunt: square around in the set, hold the bat out over the plate
await until("g.phase === 'pre' && g.phaseT > 0.3 && g.humanBats()", 20000);
n = 0; await ev(() => { const D = window.__dd; for (let i = 0; i < 30; i++) D.view.update(D.game, {}, 1 / 60); });
await shoot('bunt_' + String(n++).padStart(2, '0'));
await ev(() => window.__dd.game.setBunt(true));
for (const s of [0.05, 0.1, 0.2]) { await ev((s) => { const D = window.__dd; for (let i = 0; i < s * 120; i++) D.view.update(D.game, {}, 1 / 120); }, s); await shoot('bunt_' + String(n++).padStart(2, '0')); }
await until("g.phase === 'windup'", 20000);
await run(1.6);
await shoot('bunt_' + String(n++).padStart(2, '0'));
await ev(() => window.__dd.game.setBunt(false));
// ---- a full CPU game, drawn every 16th step
await ev(() => window.__dd.start('watch', { innings: 9 }));
let res = null;
for (let c = 0; c < 3000 && !(res && res.over); c++) res = await ev(() => { const D = window.__dd, g = D.game; for (let k = 0; k < 960 && !g.over; k++) { D.sim(1); if (k % 16 === 0) D.view.update(g, { excite: 0 }, 2 / 15); } return { over: g.over, score: g.result, inning: g.inning }; });
console.log('cpu game', JSON.stringify(res));
console.log(d.errors.join('\n') || 'no errors');
await d.browser.close();
