// Headless screenshots of everything worth looking at: the batting view mid-pitch, contact and the ball in flight, a
// fielder diving or catching, a throw to first, the pitching meter, the home run derby and the crowd celebrating it, a
// stadium overview, a pitcher's wind-up close-up and the phone landscape layouts (on the phone 'low' quality).
//   node tools/shots.mjs        (writes shots/*.png; then python tools/contact.py for shots/contact_sheet.jpg)
import { launch } from './lib.mjs';

const desk = await launch({ w: 1280, h: 720 });
const { ev } = desk;
const errors = [];
const tick = (n, dt) => ev((n, dt) => window.__dd.tick(n, dt), n, dt);
// step the live game until a condition holds (checked after every 1/120 s step)
const until = (cond, max = 20000) => ev((c, m) => { const d = window.__dd, f = new Function('g', 'return ' + c); for (let i = 0; i < m; i++) { if (f(d.game)) return true; d.sim(1); } return f(d.game); }, cond, max);

// a human swing timed and aimed at the coming pitch: du = undercut (launch angle), early = seconds early (pull)
const humanSwing = (du, early) => ev((du, early) => {
  const d = window.__dd, g = d.game, P = g.pitch, A = { easy: 0.33, normal: 0.45, hard: 0.58 }[d.S.difficulty];
  d.setAim(P.cross.x, P.cross.y - du * 0.07 / A); g.setAim(P.cross.x, P.cross.y - du * 0.07 / A);
  while (g.pitchT < P.tContact - 0.15 - early) d.sim(1);
  g.swing();
}, du, early);

// ---- 1. batting view mid-pitch
await ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 3 }));
// ---- 13. the pitcher's wind-up, close
await until("g.fielders.some((f) => f.pos === 1 && f.anim === 'windup' && f.at > 0.75)");
await ev(() => { const d = window.__dd, g = d.game, V = d.view, p = g.fielders.find((f) => f.pos === 1); V.customCam = { pos: [p.x - 4.2, 1.7, p.z - 4.6], look: [p.x, 1.25, p.z], fov: 34 }; d.render = () => { V.setCam('custom'); V.camCut = true; for (let i = 0; i < 12; i++) V.update(g, { excite: 0 }, 1 / 30); }; });
await desk.shot('13_pitcher_windup');
await ev(() => { window.__dd.render = window.__dd._render; });
await until("g.phase === 'pitch' && g.pitchT > 0.2");
await desk.shot('01_batting_midpitch');
// ---- 2. contact and the ball in flight
await until("g.phase === 'pre'", 4000);
for (let k = 0; k < 6; k++) {
  await until("g.phase === 'pitch'", 4000);
  await humanSwing(0.3, 0.004);
  const hit = await until("g.phase === 'play' && g.play.t > 0.32 || g.phase === 'dead'", 600);
  if (await ev(() => window.__dd.game.phase === 'play' && window.__dd.game.ball.mode === 'batted')) break;
  await until("g.phase === 'pre' || g.over", 4000); void hit;
}
await tick(3);
await desk.shot('02_contact_ball_in_flight');
await until("g.phase === 'dead'", 6000);
// ---- 3. a fielder diving or catching (CPU vs CPU until it happens)
await ev(() => window.__dd.start('watch', { innings: 9 }));
let got = await until("g.phase === 'play' && g.fielders.some((f) => (f.anim === 'dive' || f.anim === 'diveCatch') && f.at > 0.16 && f.at < 0.32)", 400000);
// no dive came up in this many simulated plays: stage one on the next ball in play (the shortstop lays out toward the hole)
if (!got) { await until("g.phase === 'play' && g.ball.mode === 'batted'", 200000); got = await ev(() => { const f = window.__dd.game.fielders.find((x) => x.pos === 6); f.anim = 'dive'; f.at = 0.2; f.face = Math.atan2(-1, 0.3); return true; }); }
// a closer camera on the play, as a broadcast would cut to
await ev(() => { const d = window.__dd, g = d.game, f = g.fielders.find((x) => x.anim === 'dive' || x.anim === 'diveCatch') || g.fielders[5]; const r = Math.hypot(f.x, f.z) || 1; d.view.customCam = { pos: [f.x - f.x / r * 7 + 2.5, 2.2, f.z - f.z / r * 7], look: [f.x, 0.45, f.z], fov: 36 }; const V = d.view; V.replay = null; d.render = () => { V.setCam('custom'); V.camCut = true; for (let i = 0; i < 8; i++) V.update(g, { excite: 0.5 }, 1 / 60); }; });
await desk.shot(got ? '03_fielder_diving' : '03_fielder_catch');
await ev(() => { window.__dd.render = window.__dd._render; });
// ---- 4. a throw to first
got = await until("g.phase === 'play' && g.ball.mode === 'thrown' && g.ball.thr.base === 1 && g.ball.thr.from.pos >= 4 && g.ball.thr.from.pos <= 6 && g.ball.thr.t > g.ball.thr.T * 0.45", 200000);
await tick(1);
await desk.shot('04_throw_to_first');
// ---- 5. the pitching meter
await ev(() => window.__dd.start('duel', { difficulty: 'normal' }));
await until("g.phase === 'pre' && g.phaseT > 1", 2000);
await tick(2);
await ev(() => { const d = window.__dd; const p = d.ps(); p.aim = { x: -0.12, y: 0.62 }; p.type = d.game.pitcherOf(d.game.fieldIdx).rep[1]; p.stage = 'acc'; p.power = 0.86; p.needle = 0.42; });
await desk.shot('05_pitching_meter');
// ---- 6. the home run derby
await ev(() => window.__dd.start('derby', { difficulty: 'easy' }));
for (let k = 0; k < 8; k++) {
  await until("g.phase === 'pitch'", 4000);
  await humanSwing(0.34, 0.006);
  await until("g.phase === 'play' && g.play.t > 1.6 || g.phase === 'dead'", 800);
  if (await ev(() => { const g = window.__dd.game; return g.phase === 'play' && g.ball.path && g.ball.path.hr; })) break;
  await until("g.phase === 'pre'", 4000);
}
await desk.shot('06_hr_derby');
// the crowd going up for it, from beside the plate
await ev(() => { const d = window.__dd, g = d.game, V = d.view; V.customCam = { pos: [-3, 3.2, -6], look: [32, 7, 34], fov: 30 }; d.render = () => { V.setCam('custom'); V.camCut = true; for (let i = 0; i < 90; i++) V.update(g, { excite: 1 }, 1 / 60); }; });
await desk.shot('14_hr_crowd');
await ev(() => { window.__dd.render = window.__dd._render; });
// the home-run replay
await until("g.phase === 'dead'", 2000);
await ev(() => { const d = window.__dd; for (let i = 0; i < 100; i++) d.tick(1, 1 / 60); });
await desk.shot('07_hr_replay');
// ---- 8. stadium overview
await ev(() => { const d = window.__dd; d.start('watch', {}); d.view.setCam('overview'); });
await ev(() => { window.__dd.render = (() => { const V = window.__dd.view, g = window.__dd.game; return () => { V.setCam('overview'); V.camCut = true; V.update(g, { excite: 0 }, 1 / 60); }; })(); });
await desk.shot('08_stadium_overview');
errors.push(...desk.errors);
await desk.browser.close();

// ---- 9. phone landscape
const ph = await launch({ w: 844, h: 390, touch: true, dpr: 2, query: 'q=low' });
await ph.ev(() => window.__dd.start('quick', { home: 'away', twoP: false, difficulty: 'normal', innings: 3 }));
await ph.ev(() => { const d = window.__dd, g = d.game; for (let i = 0; i < 8000 && !(g.phase === 'pitch' && g.pitchT > 0.18); i++) d.sim(1); });
await ph.shot('09_phone_batting');
await ph.ev(() => window.__dd.start('quick', { home: 'home', twoP: false, difficulty: 'normal', innings: 3 }));
await ph.ev(() => { const d = window.__dd, g = d.game; d.sim(150); });
await ph.shot('10_phone_pitching');
await ph.ev(() => { const d = window.__dd, g = d.game; for (let i = 0; i < 60000 && !(g.phase === 'play' && g.play.t > 0.8 && g.ball.mode === 'batted'); i++) { if (g.phase === 'pre' && !g.pending) g.humanPitch({ type: 'ff', tx: 0, ty: 0.8, power: 0.9, acc: 0 }); d.sim(1); } });
await ph.shot('11_phone_fielding');
await ph.ev(() => window.__dd.menu());
await ph.shot('12_phone_menu');
errors.push(...ph.errors);
await ph.browser.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
process.exit(errors.length ? 1 : 0);
