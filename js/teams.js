// Six invented clubs of an invented island league, with invented players. No real team, city, logo or player is used.
import { rng } from './util.js';

export const TEAMS = [
  { id: 'whl', zh: '嵐灣鯨浪', en: 'Lanwan Breakers', short: 'LWB', zhs: '鯨浪', c1: '#1b4f8f', c2: '#f2c14e', cap: '#14365f', pants: '#eef1f5', skinSeed: 1 },
  { id: 'rhn', zh: '赤嶼熔犀', en: 'Redisle Magma', short: 'RIM', zhs: '熔犀', c1: '#c4381f', c2: '#1d1d1f', cap: '#1d1d1f', pants: '#f3efe8', skinSeed: 2 },
  { id: 'cat', zh: '雷谷石虎', en: 'Thunder Vale Wildcats', short: 'TVW', zhs: '石虎', c1: '#1f7a4a', c2: '#e2b13c', cap: '#135233', pants: '#f2f2ea', skinSeed: 3 },
  { id: 'fly', zh: '星埔螢光', en: 'Starbay Glowflies', short: 'SBG', zhs: '螢光', c1: '#5b2d8e', c2: '#e8e04a', cap: '#3e1d63', pants: '#f0eef6', skinSeed: 4 },
  { id: 'mag', zh: '雲岫藍鵲', en: 'Cloudcrest Magpies', short: 'CCM', zhs: '藍鵲', c1: '#2a6fd6', c2: '#e04848', cap: '#1d4fa0', pants: '#eef3fa', skinSeed: 5 },
  { id: 'mck', zh: '霧港鯖魚', en: 'Mistport Mackerels', short: 'MPM', zhs: '鯖魚', c1: '#3a8c9e', c2: '#c9d3d8', cap: '#22606e', pants: '#e9eef0', skinSeed: 6 },
];

const SUR = [['陳', 'Chen'], ['林', 'Lin'], ['黃', 'Huang'], ['張', 'Chang'], ['李', 'Li'], ['王', 'Wang'], ['吳', 'Wu'], ['劉', 'Liu'], ['蔡', 'Tsai'], ['楊', 'Yang'], ['許', 'Hsu'], ['鄭', 'Cheng'], ['謝', 'Hsieh'], ['郭', 'Kuo'], ['洪', 'Hung'], ['曾', 'Tseng'], ['廖', 'Liao'], ['賴', 'Lai'], ['周', 'Chou'], ['葉', 'Yeh'], ['蘇', 'Su'], ['莊', 'Chuang'], ['呂', 'Lu'], ['江', 'Chiang'], ['何', 'Ho'], ['蕭', 'Hsiao'], ['羅', 'Lo'], ['高', 'Kao'], ['潘', 'Pan'], ['簡', 'Chien']];
const G1 = [['宇', 'Yu'], ['冠', 'Kuan'], ['承', 'Cheng'], ['柏', 'Po'], ['彥', 'Yen'], ['子', 'Tzu'], ['俊', 'Chun'], ['家', 'Chia'], ['志', 'Chih'], ['建', 'Chien'], ['育', 'Yu'], ['昱', 'Yu'], ['皓', 'Hao'], ['品', 'Pin'], ['維', 'Wei'], ['定', 'Ting'], ['紹', 'Shao'], ['士', 'Shih'], ['佳', 'Chia'], ['奕', 'Yi']];
const G2 = [['翔', 'Hsiang'], ['廷', 'Ting'], ['恩', 'En'], ['勳', 'Hsun'], ['豪', 'Hao'], ['軒', 'Hsuan'], ['霖', 'Lin'], ['傑', 'Chieh'], ['哲', 'Che'], ['安', 'An'], ['銘', 'Ming'], ['凱', 'Kai'], ['碩', 'Shuo'], ['澄', 'Cheng'], ['毅', 'Yi'], ['謙', 'Chien'], ['睿', 'Jui'], ['聖', 'Sheng'], ['達', 'Ta'], ['峰', 'Feng']];
// a few imports from abroad on every club (invented names)
const FOREIGN = [['戴維斯', 'Mateo Daviss'], ['柯爾布', 'Jonah Kolbe'], ['里維拉', 'Ezra Rivane'], ['布倫南', 'Silas Brennick'], ['奧卡福', 'Tobi Okafen'], ['索倫森', 'Nils Sorrenby'], ['馬奎茲', 'Dario Marquell'], ['哈特曼', 'Cole Hartwin'], ['佩卓', 'Lucas Pedrano'], ['葛林', 'Owen Greaves'], ['卡斯楚', 'Rafael Castrel'], ['懷特', 'Dylan Whitcombe']];

// lineup slots: position, bats, profile tilt
// position 0 is the designated hitter
const LINEUP = [[8, 'L', 'speed'], [6, 'R', 'contact'], [3, 'L', 'power'], [5, 'R', 'power'], [0, 'R', 'power'], [7, 'L', 'balanced'], [4, 'S', 'contact'], [2, 'R', 'defense'], [9, 'R', 'balanced']];

function makeName(R, used) {
  for (let k = 0; k < 50; k++) {
    const s = SUR[Math.floor(R() * SUR.length)], a = G1[Math.floor(R() * G1.length)], b = G2[Math.floor(R() * G2.length)];
    const zh = s[0] + a[0] + b[0];
    if (used.has(zh)) continue; used.add(zh);
    return { zh, en: `${s[1]} ${a[1]}-${b[1].toLowerCase()}` };
  }
  return { zh: '無名', en: 'Nobody' };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rate = (R, base, spread = 14) => clamp(Math.round(base + (R() - 0.5) * 2 * spread), 25, 99);

export function roster(team) {
  const R = rng(1000 + TEAMS.indexOf(team) * 7919);
  const used = new Set();
  const foreignIdx = Math.floor(R() * FOREIGN.length);
  const hitters = LINEUP.map(([pos, bats, prof], i) => {
    let nm = makeName(R, used);
    if (i === 3) { const f = FOREIGN[(foreignIdx + TEAMS.indexOf(team)) % FOREIGN.length]; nm = { zh: f[0], en: f[1] }; }
    const b = bats === 'S' ? (R() < 0.5 ? 'L' : 'R') : bats;
    const p = {
      id: team.id + i, ...nm, num: [1, 2, 3, 5, 7, 8, 10, 12, 17, 21, 22, 24, 27, 31, 34, 44, 51, 56, 64, 77, 88, 99][Math.floor(R() * 22)],
      bats: b, throws: pos === 3 && R() < 0.4 ? 'L' : 'R', pos,
      contact: rate(R, prof === 'contact' ? 74 : prof === 'power' ? 58 : 64),
      power: rate(R, prof === 'power' ? 82 : prof === 'speed' ? 45 : prof === 'defense' ? 48 : 60),
      eye: rate(R, prof === 'contact' ? 70 : 60),
      speed: rate(R, prof === 'speed' ? 84 : prof === 'power' ? 42 : 58),
      arm: rate(R, pos === 2 || pos === 6 || pos === 9 ? 72 : 60),
      field: rate(R, prof === 'defense' ? 78 : 64),
      skin: R(), hair: R(), height: 1.78 + R() * 0.14,
    };
    return p;
  });
  const nums = new Set();
  for (const h of hitters) { while (nums.has(h.num)) h.num = (h.num + 13) % 100; nums.add(h.num); }
  const mkP = (role, i) => {
    const nm = role === 'SP' && i === 0 ? (() => { const f = FOREIGN[(foreignIdx + 5 + TEAMS.indexOf(team)) % FOREIGN.length]; return { zh: f[0], en: f[1] }; })() : makeName(R, used);
    const throws = R() < 0.3 ? 'L' : 'R';
    const all = ['ff', 'si', 'cu', 'sl', 'ch', 'fs'];
    const rep = ['ff'];
    const pool = all.slice(1).sort(() => R() - 0.5);
    rep.push(...pool.slice(0, role === 'SP' ? 3 : 2));
    if (R() < 0.35 && !rep.includes('si')) rep.push('si');
    let num; do { num = 11 + Math.floor(R() * 88); } while (nums.has(num)); nums.add(num);
    return {
      id: team.id + 'p' + role + i, ...nm, num, throws, bats: throws, pos: 1, role, rep,
      velo: rate(R, role === 'SP' ? 92 : 94, 3), // mph of the fastball
      control: rate(R, 64), stuff: rate(R, 64), stamina: role === 'SP' ? rate(R, 85, 10) : rate(R, 35, 8),
      contact: 30, power: 25, eye: 30, speed: 45, arm: 80, field: 60, skin: R(), hair: R(), height: 1.82 + R() * 0.12,
    };
  };
  const pitchers = [mkP('SP', 0), mkP('SP', 1), mkP('RP', 0), mkP('RP', 1), mkP('RP', 2)];
  return { hitters, pitchers };
}
export const teamName = (t, en) => (en ? t.en : t.zh);
