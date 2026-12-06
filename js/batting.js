// Bat meets ball. Contact quality comes from the timing error and from where the swing was aimed compared with where the
// ball really crossed. It follows the shape of Nathan's bat-ball collision model:
//   exit speed  = q * pitch speed + (1 + q) * bat speed     (q ~ 0.2 at the sweet spot, falling off the sweet spot)
//   launch angle grows with undercut: the further the ball is above the bat's centre line, the higher it goes,
//   backspin grows with undercut, early contact pulls the ball, late contact pushes it the other way.
import { clamp } from './util.js';
import { PLATE_FRONT } from './field.js';

export const SWING_T = 0.15; // seconds from starting the swing to the bat reaching the hitting zone
export const CONTACT_Z = PLATE_FRONT + 0.25; // where an on-time swing meets the ball (in front of the plate)
const RSUM = 0.07; // bat radius + ball radius

// Difficulty-dependent forgiveness for a human's aim: how much the cursor's vertical miss counts as real undercut, the
// half-width of the barrel zone, and the timing window.
export const BAT_ASSIST = {
  easy: { vScale: 0.33, half: 0.21, tWin: 0.105 },
  normal: { vScale: 0.45, half: 0.17, tWin: 0.088 },
  hard: { vScale: 0.58, half: 0.14, tWin: 0.075 },
  cpu: { vScale: 1, half: 0.17, tWin: 0.09 },
};

// Returns { kind: 'miss' | 'foultip' | 'inplay', ev, la, spray, back, side, quality } for a swing.
//   aim: {x, y} where the swing was aimed at the plate;  ball: {x, y} where the ball crossed;  dt: contact - arrival (s,
//   + is late);  vp: pitch speed at the plate (m/s);  bat: the hitter;  side: +1 right-handed hitter, -1 left
export function swingContact({ aim, ball, dt, vp, bat, side, assist, R, bunt = false }) {
  const A = assist;
  const dx = ball.x - aim.x, dy = ball.y - aim.y;
  if (bunt) {
    if (Math.abs(dx) > A.half * 1.4 || Math.abs(dy) > 0.16 || Math.abs(dt) > 0.25) return { kind: 'miss' };
    const u = clamp(dy / 0.16, -1, 1);
    const ev = 7 + R() * 7 - Math.abs(u) * 3;
    const la = -18 + u * 40 + R() * 8;
    const spray = clamp(aim.x * 140 + (R() - 0.5) * 24, -55, 55); // aiming toward a side pushes the bunt down that line
    return { kind: 'inplay', ev, la: la * Math.PI / 180, spray: spray * Math.PI / 180, back: u * 1200, side: 0, quality: 0.1, bunt: true };
  }
  if (Math.abs(dt) > A.tWin) return { kind: 'miss' };
  if (Math.abs(dx) > A.half) return { kind: 'miss' };
  let u = (dy * A.vScale) / RSUM + R.gauss() * 0.06;
  if (Math.abs(u) > 1.1) return { kind: 'miss' };
  if (Math.abs(u) > 0.82) return { kind: 'foultip' }; // tipped straight back
  u = clamp(u, -0.82, 0.82);
  const tq = 1 - Math.pow(Math.abs(dt) / A.tWin, 2) * 0.55; // timing quality
  const xq = 1 - Math.pow(Math.abs(dx) / A.half, 2) * 0.45; // off the end or in on the hands
  const q = 0.2 * xq;
  const vbat = (29 + bat.power * 0.07) * (0.86 + 0.14 * tq); // 30.5 .. 36 m/s at the sweet spot
  let ev = (q * vp + (1 + q) * vbat) * (1 - 0.6 * u * u) * (0.55 + 0.45 * tq) * (0.7 + 0.3 * xq);
  ev = Math.max(8, ev + R.gauss() * 1.2);
  const la = 9 + Math.asin(u) * 62 + R.gauss() * 3.5;
  // spray: early pulls, late goes the other way; a ball off the end of the bat drifts away from the pull side
  const pullDeg = 4 - dt * 1000 + (dx * side) * 35;
  const spray = side * (pullDeg + R.gauss() * 6);
  const back = clamp(500 + 3000 * u, -1800, 4200);
  const sideRpm = Math.sign(spray) * Math.min(1100, Math.abs(spray) * 22);
  const quality = clamp(tq * xq * (1 - Math.abs(u - 0.33)), 0, 1);
  return { kind: 'inplay', ev, la: la * Math.PI / 180, spray: spray * Math.PI / 180, back, side: sideRpm, quality };
}
