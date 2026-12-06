// In-game screenshots of the motion-captured pitch and swing: the batting view mid-pitch, the pitcher at the moment of
// release (the ball must be in his hand at the simulation's release point), the batter at contact (right- and
// left-handed), and the pitcher's stride landing seen from behind home.        node tools/mocapshots.mjs
import { launch } from './lib.mjs';

const d = await launch({ w: 1280, h: 720 });
const { ev } = d;
const until = (cond, max = 40000) => ev((c, m) => { const D = window.__dd, f = new Function('g', 'return ' + c); for (let i = 0; i < m; i++) { if (f(D.game)) return true; D.sim(1); } return f(D.game); }, cond, max);
// step the game and draw every step (so crossfades and the posed rigs are current), until a condition holds
const live = (cond, max = 600) => ev((c, m) => { const D = window.__dd, f = new Function('g', 'return ' + c); for (let i = 0; i < m; i++) { if (f(D.game)) return true; D.sim(1); D.view.update(D.game, { excite: 0 }, 1 / 120); } return f(D.game); }, cond, max);
const cam = (pos, look, fov) => ev((pos, look, fov) => { const D = window.__dd, V = D.view; V.customCam = { pos, look, fov }; D.render = () => { V.setCam('custom'); V.camCut = true; for (let i = 0; i < 6; i++) V.update(D.game, { excite: 0 }, 1 / 120); }; }, pos, look, fov);
// draw, let the compositor present the frame, then capture (an immediate capture sometimes got an empty page)
const snap = async (name) => { await ev(() => window.__dd.render()); await ev(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await ev(() => window.__dd.render()); await d.page.screenshot({ path: 'shots/' + name + '.png' }); };
const normalCam = () => ev(() => { window.__dd.render = window.__dd._render; });

await ev(() => window.__dd.start('watch', { innings: 9 }));
await d.page.addStyleTag({ content: '#call { display: none !important; }' });
// ---- the pitcher at release: the last simulation step of the windup
await until("g.phase === 'pre' && g.phaseT > 0.5");
await live("g.phase === 'windup' && g.phaseT > g.windupT() - 1 / 120", 2000);
const info = await ev(() => { const g = window.__dd.game, p = g.pitcherOf(g.fieldIdx); return { throws: p.throws, rel: g.pitch.release, T: g.windupT() }; });
console.log('release', JSON.stringify(info));
await cam([info.rel[0] - 3.4, 1.6, 15.2], [info.rel[0] * 0.5, 1.3, 17.2], 32);
await snap('16_pitcher_release');
await cam([-0.5, 1.3, 9.0], [0, 1.25, 16.9], 15);
await snap('17_pitcher_release_front');
// ---- contact: a swing by the CPU hitter, at the instant the game resolves it
for (const want of ['R', 'L']) {
  let ok = false;
  for (let k = 0; k < 60 && !ok; k++) {
    await until("g.phase === 'windup' && g.phaseT > g.windupT() - 0.3", 20000);
    await live("g.phase === 'pitch' && g.bat && g.bat.swingAt != null && !g.bat.resolved && g.pitchT >= g.bat.swingAt + 0.15 - 1 / 120 || g.phase === 'dead' || g.phase === 'play'", 400);
    ok = await ev((want) => { const g = window.__dd.game; return g.phase === 'pitch' && g.bat.swingAt != null && !g.bat.resolved && g.batter().bats === want && g.bat.check == null; }, want);
    if (!ok) await until("g.phase !== 'pitch'", 4000);
  }
  const b = await ev(() => { const g = window.__dd.game; return { side: g.batterSide(), aim: g.bat.aim }; });
  await cam([b.side * 0.6 - b.side * 2.6, 1.25, 3.4], [b.side * 0.3, 0.95, 0.4], 36);
  await snap(want === 'R' ? '18_batter_contact_R' : '19_batter_contact_L');
  await cam([b.side * 0.4, 1.4, -3.2], [b.side * 0.4, 0.95, 0.5], 40);
  await snap(want === 'R' ? '20_batter_contact_R_behind' : '21_batter_contact_L_behind');
  await normalCam();
  await until("g.phase !== 'pitch'", 4000);
}
// ---- the batting view mid-pitch (a human at the plate)
await ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 3 }));
await until("g.phase === 'pre' && g.phaseT > 0.5 && g.humanBats()");
await live("g.phase === 'pitch' && g.pitchT > 0.16", 2000);
await snap('15_batting_view_midpitch');
console.log(d.errors.join('\n') || 'no errors');
await d.browser.close();
