// CPU decisions at the plate and on the mound: pitch selection and location, plate discipline, swing timing and aim.
import { PITCHES } from './physics.js';
import { ZONE, BALL_R } from './field.js';
import { SWING_T } from './batting.js';
import { clamp } from './util.js';

export const DIFF = {
  easy: { cpuBat: -12, cpuPitch: -12, cpuField: -10 },
  normal: { cpuBat: 0, cpuPitch: 0, cpuField: 0 },
  hard: { cpuBat: 9, cpuPitch: 9, cpuField: 8 },
};

export function inZone(x, y, top = ZONE.top, bot = ZONE.bot) {
  return Math.abs(x) <= ZONE.halfW + BALL_R && y >= bot - BALL_R && y <= top + BALL_R;
}

// Pitch type and target for a CPU pitcher, by count and repertoire.
export function choosePitch(R, pitcher, balls, strikes, batterSide) {
  const rep = pitcher.rep;
  const w = rep.map((t) => {
    let v = t === 'ff' ? 1.4 : t === 'si' ? 1.0 : 0.8;
    if (strikes === 2 && t !== 'ff' && t !== 'si') v *= 1.7;
    if (balls >= 3 && (t === 'ff' || t === 'si')) v *= 2.2;
    if (balls === 0 && strikes === 0 && t === 'ff') v *= 1.2;
    return v;
  });
  let s = w.reduce((a, b) => a + b, 0) * R(), type = rep[0];
  for (let i = 0; i < rep.length; i++) { s -= w[i]; if (s <= 0) { type = rep[i]; break; } }
  const breaking = type === 'cu' || type === 'sl' || type === 'fs' || type === 'ch';
  // aim: the edges of the zone, a chase pitch when ahead, the heart of the plate when behind
  let tx, ty;
  const chase = strikes === 2 && balls < 3 ? 0.45 : strikes === 1 && balls < 2 ? 0.25 : balls < 2 ? 0.12 : 0.04;
  if (R() < chase) {
    ty = breaking ? 0.28 + R() * 0.12 : (R() < 0.5 ? 1.22 : 0.36);
    tx = (R() < 0.5 ? -1 : 1) * (0.2 + R() * 0.16);
  } else if (balls >= 3) {
    tx = (R() - 0.5) * 0.26; ty = 0.62 + R() * 0.3;
  } else {
    tx = (R() < 0.5 ? -1 : 1) * (0.08 + R() * 0.2); ty = breaking ? 0.45 + R() * 0.32 : 0.55 + R() * 0.45;
  }
  return { type, tx, ty };
}

// Pitch speed, spin scale and execution error for a pitcher with this much fatigue (0 fresh, 1 = spent).
export function pitchExec(pitcher, type, fatigue, bonus = 0) {
  const P = PITCHES[type];
  const mph = (type === 'ff' ? pitcher.velo : P.mph + (pitcher.velo - 94) * 0.8) - fatigue * 2.5;
  const sigma = (0.1 + (100 - clamp(pitcher.control + bonus, 20, 100)) * 0.0013) * (1 + fatigue * 0.8);
  const rpmScale = 0.9 + clamp(pitcher.stuff + bonus, 20, 100) * 0.002;
  return { mph, sigma, rpmScale };
}

// What a CPU hitter sees and does. Returns null (take) or { swingAt, aim, bunt }.
export function batterDecision(R, g, batter, pitch, bonus = 0) {
  const { balls, strikes, outs } = g;
  const eye = clamp(batter.eye + bonus, 15, 99), con = clamp(batter.contact + bonus, 15, 99);
  const pit = g.pitcherOf(g.fieldIdx);
  const breaking = pitch.type !== 'ff' && pitch.type !== 'si';
  // recognition noise
  const sig = 0.045 + (100 - eye) * 0.0011 + (breaking ? 0.035 : 0.01) + (pit.stuff - 60) * 0.0006;
  const px = pitch.cross.x + R.gauss() * sig, py = pitch.cross.y + R.gauss() * sig;
  const zoneP = inZone(px, py, g.zoneTop, g.zoneBot);
  // sacrifice bunt: a weak hitter, nobody out, a runner on first or second
  if (outs === 0 && strikes < 2 && (g.bases[0] || g.bases[1]) && !g.bases[2] && batter.power < 52 && g.mode === 'game' && R() < 0.22) {
    return { swingAt: 0.05, aim: { x: px, y: py }, bunt: true };
  }
  let p;
  if (zoneP) p = 0.8 + (strikes === 2 ? 0.12 : 0) - (balls === 3 && strikes === 0 ? 0.45 : 0);
  else {
    const off = Math.max(Math.abs(px) - ZONE.halfW, g.zoneBot - py, py - g.zoneTop, 0);
    p = Math.max(0, 0.5 - eye * 0.0035) * Math.max(0, 1 - off / 0.28) + (strikes === 2 ? 0.1 : 0);
    if (balls === 3) p *= 0.5;
  }
  if (g.mode === 'derby') p = zoneP ? 0.85 : 0.15;
  if (R() > p) return null;
  const sigT = 0.02 + (100 - con) * 0.00035 + (breaking ? 0.008 : 0);
  const bias = breaking ? -0.012 * (1.2 - con / 100) : 0.004;
  const dt = bias + R.gauss() * sigT;
  // the swing tracks the ball better than the first read of it: aim error is smaller than the recognition noise
  const stuff = (pit.stuff - 60) * 0.0004;
  const ay = pitch.cross.y - 0.004 + R.gauss() * (0.036 + (100 - con) * 0.00035 + (breaking ? 0.02 : 0) + stuff);
  const ax = pitch.cross.x + R.gauss() * (0.05 + (100 - con) * 0.0006 + (breaking ? 0.025 : 0));
  return { swingAt: pitch.tContact - SWING_T + dt, aim: { x: ax, y: ay }, bunt: false };
}
