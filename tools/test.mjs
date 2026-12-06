// Automated checks, all in node (no browser):
//   physics sanity (fastball flight time, batted-ball carry, pitch movement, fair/foul, home runs and the wall),
//   complete CPU-versus-CPU games with box-score consistency and plausible league numbers,
//   batting-input and fielding-input simulations through the same methods the controls call,
//   and the content-hash stamp.                                   node tools/test.mjs
import * as P from '../js/physics.js';
import { MPH, isFairXZ, fenceDist, FT } from '../js/field.js';
import { Game, DT } from '../js/game.js';
import { SWING_T } from '../js/batting.js';
import { stamped } from './stamp.mjs';

let pass = 0, fail = 0;
const ok = (cond, name, info = '') => { if (cond) { pass++; console.log('  ok   ' + name + (info ? '  (' + info + ')' : '')); } else { fail++; console.log('  FAIL ' + name + (info ? '  (' + info + ')' : '')); } };
const REL = [0.55, 1.8, 16.6];
const carry = (ev, la, rpm, spray = 0) => { const l = P.launch([0, 0.9, 0.7], ev * MPH, la * Math.PI / 180, spray * Math.PI / 180, rpm, 0); const b = { p: l.p, v: l.v, w: l.w }; let t = 0; while (b.p[1] > 0 && t < 15) { P.rk4(b, 1 / 500); t += 1 / 500; } return { ft: Math.hypot(b.p[0], b.p[2]) / FT, t, x: b.p[0], z: b.p[2] }; };

console.log('physics');
{
  const { v0, w0 } = P.aimPitch('ff', REL, 0, 0.8, 100);
  const b = P.pitchBreak('ff', REL, v0, w0);
  ok(b.t > 0.36 && b.t < 0.44, '100 mph four-seamer reaches the plate in about 0.4 s', b.t.toFixed(3) + ' s from a 54.5 ft release');
  const ff = P.aimPitch('ff', REL, 0, 0.8, 95), fb = P.pitchBreak('ff', REL, ff.v0, ff.w0);
  ok(fb.ivb > 13 && fb.ivb < 20, 'four-seam "rise": induced vertical break 13-20 in', fb.ivb.toFixed(1) + ' in');
  const cu = P.aimPitch('cu', REL, 0, 0.8, 79), cb = P.pitchBreak('cu', REL, cu.v0, cu.w0);
  // total drop versus the straight line of release
  const L = REL[2] - 0.432, tq = cb.t, line = REL[1] + cu.v0[1] / -cu.v0[2] * L;
  ok(cb.ivb < -10, 'curveball breaks downward many inches beyond gravity', cb.ivb.toFixed(1) + ' in induced');
  ok((line - cb.cross.y) / 0.0254 > 45, 'curveball total drop from the release line > 45 in', ((line - cb.cross.y) / 0.0254).toFixed(0) + ' in, ' + tq.toFixed(2) + ' s');
  const sl = P.aimPitch('sl', REL, 0, 0.8, 86), sb = P.pitchBreak('sl', REL, sl.v0, sl.w0);
  ok(sb.hb < -5, 'slider sweeps to the glove side (first-base side for a right-hander)', sb.hb.toFixed(1) + ' in');
  const ch = P.aimPitch('ch', REL, 0, 0.8, 86), cbk = P.pitchBreak('ch', REL, ch.v0, ch.w0);
  ok(cbk.hb > 8 && cbk.ivb < fb.ivb - 6, 'changeup fades to the arm side and rides less than the fastball', `hb ${cbk.hb.toFixed(1)}, ivb ${cbk.ivb.toFixed(1)}`);
  const fs = P.aimPitch('fs', REL, 0, 0.8, 87), fsb = P.pitchBreak('fs', REL, fs.v0, fs.w0);
  ok(fsb.ivb < 8, 'splitter tumbles (little lift)', fsb.ivb.toFixed(1) + ' in');
  const c1 = carry(105, 28, 2200);
  ok(c1.ft >= 400 && c1.ft < 470, '105 mph at 28 deg carries roughly 400+ ft', c1.ft.toFixed(0) + ' ft, hang ' + c1.t.toFixed(1) + ' s');
  const c2 = carry(90, 28, 2200), c3 = carry(105, 50, 3000), c4 = carry(105, 10, 1200);
  ok(c2.ft < c1.ft - 50, 'less exit speed, less distance', `90 mph: ${c2.ft.toFixed(0)} ft`);
  ok(c3.ft < c1.ft && c4.ft < c1.ft, 'launch angle matters: 28 deg beats 50 and 10', `50: ${c3.ft.toFixed(0)}, 10: ${c4.ft.toFixed(0)}`);
  // fair and foul
  ok(isFairXZ(0, 10) && isFairXZ(-20, 20.5) && !isFairXZ(-20, 19) && !isFairXZ(5, -1), 'fair/foul territory against the lines');
  const land = (spray) => { const l = P.launch([0, 0.9, 0.7], 95 * MPH, 25 * Math.PI / 180, spray * Math.PI / 180, 2000, 0); const f = P.flyBall(l.p, l.v, l.w); return f.ev.find((e) => e.type === 'land' || e.type === 'hr' || e.type === 'stands'); };
  const fair = land(30), foul = land(55);
  ok(fair && isFairXZ(fair.x, fair.z), 'a ball hit 30 deg toward left lands fair', fair && fair.type);
  ok(foul && !isFairXZ(foul.x, foul.z), 'a ball hit 55 deg toward left is foul', foul && foul.type);
  const hr = (() => { const l = P.launch([0, 0.9, 0.7], 110 * MPH, 30 * Math.PI / 180, 0.05, 2400, 0); return P.flyBall(l.p, l.v, l.w); })();
  ok(hr.hr, '110 mph at 30 deg is a home run over the 400 ft fence');
  const wall = (() => { const l = P.launch([0, 0.9, 0.7], 101 * MPH, 17 * Math.PI / 180, 0.25, 1500, 0); return P.flyBall(l.p, l.v, l.w); })();
  ok(wall.ev.some((e) => e.type === 'wall' || e.type === 'land'), 'a line drive to the gap lands or caroms off the wall', wall.ev.map((e) => e.type).slice(0, 4).join(','));
  const rolled = wall.ev.find((e) => e.type === 'stop');
  ok(!rolled || Math.hypot(rolled.x, rolled.z) <= fenceDist(Math.atan2(rolled.x, rolled.z)) + 0.1, 'the ball stays inside the wall after a carom');
  // a pop-up straight up stays near the plate
  const pop = carry(80, 80, 3500); ok(pop.ft < 120, 'an 80 deg pop-up comes down in the infield', pop.ft.toFixed(0) + ' ft');
}

console.log('CPU vs CPU games');
{
  const tot = { R: 0, H: 0, HR: 0, SO: 0, BB: 0, PA: 0, AB: 0, E: 0, n: 0 };
  let crashes = 0, unfinished = 0, boxBad = 0;
  const N = +process.env.GAMES || 6;
  for (let s = 1; s <= N; s++) {
    let g;
    try {
      g = new Game({ away: s % 6, home: (s + 3) % 6, innings: 9, seed: 1000 + s * 17 });
      let n = 0; while (!g.over && n < 120 * 60 * 120) { g.step(DT); g.ev.length = 0; n++; }
      if (!g.over) unfinished++;
    } catch (e) { crashes++; console.log('    crash in game', s, e.stack); continue; }
    for (const sd of g.sides) {
      let r = 0, h = 0;
      for (const p of sd.hitters) { const b = sd.stats.get(p.id).bat; r += b.r; h += b.h; tot.HR += b.hr; tot.SO += b.so; tot.BB += b.bb; tot.PA += b.pa; tot.AB += b.ab; }
      const lineSum = sd.line.reduce((a, b) => a + b, 0);
      if (r !== sd.R || h !== sd.H || lineSum !== sd.R) { boxBad++; console.log('    box mismatch', sd.team.short, { r, R: sd.R, h, H: sd.H, lineSum }); }
      tot.R += sd.R; tot.H += sd.H; tot.E += sd.E;
    }
    const oppOuts = g.sides.map((sd) => [...sd.stats.values()].reduce((a, x) => a + x.pit.outs, 0));
    if (oppOuts[1] < 24 || oppOuts[0] < 24) { boxBad++; console.log('    too few outs recorded', oppOuts); }
    tot.n++;
    console.log(`    game ${s}: ${g.sides[0].team.short} ${g.sides[0].R}-${g.sides[1].R} ${g.sides[1].team.short}  H ${g.sides[0].H}-${g.sides[1].H}  E ${g.sides[0].E}-${g.sides[1].E}  ${g.inning} inn`);
  }
  const tg = tot.n * 2;
  ok(crashes === 0, 'every game runs without an exception');
  ok(unfinished === 0, 'every game reaches the end');
  ok(boxBad === 0, 'box scores add up (runs, hits, line score, outs)');
  const rpg = tot.R / tg, hpg = tot.H / tg, k = tot.SO / tot.PA, bb = tot.BB / tot.PA, avg = tot.H / tot.AB, hr = tot.HR / tg;
  ok(rpg > 1.5 && rpg < 7.5, 'plausible runs per team-game', rpg.toFixed(2));
  ok(hpg > 4.5 && hpg < 13, 'plausible hits per team-game', hpg.toFixed(2));
  ok(k > 0.12 && k < 0.32, 'plausible strikeout rate', (k * 100).toFixed(1) + '%');
  ok(bb > 0.015 && bb < 0.14, 'plausible walk rate', (bb * 100).toFixed(1) + '%');
  ok(avg > 0.18 && avg < 0.32, 'plausible batting average', avg.toFixed(3));
  ok(hr > 0.2 && hr < 3, 'plausible home runs per team-game', hr.toFixed(2));
  ok(tot.E / tg < 2, 'errors are rare', (tot.E / tg).toFixed(2) + ' per team-game');
}

// step until the human's side is at the plate with a pitch on the way (pitching for the human while they field)
function toHumanPitch(g, phase = 'pitch') {
  let n = 0;
  while (!g.over && n++ < 120 * 60 * 30 && !(g.phase === phase && g.humanBats())) {
    if (g.phase === 'pre' && g.humanFields() && !g.pending && g.phaseT > 1) g.humanPitch({ type: 'ff', tx: 0.1, ty: 0.8, power: 0.9, acc: 0 });
    g.step(DT); g.ev.length = 0;
  }
  return !g.over;
}
// drive one human-batted pitch: aim offset (m, ball centre minus aim), timing offset (s, + late), optional check
function humanAB(g, { dy = 0.03, dt = 0, check = false, take = false }) {
  if (!toHumanPitch(g)) return {};
  const Pt = g.pitch;
  g.setAim(Pt.cross.x, Pt.cross.y - dy);
  while (g.pitchT < Pt.tContact - SWING_T + dt) g.step(DT);
  if (!take) { g.swing(); if (check) { g.step(DT); g.step(DT); g.step(DT); g.release(); } }
  let res = null, n = 0;
  while (n++ < 3000) { g.step(DT); for (const e of g.ev) { if (e.type === 'contact') res = { contact: true, ev: e.ev / MPH }; if (e.type === 'pitchResult' && !res) res = { contact: false, call: e.call, strike: g.pitch.strike }; } g.ev.length = 0; if (res) break; }
  // let the play finish
  let m = 0; while (g.phase !== 'pre' && !g.over && m++ < 120 * 40) { g.step(DT); g.ev.length = 0; }
  return res || {};
}

console.log('batting input');
{
  const g = new Game({ away: 0, home: 1, innings: 9, human: [true, false], difficulty: 'normal', seed: 4242 });
  let contact = 0, evs = [];
  for (let i = 0; i < 25; i++) { const r = humanAB(g, { dy: 0.035, dt: -0.004 }); if (r.contact) { contact++; evs.push(r.ev); } if (g.over) break; }
  const avgEv = evs.reduce((a, b) => a + b, 0) / Math.max(1, evs.length);
  ok(contact >= 20, 'well-timed, well-aimed swings make contact', `${contact}/25`);
  ok(avgEv > 85, 'well-timed swings hit the ball hard', avgEv.toFixed(1) + ' mph average exit velocity');
  const g2 = new Game({ away: 0, home: 1, innings: 9, human: [true, false], difficulty: 'normal', seed: 99 });
  let late = 0; for (let i = 0; i < 10; i++) { const r = humanAB(g2, { dt: 0.16 }); if (!r.contact) late++; if (g2.over) break; }
  ok(late === 10, 'a swing 0.16 s late never connects', `${late}/10 missed`);
  const g3 = new Game({ away: 0, home: 1, innings: 9, human: [true, false], difficulty: 'normal', seed: 7 });
  let checked = 0, mistakes = 0;
  for (let i = 0; i < 12; i++) { const r = humanAB(g3, { check: true, dt: -0.05 }); if (!r.contact) { if (r.call === 'ball' || r.call === 'strike_c' || r.call === 'hbp') { checked++; if ((r.call === 'ball') === r.strike) mistakes++; } } }
  ok(checked >= 10, 'a check swing released at once is a take (called by the zone)', `${checked}/12`);
  ok(mistakes === 0, 'checked swings are called on the zone, not as swings');
  const g4 = new Game({ away: 0, home: 1, innings: 9, human: [true, false], difficulty: 'normal', seed: 11 });
  let calls = 0, right = 0; for (let i = 0; i < 15; i++) { const r = humanAB(g4, { take: true }); if (r.call) { calls++; if ((r.call === 'strike_c') === r.strike || r.call === 'hbp') right++; } }
  ok(calls >= 14 && right === calls, 'takes are called balls and strikes by the zone', `${right}/${calls}`);
  // bunts: a squared-around hitter puts the ball in play softly
  const g5 = new Game({ away: 0, home: 1, innings: 9, human: [true, false], difficulty: 'normal', seed: 5 });
  let bunts = 0, soft = 0;
  for (let i = 0; i < 10; i++) {
    if (!toHumanPitch(g5, 'pre')) break;
    g5.setBunt(true); let n = 0; while (g5.phase !== 'pitch' && n++ < 2000) { g5.step(DT); g5.ev.length = 0; }
    g5.setAim(g5.pitch.cross.x, g5.pitch.cross.y);
    let r = null; n = 0; while (n++ < 2000 && !r) { g5.step(DT); for (const e of g5.ev) { if (e.type === 'contact') { r = e; } if (e.type === 'pitchResult') r = r || { miss: true }; } g5.ev.length = 0; }
    if (r && r.bunt) { bunts++; if (r.ev / MPH < 40) soft++; }
    g5.setBunt(false); n = 0; while (g5.phase !== 'pre' && !g5.over && n++ < 120 * 40) { g5.step(DT); g5.ev.length = 0; }
  }
  ok(bunts >= 6 && soft === bunts, 'bunts go in play softly', `${bunts}/10 bunted, all under 40 mph`);
}

console.log('fielding input');
{
  // the human fields; find batted balls and steer the controlled fielder; throw to first on grounders
  const g = new Game({ away: 0, home: 1, innings: 9, human: [false, true], difficulty: 'normal', seed: 2024 });
  let steered = 0, moved = 0, throws = 0, humanThrowOuts = 0, plays = 0, n = 0;
  while (!g.over && plays < 40 && n++ < 120 * 60 * 40) {
    if (g.phase === 'pre' && !g.pending && g.phaseT > 1) g.humanPitch({ type: 'ff', tx: (n % 7 - 3) * 0.05, ty: 0.75, power: 0.9, acc: 0 });
    if (g.phase === 'play' && g.control && g.ball.mode === 'batted') {
      const f = g.control, tgt = f.ic ? f.ic.p : g.ball.p;
      const dx = tgt[0] - f.x, dz = tgt[2] - f.z, d = Math.hypot(dx, dz);
      const x0 = f.x, z0 = f.z;
      g.stickInput(d > 0.3 ? dx / d : 0, d > 0.3 ? dz / d : 0);
      g.step(DT);
      if (d > 1) { steered++; const dd = Math.hypot(tgt[0] - f.x, tgt[2] - f.z); if (dd < d) moved++; }
    } else {
      if (g.phase === 'play' && g.ball.mode === 'held' && g.ball.holder && g.ball.holder.hold > 0.1 && !g._thrownThisPlay && g.batterRunner && !g.batterRunner.out && g.batterRunner.base === 0) { g.throwTo(1); g._thrownThisPlay = true; }
      g.step(DT);
    }
    for (const e of g.ev) {
      if (e.type === 'contact') { plays++; g._thrownThisPlay = false; }
      if (e.type === 'throw' && e.base === 1 && g._thrownThisPlay) throws++;
      if (e.type === 'out' && e.base === 1 && g._thrownThisPlay) humanThrowOuts++;
    }
    g.ev.length = 0;
  }
  ok(plays >= 20, 'the human fielding side sees balls in play', plays + ' balls in play');
  ok(steered > 50 && moved / steered > 0.9, 'the controlled fielder runs where the stick points', `${moved}/${steered} steps closed the distance`);
  ok(throws >= 3, 'throwTo(1) makes the fielder with the ball throw to first', throws + ' throws');
  ok(humanThrowOuts >= 1, 'human throws to first record outs', humanThrowOuts + ' outs');
  // diving: a dive extends the reach
  const g2 = new Game({ away: 0, home: 1, innings: 9, human: [false, true], seed: 3 });
  let dives = 0; n = 0;
  while (n++ < 120 * 60 * 20 && dives < 1) {
    if (g2.phase === 'pre' && !g2.pending && g2.phaseT > 1) g2.humanPitch({ type: 'ff', tx: 0, ty: 0.75, power: 0.9, acc: 0 });
    if (g2.phase === 'play' && g2.control && g2.ball.mode === 'batted' && g2.play.t > 0.2) { g2.touchedStick = true; g2.fieldAction('dive'); if (g2.control.action === 'dive') dives++; }
    g2.step(DT); g2.ev.length = 0;
  }
  ok(dives >= 1, 'the dive button makes the controlled fielder dive');
}

console.log('modes');
{
  const d = new Game({ away: 2, home: 3, mode: 'derby', human: [true, false], seed: 8 });
  let n = 0; while (!d.over && n++ < 120 * 60 * 30) { if (d.phase === 'pitch' && d.bat.swingAt == null && d.pitchT >= d.pitch.tContact - SWING_T - 0.02) { d.setAim(d.pitch.cross.x, d.pitch.cross.y - 0.045); d.swing(); } d.step(DT); d.ev.length = 0; }
  ok(d.over && d.derby.outs === d.derby.maxOuts, 'a home run derby ends after ten outs', `${d.derby.hr} HR, longest ${(d.derby.longest / FT).toFixed(0)} ft`);
  ok(d.derby.hr >= 3, 'well-struck pulled swings in the derby leave the park', d.derby.hr + ' home runs');
  const u = new Game({ away: 2, home: 3, mode: 'duel', human: [false, true], seed: 9 });
  n = 0; while (!u.over && n++ < 120 * 60 * 60) { if (u.phase === 'pre' && !u.pending && u.phaseT > 1) u.humanPitch({ type: n % 3 ? 'ff' : u.pitcherOf(1).rep[1], tx: (n % 5 - 2) * 0.08, ty: 0.7, power: 0.95, acc: 0 }); u.step(DT); u.ev.length = 0; }
  ok(u.over && u.inning === 3 && u.half === 0, 'a pitching duel ends after three innings in the field', `${u.duel.runs} runs, ${u.duel.k} K`);
  const two = new Game({ away: 0, home: 1, innings: 1, human: [true, true], seed: 10 });
  ok(two.humanBats() && two.humanFields(), 'two players on one device: both sides human');
}

console.log('motion capture');
{
  const fsm = await import('fs');
  const M = await import('../js/mocap.js');
  const { releasePoint } = await import('../js/game.js');
  const THREE = await import('../lib/three.module.min.js');
  for (const n of ['pitch', 'swing']) M.setClip(n, JSON.parse(fsm.readFileSync(new URL('../assets/anim/' + n + '.json', import.meta.url), 'utf8')));
  const P = M.CLIP.pitch, S = M.CLIP.swing;
  const size = ['pitch', 'swing'].map((n) => fsm.statSync(new URL('../assets/anim/' + n + '.json', import.meta.url)).size);
  ok(P.n > 100 && S.n > 60 && size[0] + size[1] < 80000, 'mocap clips load and stay small', `${P.n} + ${S.n} frames, ${(size[0] / 1024).toFixed(1)} + ${(size[1] / 1024).toFixed(1)} KB`);
  // the ball in the hand meets the simulation's release point at the release instant, both hands, several builds
  const H = (lefty) => { return (W, Pp) => M.ballInHand(W, Pp, lefty); };
  let worst = 0;
  for (const throws of ['R', 'L']) for (const height of [1.84, 1.9, 1.95]) for (const dur of [1.25, 0.85]) {
    const sc = height / 1.85, gy = 0.249, rel = releasePoint(throws);
    const target = [-(rel[0]) / sc, (rel[1] - gy) / sc, (18.0 - rel[2]) / sc]; // model space of a pitcher at (0, 18) facing home
    // the mound under this pitcher, in his model space (same profile as the renderer's)
    const mY = (x, z) => { const d = Math.hypot(x, z - 18.44) / 2.74; return d < 1 ? 0.254 * (1 - Math.pow(d, 2.2)) : 0; };
    const ground = (x, z) => (mY(-x * sc, 18.0 - z * sc) - gy) / sc;
    const p = M.pitchPose('windup', dur, { dur, lefty: throws === 'L', id: 'test' + throws + height, target, ground });
    const { W, P: Pp } = M.fk(p); const b = M.ballInHand(W, Pp, throws === 'L');
    worst = Math.max(worst, b.distanceTo(new THREE.Vector3(...target)) * sc);
  }
  ok(worst < 0.03, 'the pitcher\'s hand is on the release point when the ball is released', `worst miss ${(worst * 100).toFixed(1)} cm`);
  // the stride lands toward the plate, and the planted feet neither slide nor sink in the clip
  let sink = 0, slide = 0;
  for (const C of [P, S]) for (const s of ['L', 'R']) for (const [a, b] of C.contacts[s]) {
    let first = null;
    for (let f = a; f <= b; f++) {
      const p = M.makePose(); // raw clip frame
      const i0 = f * C.nb * 4; C.map.forEach((j, i) => p.q[i].set(C.Q[i0 + j * 4], C.Q[i0 + j * 4 + 1], C.Q[i0 + j * 4 + 2], C.Q[i0 + j * 4 + 3])); p.root.set(C.R[f * 3], C.R[f * 3 + 1], C.R[f * 3 + 2]);
      const { W, P: Pp } = M.fk(p); const k = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'uaL', 'faL', 'hdL', 'shR', 'uaR', 'faR', 'hdR', 'thL', 'snL', 'ftL', 'thR', 'snR', 'ftR'].indexOf('ft' + s);
      const pt = (z) => new THREE.Vector3(0, -0.059, z).applyQuaternion(W[k]).add(Pp[k]);
      const ball = pt(0.13), low = Math.min(pt(-0.09).y, ball.y, pt(0.19).y);
      sink = Math.max(sink, -low);
      if (f > a + 4 && f < b - 4) { if (!first) first = ball; slide = Math.max(slide, Math.hypot(ball.x - first.x, ball.z - first.z)); }
    }
  }
  ok(sink < 0.01 && slide < 0.03, 'planted feet stay on the floor without sliding', `deepest ${(sink * 100).toFixed(1)} cm, slide ${(slide * 100).toFixed(1)} cm`);
  const pl = P.contacts.L.find(([a]) => a > P.ev.lift); const fr = pl[0], i0 = fr * 3;
  ok(pl && P.R[i0 + 2] > 0.6 && Math.abs(P.R[i0]) < 0.4, 'the pitcher strides toward home plate', `hips at (${P.R[i0].toFixed(2)}, ${P.R[i0 + 2].toFixed(2)}) at touch-down`);
  // the swing: the bat's sweet spot reaches the aimed point at contact; left-handed swings are exact mirrors
  let miss = 0;
  for (const aim of [[0.36, 0.55, 0.85], [0.36, 1.05, 0.6], [0.36, 0.8, 1.0]]) {
    const p = M.swingPose('swing', 0.15, { aim }); const H0 = new THREE.Vector3(...p.bat.H), D0 = new THREE.Vector3(...p.bat.D);
    // closest point of the bat's axis to the aim, and how far along the bat it is
    const A = new THREE.Vector3(...aim), t = A.clone().sub(H0).dot(D0), d = H0.clone().addScaledVector(D0, t).distanceTo(A);
    miss = Math.max(miss, d + Math.max(0, Math.abs(t - M.SWEET) - 0.15));
  }
  ok(miss < 0.03, 'the swing brings the barrel onto the aimed contact point', `worst ${(miss * 100).toFixed(1)} cm`);
  const r = M.swingPose('swing', 0.1, { aim: [0.36, 0.8, 0.8] }), l = M.swingPose('swing', 0.1, { aim: [-0.36, 0.8, 0.8], lefty: true });
  const mq = r.q.every((q, i) => { const m = l.q[[0, 1, 2, 3, 4, 9, 10, 11, 12, 5, 6, 7, 8, 16, 17, 18, 13, 14, 15][i]]; return Math.abs(q.x - m.x) + Math.abs(q.y + m.y) + Math.abs(q.z + m.z) + Math.abs(q.w - m.w) < 1e-4; });
  ok(mq && Math.abs(r.root.x + l.root.x) < 1e-6, 'left-handed motions mirror the right-handed ones');
}

console.log('build');
ok(stamped(), 'index.html stamp matches every module and asset hash (run node tools/stamp.mjs)');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
