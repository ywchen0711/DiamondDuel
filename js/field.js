// The ballpark in numbers (metres). Pure data and geometry, shared by the simulation, the renderer and the tests.
// Axes: y is up, +z runs from home plate out to centre field, +x points to the third-base / left-field side, so a camera
// behind the plate looking out sees first base on its right. Home plate's back point is the origin.
export const FT = 0.3048;
export const MPH = 0.44704;
export const BASE = 27.432; // 90 ft
const H = BASE / Math.SQRT2;
export const BASES = [
  { x: 0, z: 0 }, // home
  { x: -H, z: H }, // first
  { x: 0, z: 2 * H }, // second
  { x: H, z: H }, // third
];
export const MOUND = { x: 0, z: 18.44, r: 2.74, h: 0.254 }; // rubber 60 ft 6 in, mound 18 ft across, 10 in high
export const PLATE_FRONT = 0.432; // the front edge of the plate (17 in): where pitches are judged
export const ZONE = { halfW: 0.2159, bot: 0.48, top: 1.06 }; // the plate's half width; knees to midpoint of a 1.85 m batter
export const BALL_R = 0.0366;
export const INFIELD_DIRT_R = 28.96; // 95 ft from the rubber
export const WALL_H = 3.0;
export const TRACK_W = 4.6; // warning track
export const POLE_H = 24;
export const BACKSTOP_Z = -18.3;

// The fence: 330 ft down the lines, 380 in the alleys, 400 to centre, smoothly between.
const FENCE = [[0, 400], [22.5, 380], [45, 330]];
export function fenceDist(phi) { // phi in radians from centre field, either sign
  const a = Math.min(45, Math.abs(phi) * 180 / Math.PI);
  for (let i = 0; i < FENCE.length - 1; i++) {
    const [a0, d0] = FENCE[i], [a1, d1] = FENCE[i + 1];
    if (a <= a1) { const t = (a - a0) / (a1 - a0), s = (1 - Math.cos(t * Math.PI)) / 2; return (d0 + (d1 - d0) * s) * FT; }
  }
  return 330 * FT;
}
export function wallHeight(phi) { const a = Math.abs(phi) * 180 / Math.PI; return a < 12 ? 3.6 : WALL_H; }
export const sprayOf = (x, z) => Math.atan2(x, z); // 0 = straight away, + = toward left field
export const isFairXZ = (x, z) => z >= -0.01 && Math.abs(x) <= z + 0.01;
export const distXZ = (x, z) => Math.hypot(x, z);

// Foul territory ends at the stands: ~17 m off the lines near the plate, ~5 m in the corners, and the backstop behind home.
export function inStands(x, z) {
  if (z < BACKSTOP_Z) return true;
  const r = Math.hypot(x, z), phi = Math.atan2(x, z);
  if (Math.abs(phi) <= Math.PI / 4 + 0.001) return r > fenceDist(phi) + 0.2;
  // perpendicular distance past the nearer foul line, and how far along it
  const s = Math.sign(x) || 1, along = (s * x + z) / Math.SQRT2, perp = (s * x - z) / Math.SQRT2;
  const lim = 17 - Math.max(0, Math.min(1, along / 95)) * 12;
  return perp > lim || along > fenceDist(Math.PI / 4) + 0.5;
}

export function surfaceAt(x, z) {
  const r = Math.hypot(x, z), phi = Math.atan2(x, z);
  if (Math.abs(phi) <= Math.PI / 4 + 0.02 && r > fenceDist(phi) - TRACK_W) return 'track';
  if (r < 4.0) return 'dirt'; // the home-plate circle
  if (Math.hypot(x - MOUND.x, z - MOUND.z) < MOUND.r) return 'dirt';
  const dm = Math.hypot(x - MOUND.x, z - MOUND.z);
  if (dm < INFIELD_DIRT_R && isFairXZ(x, z)) {
    // infield grass: the square inside the base paths, inset 0.9 m
    const u = (z - x) / Math.SQRT2, v = (z + x) / Math.SQRT2; // rotate 45 deg: bases become an axis-aligned square
    if (u > 0.9 && v > 0.9 && u < BASE - 0.9 && v < BASE - 0.9) return 'grass';
    return 'dirt';
  }
  for (const b of BASES.slice(1)) if (Math.hypot(x - b.x, z - b.z) < 2.9) return 'dirt';
  return 'grass';
}

// Fielders' standard depths (m). Index = scoring position number: 1 P, 2 C, 3 1B, 4 2B, 5 3B, 6 SS, 7 LF, 8 CF, 9 RF.
export const POS_NAMES = ['', 'P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
export const POS_ZH = ['', '投手', '捕手', '一壘手', '二壘手', '三壘手', '游擊手', '左外野手', '中外野手', '右外野手'];
const P = (dist, angDeg) => { const a = angDeg * Math.PI / 180; return { x: Math.sin(a) * dist, z: Math.cos(a) * dist }; };
export const DEFENSE = {
  1: { x: 0, z: 18.0 },
  2: { x: 0, z: -1.15 },
  3: P(30, -40),
  4: P(42, -15),
  5: P(30, 40),
  6: P(42, 15),
  7: P(88, 30),
  8: P(97, 0),
  9: P(88, -30),
};
