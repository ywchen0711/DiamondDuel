// Baseball flight: gravity, drag and Magnus lift, after Alan Nathan's published models ("The Physics of Baseball" pages,
// "Determining the 3D spin axis", Sawicki-Hubbard-Stronge lift). Pure functions on plain arrays so the tests run it in node.
//   a = g  -  K Cd |v| v  +  K CL |v|^2 (w_hat x v_hat),   K = rho A / (2 m),   CL = f(S),  S = r |w| / |v|
// Spin decays with a 25 s time constant. A batted ball bounces off grass and dirt with surface-dependent restitution and
// friction, rolls with rolling resistance, caroms off the outfield wall and is judged fair or foul against the lines.
import { BALL_R, fenceDist, wallHeight, inStands, surfaceAt, POLE_H, MPH, PLATE_FRONT } from './field.js';

export const G = 9.80665;
const RHO = 1.19, MASS = 0.1449, AREA = Math.PI * BALL_R * BALL_R;
const K = RHO * AREA / (2 * MASS);
export const CD = 0.3008;
export const RPM = Math.PI / 30;
// Nathan's trajectory-calculator fits: CL = 1.12 S / (0.583 + 2.333 S), Cd = 0.3008 + 0.0292 * (spin in 1000s of rpm).
export function liftCoef(S) { return 1.12 * S / (0.583 + 2.333 * S); }
export function dragCoef(ws) { return CD + 0.0292 * (ws / RPM / 1000); }

export function accel(p, v, w, out) {
  const sp = Math.hypot(v[0], v[1], v[2]) || 1e-9;
  const ws = Math.hypot(w[0], w[1], w[2]), cd = dragCoef(ws);
  let ax = -K * cd * sp * v[0], ay = -G - K * cd * sp * v[1], az = -K * cd * sp * v[2];
  if (ws > 1e-3) {
    const cl = liftCoef(BALL_R * ws / sp), f = K * cl * sp * sp / (ws * sp); // |w x v| normalised by |w||v|
    ax += f * (w[1] * v[2] - w[2] * v[1]);
    ay += f * (w[2] * v[0] - w[0] * v[2]);
    az += f * (w[0] * v[1] - w[1] * v[0]);
  }
  out[0] = ax; out[1] = ay; out[2] = az;
  return out;
}

// One RK4 step of position and velocity (spin decays exponentially and is held constant within the step).
const k1 = [0, 0, 0], k2 = [0, 0, 0], k3 = [0, 0, 0], k4 = [0, 0, 0], tp = [0, 0, 0], tv = [0, 0, 0];
export function rk4(b, dt) {
  const { p, v, w } = b;
  accel(p, v, w, k1);
  for (let i = 0; i < 3; i++) { tp[i] = p[i] + v[i] * dt / 2; tv[i] = v[i] + k1[i] * dt / 2; }
  accel(tp, tv, w, k2);
  const v2 = [tv[0], tv[1], tv[2]];
  for (let i = 0; i < 3; i++) { tp[i] = p[i] + v2[i] * dt / 2; tv[i] = v[i] + k2[i] * dt / 2; }
  accel(tp, tv, w, k3);
  const v3 = [tv[0], tv[1], tv[2]];
  for (let i = 0; i < 3; i++) { tp[i] = p[i] + v3[i] * dt; tv[i] = v[i] + k3[i] * dt; }
  accel(tp, tv, w, k4);
  const v4 = [tv[0], tv[1], tv[2]];
  for (let i = 0; i < 3; i++) {
    p[i] += dt / 6 * (v[i] + 2 * v2[i] + 2 * v3[i] + v4[i]);
    v[i] += dt / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  }
  const d = Math.exp(-dt / 25); w[0] *= d; w[1] *= d; w[2] *= d;
}

// ---------------------------------------------------------------------------------------------------------- pitches
// Movement direction is a clock face seen from the catcher: 12 = up (ride), 9 = toward third base (a right-hander's arm
// side), 3 = toward first base. eff = spin efficiency (the share of spin that makes Magnus force; the rest is gyro).
export const PITCHES = {
  ff: { zh: '四縫線速球', en: '4-Seam Fastball', short: 'FF', mph: 95, rpm: 2350, clock: 11.25, eff: 0.92, color: '#ff5050' },
  si: { zh: '伸卡球', en: 'Sinker', short: 'SI', mph: 93, rpm: 2150, clock: 9.6, eff: 0.88, color: '#ff9a3c' },
  cu: { zh: '曲球', en: 'Curveball', short: 'CU', mph: 79, rpm: 2650, clock: 5.0, eff: 0.82, color: '#5aa0ff' },
  sl: { zh: '滑球', en: 'Slider', short: 'SL', mph: 86, rpm: 2450, clock: 3.4, eff: 0.42, color: '#b070ff' },
  ch: { zh: '變速球', en: 'Changeup', short: 'CH', mph: 86, rpm: 1750, clock: 9.7, eff: 0.88, color: '#3ed18a' },
  fs: { zh: '指叉球', en: 'Splitter', short: 'FS', mph: 87, rpm: 1250, clock: 10.6, eff: 0.55, color: '#ffd23c' },
};
export const PITCH_KEYS = Object.keys(PITCHES);

// Spin vector (rad/s) for a pitch moving along v, so that the Magnus force points along the clock direction.
export function pitchSpin(type, v, hand = 'R', rpmScale = 1) {
  const P = PITCHES[type];
  const a = P.clock / 12 * 2 * Math.PI; // 12 -> up, 9 -> catcher's left (+x for a right-hander's arm side)
  let mx = -Math.sin(a), my = Math.cos(a); // clock 3 -> -x (first base), 9 -> +x
  if (hand === 'L') mx = -mx;
  const sp = Math.hypot(v[0], v[1], v[2]); const vh = [v[0] / sp, v[1] / sp, v[2] / sp];
  // the movement direction in the plane perpendicular to v
  let m = [mx, my, 0]; const d = m[0] * vh[0] + m[1] * vh[1] + m[2] * vh[2];
  m = [m[0] - d * vh[0], m[1] - d * vh[1], m[2] - d * vh[2]]; const ml = Math.hypot(...m); m = m.map((c) => c / ml);
  // w_active = v_hat x m  so that w x v points along m
  const wa = [vh[1] * m[2] - vh[2] * m[1], vh[2] * m[0] - vh[0] * m[2], vh[0] * m[1] - vh[1] * m[0]];
  const W = P.rpm * rpmScale * RPM, e = P.eff, g = Math.sqrt(Math.max(0, 1 - e * e));
  // gyro spin points along the direction of travel (a right-hander's slider spins like a bullet)
  return [W * (e * wa[0] + g * vh[0]), W * (e * wa[1] + g * vh[1]), W * (e * wa[2] + g * vh[2])];
}

// Fly a pitch from release until it passes the front of the plate (or hits the dirt). Returns the samples and the crossing.
export function flyPitch(p0, v0, w0, dt = 1 / 400) {
  const b = { p: p0.slice(), v: v0.slice(), w: w0.slice() };
  const pts = [{ t: 0, p: b.p.slice() }]; let t = 0, cross = null, bounced = false;
  while (t < 2) {
    const prevZ = b.p[2], prevP = b.p.slice();
    rk4(b, dt); t += dt;
    if (b.p[1] < BALL_R && b.v[1] < 0) { b.p[1] = BALL_R; b.v[1] = -b.v[1] * 0.4; b.v[0] *= 0.7; b.v[2] *= 0.7; bounced = true; }
    pts.push({ t, p: b.p.slice() });
    if (!cross && prevZ > PLATE_FRONT && b.p[2] <= PLATE_FRONT) {
      const f = (prevZ - PLATE_FRONT) / (prevZ - b.p[2]);
      cross = { t: t - dt + f * dt, x: prevP[0] + (b.p[0] - prevP[0]) * f, y: prevP[1] + (b.p[1] - prevP[1]) * f, v: b.v.slice(), bounced };
    }
    if (b.p[2] < -1.5) break;
  }
  return { pts, cross };
}

// Find the release velocity (given speed and spin) that sends a pitch through (tx, ty) at the front of the plate.
export function aimPitch(type, release, tx, ty, mph, hand = 'R', rpmScale = 1) {
  const speed = mph * MPH;
  let yaw = Math.atan2(tx - release[0], release[2] - PLATE_FRONT), pitch = Math.atan2(ty - release[1], release[2] - PLATE_FRONT);
  let v0, w0, res;
  for (let it = 0; it < 6; it++) {
    v0 = [Math.sin(yaw) * Math.cos(pitch) * speed, Math.sin(pitch) * speed, -Math.cos(yaw) * Math.cos(pitch) * speed];
    w0 = pitchSpin(type, v0, hand, rpmScale);
    res = flyPitch(release, v0, w0, 1 / 300);
    if (!res.cross) break;
    const L = release[2] - PLATE_FRONT;
    const ex = tx - res.cross.x, ey = ty - res.cross.y;
    if (Math.abs(ex) < 0.002 && Math.abs(ey) < 0.002) break;
    yaw += Math.atan2(ex, L) * 0.95; pitch += Math.atan2(ey, L) * 1.0;
  }
  return { v0, w0 };
}

// Statcast-style movement numbers for a pitch: induced vertical break and horizontal break (inches), compared with a
// spinless ball thrown the same way, measured where each crosses the plate.
export function pitchBreak(type, release, v0, w0) {
  const a = flyPitch(release, v0, w0).cross, b = flyPitch(release, v0, [0, 0, 0]).cross;
  return { ivb: (a.y - b.y) / 0.0254, hb: (a.x - b.x) / 0.0254, t: a.t, cross: a, gravityOnly: b };
}

// ----------------------------------------------------------------------------------------------------- batted balls
const SURF = { grass: { e: 0.42, mu: 0.42, roll: 2.6 }, dirt: { e: 0.5, mu: 0.33, roll: 1.9 }, track: { e: 0.46, mu: 0.4, roll: 2.4 } };

// The complete path of a batted ball until it stops, leaves the park or lands in the stands. Samples every dt.
// events: land (first touchdown, with x z), bounce, wall, hr, pole, stands, stop.
export function flyBall(p0, v0, w0, { dt = 1 / 120, maxT = 14 } = {}) {
  const b = { p: p0.slice(), v: v0.slice(), w: w0.slice() };
  const pts = [{ t: 0, p: b.p.slice() }], ev = [];
  let t = 0, rolling = false, landed = false, apex = b.p[1], hr = false, dead = false;
  const sub = 4, h = dt / sub;
  while (t < maxT && !dead) {
    for (let s = 0; s < sub && !dead; s++) {
      const prev = b.p.slice();
      if (rolling) {
        const surf = SURF[surfaceAt(b.p[0], b.p[2])];
        const sp = Math.hypot(b.v[0], b.v[2]);
        const ns = Math.max(0, sp - surf.roll * h);
        if (ns <= 0.04) { b.v[0] = b.v[2] = 0; ev.push({ type: 'stop', t: t + h, x: b.p[0], z: b.p[2] }); dead = true; }
        else { b.v[0] *= ns / sp; b.v[2] *= ns / sp; }
        b.p[0] += b.v[0] * h; b.p[2] += b.v[2] * h; b.p[1] = BALL_R; b.v[1] = 0;
      } else {
        rk4(b, h);
        apex = Math.max(apex, b.p[1]);
        if (b.p[1] < BALL_R) {
          b.p[1] = BALL_R;
          const surf = SURF[surfaceAt(b.p[0], b.p[2])], vy = -b.v[1];
          if (!landed) { landed = true; ev.push({ type: 'land', t: t + h, x: b.p[0], z: b.p[2], vy }); }
          else ev.push({ type: 'bounce', t: t + h, x: b.p[0], z: b.p[2], vy });
          b.v[1] = vy * surf.e;
          // friction on impact reduces horizontal speed by mu * (1+e) * vy, at most down to rolling (5/7 of the speed)
          const hs = Math.hypot(b.v[0], b.v[2]);
          if (hs > 1e-6) { const nh = Math.max(hs * 5 / 7, hs - surf.mu * (1 + surf.e) * vy); b.v[0] *= nh / hs; b.v[2] *= nh / hs; }
          b.w = b.w.map((c) => c * 0.4);
          if (b.v[1] < 1.0) { rolling = true; b.v[1] = 0; }
        }
      }
      // the outfield wall and the foul poles
      const r = Math.hypot(b.p[0], b.p[2]), phi = Math.atan2(b.p[0], b.p[2]), fd = fenceDist(phi);
      if (r >= fd && Math.hypot(prev[0], prev[2]) < fenceDist(Math.atan2(prev[0], prev[2]))) {
        const fair = Math.abs(phi) <= Math.PI / 4;
        const nearPole = Math.abs(Math.abs(phi) - Math.PI / 4) * r < 0.25;
        if (nearPole && b.p[1] < POLE_H && b.p[1] > wallHeight(phi)) { ev.push({ type: 'pole', t: t + h, x: b.p[0], y: b.p[1], z: b.p[2] }); ev.push({ type: 'hr', t: t + h, x: b.p[0], y: b.p[1], z: b.p[2] }); hr = true; dead = true; break; }
        if (fair && b.p[1] > wallHeight(phi) && landed) { ev.push({ type: 'grd', t: t + h, x: b.p[0], y: b.p[1], z: b.p[2] }); dead = true; break; } // bounced over: ground-rule double
        if (fair && b.p[1] > wallHeight(phi)) { ev.push({ type: 'hr', t: t + h, x: b.p[0], y: b.p[1], z: b.p[2] }); hr = true; }
        else if (fair) {
          // off the wall: reverse the radial part of the velocity, keep some of the rest
          const nx = b.p[0] / r, nz = b.p[2] / r, vr = b.v[0] * nx + b.v[2] * nz;
          if (vr > 0) { b.v[0] -= (1 + 0.32) * vr * nx; b.v[2] -= (1 + 0.32) * vr * nz; b.v[0] *= 0.8; b.v[2] *= 0.8; b.v[1] *= 0.8; }
          b.p[0] = nx * (fd - 0.05); b.p[2] = nz * (fd - 0.05);
          ev.push({ type: 'wall', t: t + h, x: b.p[0], y: b.p[1], z: b.p[2] });
        }
      }
      if (hr && b.p[1] < 1) { dead = true; }
      if (!hr && b.p[1] < 4 && inStands(b.p[0], b.p[2])) { ev.push({ type: 'stands', t: t + h, x: b.p[0], y: b.p[1], z: b.p[2] }); dead = true; }
    }
    t += dt;
    pts.push({ t, p: b.p.slice() });
  }
  if (!dead) ev.push({ type: 'stop', t, x: b.p[0], z: b.p[2] });
  return { pts, ev, apex, dt, hr };
}

// Interpolated position on a sampled path at time t.
export function pathAt(path, t) {
  const { pts, dt } = path;
  if (t <= 0) return pts[0].p.slice();
  const i = Math.min(pts.length - 2, Math.floor(t / dt));
  if (i < 0) return pts[0].p.slice();
  if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].p.slice();
  const a = pts[i], b = pts[i + 1], f = (t - a.t) / (b.t - a.t || 1);
  return [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f, a.p[2] + (b.p[2] - a.p[2]) * f];
}

// Launch a batted ball from exit speed (m/s), launch angle and spray (radians; spray + = toward left field) with
// backspin and sidespin in rpm (sidespin + curves the ball toward left field).
export function launch(p0, ev, la, spray, backRpm, sideRpm) {
  const v = [Math.sin(spray) * Math.cos(la) * ev, Math.sin(la) * ev, Math.cos(spray) * Math.cos(la) * ev];
  // backspin axis: horizontal, perpendicular to the direction of travel, so that w x v points up
  const hx = Math.sin(spray), hz = Math.cos(spray);
  const back = [-hz, 0, hx]; // (w x v) for w = back, v = forward horizontal -> up
  const W = backRpm * RPM, S = sideRpm * RPM;
  // sidespin about the vertical axis: w = +y spin pushes toward (y x v) = left of travel for a ball going out
  const w = [back[0] * W, S, back[2] * W];
  return { p: p0.slice(), v, w };
}
export const toFt = (m) => m / 0.3048;
