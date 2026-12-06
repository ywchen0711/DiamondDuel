// Entry point: menus, the HUD, input routing for batting / pitching / fielding / running, the camera director, sound
// cues, the replay, the end-of-game box score, and test hooks (window.__dd) for the headless checks.
import { Game, DT } from './game.js';
import { View } from './render.js';
import { Input } from './input.js';
import { T, EN, setLang, nm } from './i18n.js';
import * as A from './audio.js';
import { TEAMS } from './teams.js';
import { PITCHES } from './physics.js';
import { POS_NAMES, POS_ZH, BASES } from './field.js';
import { clamp } from './util.js';

window.__booted = true;
const $ = (s) => document.querySelector(s);
const cv = $('#cv');
const LS = (k, d) => { try { const v = localStorage.getItem('dd.' + k); return v == null ? d : v; } catch (e) { return d; } };
const SAVE = (k, v) => { try { localStorage.setItem('dd.' + k, v); } catch (e) { /* storage blocked */ } };
const input = new Input(cv);
if (input.isTouch) document.body.classList.add('touch');
const qs = new URLSearchParams(location.search);
// default quality: low on phones and on software or weak GPUs, medium elsewhere (the player's own choice always wins)
function autoQuality() {
  if (input.isTouch) return 'low';
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return 'low';
    const ext = gl.getExtension('WEBGL_debug_renderer_info'), name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    if (/swiftshader|llvmpipe|softpipe|software|microsoft basic|mali-[4t]|adreno \(tm\) [1-5]\d\d|powervr|intel.*hd graphics [1-5]\d{2,3}/i.test(String(name))) return 'low';
  } catch (e) { return 'med'; }
  return 'med';
}
let quality = qs.get('q') || LS('q', null) || autoQuality();
let view = new View(cv, quality);
const S = { innings: +LS('inn', 3), difficulty: LS('diff', 'normal'), you: +LS('you', 0), opp: +LS('opp', 1), home: LS('homeSide', 'home'), twoP: false, derbyHitter: 3, duelPitcher: 0 };
let game = null, demo = null, gmode = null, paused = false, speed = 1, acc = 0;
let aim = { x: 0, y: 0.78 }, ps = null, dots = [], excite = 0, lastCall = null, contactT = 0, pendingReplay = null, camOverride = null, lastCam = 'tv', touchCtx = '';
const ui = {};

// ------------------------------------------------------------------------------------------------ helpers
const kmh = (mph) => Math.round(mph * 1.609);
const fmtIP = (outs) => Math.floor(outs / 3) + '.' + (outs % 3);
const posName = (p) => (p === 0 ? 'DH' : EN ? POS_NAMES[p] : POS_ZH[p]);
function el(tag, attrs = {}, html = '') { const e = document.createElement(tag); for (const k in attrs) { if (k === 'on') for (const ev in attrs.on) e.addEventListener(ev, attrs.on[ev]); else if (k === 'cls') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); } if (html) e.innerHTML = html; return e; }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function seg(options, cur, onPick) { const d = el('div', { cls: 'seg' }); for (const [v, label] of options) { const b = el('button', { cls: v === cur ? 'on' : '' }, esc(label)); b.onclick = () => { onPick(v); [...d.children].forEach((c) => c.classList.remove('on')); b.classList.add('on'); }; d.appendChild(b); } return d; }

// ------------------------------------------------------------------------------------------------ screens
const screen = $('#screen');
function show(node) { screen.innerHTML = ''; if (node) { screen.appendChild(node); screen.hidden = false; } else screen.hidden = true; }

function mainMenu() {
  gmode = null; game = null; $('#hud').hidden = true; paused = false;
  startDemo();
  const c = el('div', { cls: 'card' });
  c.innerHTML = `<div class="logo"><h1>${T('title')}<em>DIAMOND DUEL</em></h1><p>${T('subtitle')}</p></div>`;
  const m = el('div', { cls: 'modes' });
  for (const k of ['quick', 'derby', 'duel', 'watch']) { const b = el('button', { cls: 'mode', 'data-mode': k }, `<b>${T(k)}</b><span>${T(k + 'D')}</span>`); b.onclick = () => { A.wake(); setup(k); }; m.appendChild(b); }
  c.appendChild(m);
  const r1 = el('div', { cls: 'row' }); r1.append(el('label', {}, T('difficulty')), seg([['easy', T('easy')], ['normal', T('normal')], ['hard', T('hard')]], S.difficulty, (v) => { S.difficulty = v; SAVE('diff', v); }));
  const r2 = el('div', { cls: 'row' }); r2.append(el('label', {}, T('quality')), seg([['low', T('low')], ['med', T('med')], ['high', T('high')]], quality, (v) => { SAVE('q', v); if (v !== quality) location.reload(); }));
  const r3 = el('div', { cls: 'row' }); r3.append(el('label', {}, T('sound')), seg([['on', T('on')], ['off', T('off')]], A.isMuted() ? 'off' : 'on', (v) => A.setMuted(v === 'off')));
  c.append(r1, r2, r3);
  const f = el('div', { cls: 'foot' });
  const left = el('div', { cls: 'actions' });
  left.append(el('button', { cls: 'btn', on: { click: () => controlsScreen(mainMenu) } }, T('controls')), el('button', { cls: 'btn', on: { click: () => creditsScreen(mainMenu) } }, T('credits')));
  f.append(left, el('button', { cls: 'btn', on: { click: () => setLang(EN ? 'zh' : 'en') } }, T('lang')));
  c.appendChild(f);
  show(c);
}

function teamGrid(cur, onPick, exclude) {
  const g = el('div', { cls: 'teams' });
  TEAMS.forEach((t, i) => {
    if (i === exclude) return;
    const b = el('button', { cls: 'team' + (i === cur ? ' on' : '') }, `<i class="cap" style="background:${t.c1};border-color:${t.c2}"></i><div><b>${esc(EN ? t.en : t.zh)}</b><span>${esc(EN ? t.zh : t.en)}</span></div>`);
    b.onclick = () => { onPick(i); [...g.children].forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
    g.appendChild(b);
  });
  return g;
}

function setup(mode) {
  const c = el('div', { cls: 'card' });
  c.innerHTML = `<h2 style="margin:0 0 8px">${T(mode)}</h2>`;
  const yourLbl = mode === 'watch' ? T('away') : T('yourTeam');
  c.append(el('div', { cls: 'small' }, yourLbl));
  let oppGrid;
  const redrawOpp = () => { const n = teamGrid(S.opp, (i) => { S.opp = i; SAVE('opp', i); }, S.you); oppGrid.replaceWith(n); oppGrid = n; };
  c.append(teamGrid(S.you, (i) => { S.you = i; SAVE('you', i); if (S.opp === i) { S.opp = (i + 1) % TEAMS.length; } redrawOpp(); }));
  if (mode !== 'derby') { c.append(el('div', { cls: 'small', style: 'margin-top:8px' }, mode === 'watch' ? T('home') : T('opponent'))); oppGrid = teamGrid(S.opp, (i) => { S.opp = i; SAVE('opp', i); }, S.you); c.append(oppGrid); }
  if (mode === 'quick') {
    const r = el('div', { cls: 'row' }); r.append(el('label', {}, T('innings')), seg([[3, '3'], [6, '6'], [9, '9']], S.innings, (v) => { S.innings = v; SAVE('inn', v); })); c.append(r);
    const r2 = el('div', { cls: 'row' }); r2.append(el('label', {}, T('yourTeam')), seg([['home', T('home')], ['away', T('away')]], S.home, (v) => { S.home = v; SAVE('homeSide', v); })); c.append(r2);
    const r3 = el('div', { cls: 'row' }); r3.append(el('label', {}, T('control')), seg([[false, T('cpu')], [true, T('twoP')]], S.twoP, (v) => { S.twoP = v; })); c.append(r3);
  }
  if (mode === 'watch') { const r = el('div', { cls: 'row' }); r.append(el('label', {}, T('innings')), seg([[3, '3'], [6, '6'], [9, '9']], S.innings, (v) => { S.innings = v; })); c.append(r); }
  const r4 = el('div', { cls: 'row' }); r4.append(el('label', {}, T('difficulty')), seg([['easy', T('easy')], ['normal', T('normal')], ['hard', T('hard')]], S.difficulty, (v) => { S.difficulty = v; SAVE('diff', v); })); if (mode !== 'watch') c.append(r4);
  const a = el('div', { cls: 'actions' });
  a.append(el('button', { cls: 'btn', on: { click: mainMenu } }, T('back')), el('button', { cls: 'btn go', id: 'goBtn', on: { click: () => { A.wake(); startGame(mode); } } }, T('play')));
  c.append(a); show(c);
}

function controlsScreen(back) {
  const c = el('div', { cls: 'card ctrl' });
  const sec = (h, items) => `<h3>${h}</h3><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
  const Z = !EN;
  c.innerHTML = `<h2 style="margin:0">${T('controls')}</h2><div class="two"><div>` +
    sec(T('batting'), Z ? ['移動準星：滑鼠、方向鍵/WASD、觸控拖曳、手把左搖桿', '揮棒：空白鍵、滑鼠左鍵、觸控「揮棒」、手把 A（按下就揮，0.08 秒內放開＝收棒）', '短打姿勢：B / 手把 B / 觸控「短打」；不出棒＝什麼都不按', '盜壘（投球前）：R / 手把 Y；推進/回壘：E / Q', '時機決定拉打或推打，準星與球的上下差決定仰角'] : ['Aim the cursor: mouse, arrows/WASD, drag on touch, left stick', 'Swing: Space, left click, SWING button, pad A (release within 0.08 s to check the swing)', 'Bunt stance: B / pad B / BUNT; take = do nothing', 'Steal (before the pitch): R / pad Y; runners go/back: E / Q', 'Timing decides pull or opposite field; cursor height vs the ball decides the launch angle']) +
    sec(T('pitching'), Z ? ['球種：1-6 或點選右側按鈕', '瞄準：滑鼠/方向鍵/觸控點選', '空白鍵或點擊：開始 → 力道 → 精準（停在白線上最準）', '體力下降會讓球速變慢、計量更快更難'] : ['Pitch type: 1-6 or the buttons on the right', 'Aim: mouse / arrows / tap', 'Space or click: start → power → accuracy (stop on the white line)', 'Fatigue lowers velocity and speeds the meter up']) +
    `</div><div>` +
    sec(T('fielding'), Z ? ['自動選擇最近的野手，WASD/方向鍵/虛擬搖桿/左搖桿控制（不動則電腦代跑）', '飛撲：空白鍵 / 手把 RB；跳接（全壘打牆前）：Shift / 手把 LB；換人：Tab', '傳球：L 一壘、I 二壘、J 三壘、K 本壘（或 1-4，或點擊壘包；手把 B/Y/X/A）', '一段時間不傳，電腦會自動傳'] : ['The nearest fielder is picked for you; steer with WASD/arrows/joystick (leave it and the CPU runs him)', 'Dive: Space / pad RB; wall jump: Shift / pad LB; switch fielder: Tab', 'Throw: L 1B, I 2B, J 3B, K home (or 1-4, click a base; pad B/Y/X/A)', 'If you wait, the CPU throws for you']) +
    sec(T('watch'), Z ? ['C 切換鏡頭，按住空白鍵快轉', 'Esc / P 暫停'] : ['C switches camera, hold Space to fast-forward', 'Esc / P pause']) + `</div></div>`;
  c.append(el('div', { cls: 'actions' })).append(el('button', { cls: 'btn go', on: { click: back } }, T('back')));
  show(c);
}

function creditsScreen(back) {
  const c = el('div', { cls: 'card credits' });
  c.innerHTML = `<h2 style="margin:0 0 6px">${T('credits')}</h2>
  <p>${EN ? 'All code, players, teams, stadium, animation (apart from the motion capture below) and organ music are original to this game. Third-party pieces:' : '程式、球員、球隊、球場、動作（下列動作捕捉除外）與風琴音樂皆為本遊戲原創。使用的外部素材：'}</p>
  <ul>
  <li>three.js r160 — MIT License — © three.js authors — <a href="https://github.com/mrdoob/three.js" target="_blank" rel="noopener">github.com/mrdoob/three.js</a></li>
  <li>${EN ? 'Grass texture and normal map' : '草皮貼圖與法線貼圖'} "Grass004", ${EN ? 'dirt texture and normal map' : '紅土貼圖與法線貼圖'} "Ground054" — ambientCG (Lennart Demes) — CC0 — <a href="https://ambientcg.com" target="_blank" rel="noopener">ambientcg.com</a></li>
  <li>${EN ? 'Sky panorama' : '天空全景'} "Kloofendal 48d Partly Cloudy (Pure Sky)" — Greg Zaal, Jarod Guest / Poly Haven — CC0 — <a href="https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky" target="_blank" rel="noopener">polyhaven.com</a></li>
  <li>${EN ? 'Sounds (Freesound, all CC0)' : '音效（Freesound，皆為 CC0）'}: "Bat_hit2" hashtagsmcgee; "Softball/Baseball Hit" bowlingballout; "Hit a ball" Breviceps; "Baseball Into Glove.aif" keus92; "Glove Catch 12 FF003.aif" martinimeniscus; "BaseballGame.wav" eeease; "Crowd Cheer" FoolBoyMedia; "Cheer 1 short.wav" jayfrosting; "Group Groan 1" CHallSmith; "Crowd Sigh In Disappointment" ShangusBurger; "Crowd Ooohs and Ahhhs in Excitement" noah0189</li>
  <li>${EN ? 'Pitching and batting motion capture' : '投球與打擊動作捕捉'}: CMU Graphics Lab Motion Capture Database, ${EN ? 'subject 124, trials 1 (baseball pitch) and 7 (baseball swing), retargeted to the game’s players' : '受試者 124，第 1（投球）與第 7（揮棒）段，轉換套用於遊戲球員'}. The data used in this project was obtained from <a href="http://mocap.cs.cmu.edu" target="_blank" rel="noopener">mocap.cs.cmu.edu</a>. The database was created with funding from NSF EIA-0196217.</li>
  <li>${EN ? 'Fonts' : '字型'}: Noto Sans TC, Oswald — SIL Open Font License — Google Fonts</li>
  <li>${EN ? 'Physics after Alan M. Nathan\'s published baseball aerodynamics (drag and lift fits).' : '物理模型參考 Alan M. Nathan 公開的棒球空氣力學（阻力與升力擬合）。'}</li>
  </ul><p class="small">${EN ? 'All teams and players are fictional.' : '所有球隊與球員皆為虛構。'}</p>`;
  c.append(el('div', { cls: 'actions' })).append(el('button', { cls: 'btn go', on: { click: back } }, T('back')));
  show(c);
}

function pauseMenu() {
  paused = true;
  const c = el('div', { cls: 'card', style: 'max-width:420px' });
  c.innerHTML = `<h2 style="margin:0 0 10px;text-align:center">${T('pause')}</h2>`;
  const r3 = el('div', { cls: 'row' }); r3.append(el('label', {}, T('sound')), seg([['on', T('on')], ['off', T('off')]], A.isMuted() ? 'off' : 'on', (v) => A.setMuted(v === 'off'))); c.append(r3);
  const a = el('div', { cls: 'actions', style: 'justify-content:center' });
  a.append(el('button', { cls: 'btn', on: { click: () => controlsScreen(pauseMenu) } }, T('controls')), el('button', { cls: 'btn', on: { click: mainMenu } }, T('quit')), el('button', { cls: 'btn go', on: { click: () => { paused = false; show(null); } } }, T('resume')));
  c.append(a); show(c);
}

// ------------------------------------------------------------------------------------------------ starting
function startDemo() {
  if (demo) return;
  demo = new Game({ away: Math.floor(Math.random() * 6), home: 2, innings: 9, seed: Date.now() % 100000, human: [false, false] });
  if (demo.opts.away === demo.opts.home) demo.opts.away = 0;
}
function startGame(mode) {
  gmode = mode; demo = null; paused = false; dots = []; ps = null; camOverride = null; pendingReplay = null; view.replay = null;
  const you = S.you, opp = S.opp === S.you ? (S.you + 1) % 6 : S.opp;
  let o;
  if (mode === 'quick') { const youHome = S.home === 'home'; o = { away: youHome ? opp : you, home: youHome ? you : opp, innings: S.innings, mode: 'game', human: S.twoP ? [true, true] : youHome ? [false, true] : [true, false] }; }
  else if (mode === 'derby') o = { away: you, home: opp === you ? (you + 1) % 6 : opp, innings: 1, mode: 'derby', human: [true, false] };
  else if (mode === 'duel') o = { away: opp, home: you, innings: 3, mode: 'duel', human: [false, true] };
  else o = { away: you, home: opp, innings: S.innings, mode: 'game', human: [false, false] };
  game = new Game({ ...o, difficulty: S.difficulty, seed: (Date.now() % 1e6) | 0 });
  if (mode === 'derby') { const s = game.sides[0]; const best = s.hitters.reduce((b, h, i) => (h.power > s.hitters[b].power ? i : b), 0); s.order = best; game.newPA(true); }
  $('#hud').hidden = false; show(null);
  view.camCut = true; buildTouch(true);
  window.__dd.game = game;
}

// ------------------------------------------------------------------------------------------------ events -> sound, text, replay
function sayCall(key, sub) {
  const c = $('#call'); c.innerHTML = esc(T(key)) + (sub ? `<small>${esc(sub)}</small>` : ''); c.classList.add('show'); lastCall = performance.now();
}
function processEvents(g, real) {
  const watchOnly = !real;
  for (const e of g.ev) {
    switch (e.type) {
      case 'release': view.releaseFlash(e.pitch.release, S.difficulty === 'easy' && g.humanBats() ? PITCHES[e.pitch.type].color : '#ffffff'); break;
      case 'contact': contactT = g.t; $('#call').classList.remove('show'); if (real) { A.batSound(e.quality, e.bunt); if (e.quality > 0.65 && !e.bunt) { A.play('ooh', { vol: 0.5 }); excite = Math.max(excite, 0.5); } view.shake = e.quality > 0.6 ? 0.25 : 0.1; } view.camCut = true; break;
      case 'glove': if (real) A.glove(e.who === 'C' ? e.hard : 0.4); break;
      case 'pitchResult': {
        const P = e.pitch; dots.unshift({ x: P.cross.x, y: P.cross.y, color: e.call === 'ball' ? '#7fd3ff' : e.call === 'foul' ? '#ffd23c' : '#ff6a5a' }); dots = dots.slice(0, g.humanFields() ? 6 : 1);
        if (real) { if (e.call === 'strike_c') { A.ump('Strike!'); view.umpSignal('strike'); } else if (e.call === 'ball') A.ump('Ball', 1.1, 0.8); else if (e.call === 'foul') A.ump('Foul ball!'); }
        break;
      }
      case 'call':
        if (!real) break;
        if (e.call === 'strikeout') { A.ump('Strike three!', 1.0, 0.7); view.umpSignal('out'); }
        else if (e.call === 'out') { A.ump('Out!', 1.1, 0.7); view.umpSignal('out', e.x, e.z); }
        else if (e.call === 'safe') { A.ump('Safe!', 1.1, 0.75); view.umpSignal('safe', e.x, e.z); }
        else if (e.call === 'bb') A.ump('Ball four!');
        else if (e.call === 'hbp') A.ump('Take your base!');
        break;
      case 'say': {
        let sub = '';
        if ((e.key === 'homer' || e.key === 'grandslam') && g.lastHit && g.lastHit.dist) sub = `${Math.round(g.lastHit.dist / 0.3048)} ft · ${Math.round(g.lastHit.dist)} m`;
        if (['strike', 'ball'].includes(e.key) && g.phase === 'dead' && !g.derby) sub = `${g.balls}-${g.strikes}`;
        if (e.key !== 'run' || true) sayCall(e.key, sub);
        break;
      }
      case 'hr':
        if (real) { A.play('cheer1', { vol: 1 }); A.organ('homer'); excite = 1; }
        if (!g.derby || (e.dist || 0) > 125) pendingReplay = { at: performance.now() + (g.derby ? 900 : 1500), from: contactT - 0.35, to: g.t + 0.2 };
        break;
      case 'run': if (real) { const homeBats = g.batIdx === 1; if (homeBats) { A.play('cheer2', { vol: 0.8 }); excite = Math.max(excite, 0.7); } else A.play('sigh', { vol: 0.5 }); } break;
      case 'catch': if (real && (e.dive || e.jump)) { A.play('cheer2', { vol: 0.9 }); excite = Math.max(excite, 0.8); } break;
      case 'error': if (real) A.play('groan', { vol: 0.6 }); break;
      case 'half': if (real) { sayCall('sideRetired'); if (g.half === 1) A.organ('charge'); } ps = null; dots = []; break;
      case 'pa': if (real && Math.random() < 0.25) A.organ('walkup'); break;
      case 'gameover': if (real) setTimeout(() => endScreen(g), 1200); break;
      case 'note': if (real) sayCall(e.key); break;
      case 'pitchingChange': break;
    }
  }
  void watchOnly;
  g.ev.length = 0;
}

// ------------------------------------------------------------------------------------------------ input
function handleInput(dt) {
  const { ev, stick, pointer, delta } = input.poll();
  for (const e of ev) {
    if (e.n === 'pause' && e.down && game && !game.over) { if (paused) { paused = false; show(null); } else pauseMenu(); }
  }
  const g = game;
  if (!g || paused || g.over) return;
  const ph = g.phase;
  // camera button (watch mode / any time)
  for (const e of ev) if (e.n === 'camera' && e.down) { const L = ['auto', 'tv', 'overview', 'field']; camOverride = L[(L.indexOf(camOverride || 'auto') + 1) % L.length]; if (camOverride === 'auto') camOverride = null; view.camCut = true; }
  speed = 1;
  if (!g.human[0] && !g.human[1]) { if (input.keys.has('Space') || (input.pad && input.pad.buttons[0] && input.pad.buttons[0].pressed) || $('#touch .ff.on')) speed = 4; return; }
  // ---------- batting
  if (g.humanBats() && (ph === 'pre' || ph === 'windup' || ph === 'pitch' || ph === 'dead')) {
    if (pointer && input.pointerKind === 'mouse' && input.pointerMoved) { const z = view.zonePoint(pointer.x, pointer.y); if (z) aim = z; }
    aim.x += stick.x * dt * 0.9 + delta.x * 0.5; aim.y += stick.y * dt * 0.9 + delta.y * 0.45;
    aim.x = clamp(aim.x, -0.55, 0.55); aim.y = clamp(aim.y, 0.15, 1.45);
    if (!(g.bat && g.bat.swingAt != null && ph === 'pitch')) g.setAim(aim.x, aim.y);
    for (const e of ev) {
      if (['primary', 'click', 'padA'].includes(e.n)) { if (e.down) { if (e.n === 'click' && e.p) { /* clicks swing; the cursor stays where the mouse is */ } g.swing(); } else g.release(); }
      if ((e.n === 'bunt' || e.n === 'padB') && e.down) g.setBunt(!g.buntStance);
      if ((e.n === 'steal' || e.n === 'padY') && e.down) g.runnerCmd('steal');
    }
  }
  // ---------- running (batting side, ball in play)
  if (g.humanBats() && ph === 'play') for (const e of ev) { if (!e.down) continue; if (e.n === 'advance' || e.n === 'dup') g.runnerCmd('advance'); if (e.n === 'retreat' || e.n === 'ddown') g.runnerCmd('retreat'); }
  // ---------- pitching
  if (g.humanFields() && ph === 'pre' && !g.derby) {
    const pit = g.pitcherOf(g.fieldIdx);
    ensurePs(g);
    if (!pit.rep.includes(ps.type)) ps.type = pit.rep[0];
    if (ps.stage === 'aim') {
      if (pointer && input.pointerKind === 'mouse' && input.pointerMoved) { const z = view.zonePoint(pointer.x, pointer.y); if (z) ps.aim = { x: clamp(z.x, -0.6, 0.6), y: clamp(z.y, 0.1, 1.5) }; }
      ps.aim.x = clamp(ps.aim.x + stick.x * dt * 0.7 + delta.x * 0.5, -0.6, 0.6); ps.aim.y = clamp(ps.aim.y + stick.y * dt * 0.7 + delta.y * 0.45, 0.1, 1.5);
    }
    const fat = g.fatigue(g.fieldIdx);
    const rate = 1 / (0.95 - Math.min(0.35, fat * 0.3));
    if (ps.stage === 'power') { ps.t += dt; ps.needle = ps.t * rate; if (ps.needle >= 1) { ps.power = 1; ps.stage = 'acc'; ps.t = 0; } }
    else if (ps.stage === 'acc') { ps.t += dt; ps.needle = ps.power - ps.t * rate * 1.25; if (ps.needle <= 0) { ps.needle = 0; sendPitch(g, -1); } }
    for (const e of ev) {
      if (!e.down) continue;
      const k = { n1: 0, n2: 1, n3: 2, n4: 3, n5: 4, n6: 5 }[e.n];
      if (k != null && pit.rep[k] && ps.stage === 'aim') ps.type = pit.rep[k];
      if (e.n === 'tap' && ps.stage === 'aim') { const z = view.zonePoint(e.p.x, e.p.y); if (z && Math.abs(z.x) < 0.8 && z.y > -0.2 && z.y < 1.9) { ps.aim = { x: clamp(z.x, -0.6, 0.6), y: clamp(z.y, 0.1, 1.5) }; continue; } }
      if (['primary', 'click', 'padA'].includes(e.n)) {
        if (e.n === 'click' && ps.stage === 'aim' && e.p) { const z = view.zonePoint(e.p.x, e.p.y); if (z) ps.aim = { x: clamp(z.x, -0.6, 0.6), y: clamp(z.y, 0.1, 1.5) }; }
        if (ps.stage === 'aim') { ps.stage = 'power'; ps.t = 0; ps.needle = 0; }
        else if (ps.stage === 'power') { ps.power = clamp(ps.needle, 0.05, 1); ps.stage = 'acc'; ps.t = 0; }
        else if (ps.stage === 'acc') sendPitch(g, clamp((ps.needle - 0.15) / 0.14, -1, 1));
      }
      if (['dleft', 'dright'].includes(e.n) && ps.stage === 'aim') { const i = pit.rep.indexOf(ps.type); ps.type = pit.rep[(i + (e.n === 'dright' ? 1 : pit.rep.length - 1)) % pit.rep.length]; }
    }
  } else if (ph !== 'pre') { if (ps && ps.stage === 'sent') ps = { ...ps, stage: 'aim', t: 0, needle: 0 }; }
  // ---------- fielding
  if (g.humanFields() && ph === 'play') {
    const w = view.stickToWorld(stick.x, stick.y);
    g.stickInput(w.x, w.z);
    for (const e of ev) {
      if (!e.down) continue;
      if (e.n === 'primary' || e.n === 'dive') g.fieldAction('dive');
      if (e.n === 'jump') g.fieldAction('jump');
      if (e.n === 'switch') g.fieldAction('switch');
      const b = { b1: 1, b2: 2, b3: 3, b4: 4, n1: 1, n2: 2, n3: 3, n4: 4, padB: 1, padY: 2, padX: 3, padA: 4, t1: 1, t2: 2, t3: 3, t4: 4 }[e.n];
      if (b) g.throwTo(b);
      if ((e.n === 'click' || e.n === 'tap') && e.p) {
        let best = null, bd = 0.09;
        BASES.forEach((B, i) => { const s = view.project(B.x, 0.2, B.z); const d = Math.hypot(s.x - (e.p.x + 1) / 2, s.y - (1 - e.p.y) / 2); if (!s.behind && d < bd) { bd = d; best = i === 0 ? 4 : i; } });
        if (best) g.throwTo(best);
      }
    }
  }
  input.pointerMoved = false;
}
function ensurePs(g) { if (!ps) ps = { type: g.pitcherOf(g.fieldIdx).rep[0], aim: { x: 0, y: 0.75 }, stage: 'aim', t: 0, power: 0, needle: 0 }; return ps; }
function sendPitch(g, accv) { g.humanPitch({ type: ps.type, tx: ps.aim.x, ty: ps.aim.y, power: ps.power, acc: accv }); ps.stage = 'sent'; }
cv.addEventListener('mousemove', () => { input.pointerMoved = true; });

// ------------------------------------------------------------------------------------------------ touch controls
function buildTouch(force) {
  const g = game; if (!input.isTouch) return;
  let ctx = 'none';
  if (g && !g.over) {
    if (!g.human[0] && !g.human[1]) ctx = 'watch';
    else if (g.phase === 'play' && g.humanFields()) ctx = 'field';
    else if (g.phase === 'play' && g.humanBats()) ctx = 'run';
    else if (g.humanBats()) ctx = 'bat';
    else if (g.humanFields()) ctx = 'pitch';
  }
  if (ctx === touchCtx && !force) return;
  touchCtx = ctx;
  const t = $('#touch'); t.innerHTML = '';
  const btn = (cls, label, n, style) => { const b = el('div', { cls: 'tb ' + cls, style }, `<span>${label}</span>`); input.bindButton(b, n); t.appendChild(b); return b; };
  if (ctx === 'bat') { btn('big', T('swing'), 'primary'); btn('sm', T('bunt'), 'bunt', 'right:130px;bottom:40px'); btn('sm', T('steal'), 'steal', 'right:40px;bottom:160px'); }
  if (ctx === 'run') { btn('sm', T('advance'), 'advance', 'right:40px;bottom:70px'); btn('sm', T('retreat'), 'retreat', 'right:120px;bottom:70px'); }
  if (ctx === 'pitch') btn('big', T('pitchBtn'), 'primary');
  if (ctx === 'field') {
    const j = el('div', { cls: 'joy' }, '<i></i>'); t.appendChild(j); input.bindJoystick(j, j.firstChild);
    const cx = 116, cy = 126; // the base diamond, bottom right
    btn('base sm', '1', 't1', `right:${cx - 50}px;bottom:${cy - 26}px`); btn('base sm', '2', 't2', `right:${cx - 26 + 0}px;bottom:${cy + 24}px`);
    btn('base sm', '3', 't3', `right:${cx + 30}px;bottom:${cy - 26}px`); btn('base sm', 'H', 't4', `right:${cx - 26}px;bottom:${cy - 76}px`);
    btn('sm', T('dive'), 'dive', 'right:30px;top:38%'); btn('sm', T('jump'), 'jump', 'right:104px;top:38%');
  }
  if (ctx === 'watch') btn('sm ff', '▶▶', 'ff', 'right:30px;bottom:60px');
}

// ------------------------------------------------------------------------------------------------ HUD
let hudKey = '';
function hud() {
  const g = game; if (!g) return;
  const a = g.sides[0], h = g.sides[1];
  const bd = [0, 1, 2].map((i) => (g.bases[i] ? 'on' : ''));
  const key = [a.R, h.R, g.inning, g.half, g.balls, g.strikes, g.outs, bd.join(), EN].join('|');
  if (key !== hudKey) {
    hudKey = key;
    const dot = (n, k, c) => Array.from({ length: n }, (_, i) => `<i class="${c} ${i < k ? 'on' : ''}"></i>`).join('');
    $('#bug').innerHTML = `<div class="teams"><div class="sw" style="background:${a.team.c1}"></div><div class="tn">${a.team.short}</div><div class="sc">${a.R}</div><div class="sw" style="background:${h.team.c1}"></div><div class="tn">${h.team.short}</div><div class="sc">${h.R}</div></div>` +
      `<div class="inn"><span class="arr">${g.half ? '▼' : '▲'}</span>${g.inning}</div>` +
      `<div class="cnt"><div>B ${dot(3, g.balls, 'b')}</div><div>S ${dot(2, g.strikes, 's')}</div><div>O ${dot(2, g.outs, 'o')}</div></div>` +
      `<div class="dia"><b class="${bd[1]}" style="left:19px;top:6px"></b><b class="${bd[2]}" style="left:6px;top:19px"></b><b class="${bd[0]}" style="left:32px;top:19px"></b></div>`;
    if (g.derby) $('#bug').style.display = 'none'; else $('#bug').style.display = '';
  }
  // pitch / hit info
  const info = $('#info');
  if (g.lastHit && (g.phase === 'play' || (g.phase === 'dead' && g.play && g.play.path))) {
    const H = g.lastHit; info.style.display = 'block';
    info.innerHTML = `<div class="t">${T('exitVelo')}</div><div class="v">${Math.round(H.ev)} mph</div><div class="s">${kmh(H.ev)} km/h · ${T('launch')} ${Math.round(H.la)}°${H.dist ? ` · ${Math.round(H.dist / 0.3048)} ft` : ''}</div>`;
  } else if (g.lastPitch && g.phase !== 'windup' && g.phase !== 'pitch') {
    const P = PITCHES[g.lastPitch.type]; info.style.display = 'block';
    info.innerHTML = `<div class="t" style="color:${P.color}">${esc(EN ? P.en : P.zh)}</div><div class="v">${Math.round(g.lastPitch.mph)} mph</div><div class="s">${kmh(g.lastPitch.mph)} km/h</div>`;
  } else info.style.display = 'none';
  // names
  const b = g.batter(), p = g.pitcherOf(g.fieldIdx), bs = g.stat(g.batIdx, b).bat, pst = g.pState(g.fieldIdx, p);
  const showNames = g.phase !== 'play';
  $('#batName').innerHTML = showNames ? `<b>#${b.num} ${esc(nm(b))}</b><span>${posName(b.pos)} · ${b.bats === 'L' ? (EN ? 'LHB' : '左打') : (EN ? 'RHB' : '右打')} · ${bs.h}-${bs.ab}</span>` : '';
  $('#pitName').innerHTML = showNames && !g.derby ? `<b>${esc(nm(p))}</b><span>${p.throws === 'L' ? (EN ? 'LHP' : '左投') : (EN ? 'RHP' : '右投')} · ${T('pitches')} ${pst.pitches}</span>` : '';
  // mode banners
  const mini = $('#mini');
  if (g.derby) { const d = g.derby; mini.style.display = 'block'; mini.innerHTML = `${T('hr')}<b>${d.hr}</b> · ${T('outsLeft')}<b>${Math.max(0, d.maxOuts - d.outs)}</b> · ${T('longest')}<b>${Math.round(d.longest / 0.3048)}</b>ft`; }
  else if (g.duel) { const d = g.duel; mini.style.display = 'block'; mini.innerHTML = `${g.inning}/${g.innings} · ${T('runsAllowed')}<b>${d.runs}</b> · ${T('ks')}<b>${d.k}</b>`; }
  else mini.style.display = 'none';
  // the pitch picker and meter
  const pp = $('#pitchPick'), meter = $('#meter');
  if (g.humanFields() && g.phase === 'pre' && !g.derby) ensurePs(g);
  const pitchingNow = g.humanFields() && g.phase === 'pre' && !g.derby && ps;
  pp.style.display = pitchingNow ? 'flex' : 'none';
  if (pitchingNow) {
    const k = ps.type + p.id + ps.stage + EN;
    if (pp.dataset.k !== k) {
      pp.dataset.k = k; pp.innerHTML = '';
      p.rep.forEach((t, i) => { const P = PITCHES[t]; const bt = el('button', { cls: t === ps.type ? 'sel' : '' }, `<i style="background:${P.color}"></i>${esc(EN ? P.en : P.zh)}<kbd>${i + 1}</kbd>`); bt.onclick = (e) => { e.stopPropagation(); if (ps.stage === 'aim') ps.type = t; }; bt.ontouchstart = (e) => { e.stopPropagation(); if (ps.stage === 'aim') ps.type = t; }; pp.appendChild(bt); });
      const st = clamp(1 - g.fatigue(g.fieldIdx) - pst.pitches / (p.stamina * 1.05 + 30) * 0.6, 0, 1);
      pp.appendChild(el('div', { cls: 'stam' }, `${T('stamina')} · ${T('pitches')} ${pst.pitches}<div><i style="width:${Math.round(st * 100)}%;background:${st > 0.5 ? '#3ed18a' : st > 0.25 ? '#ffcf3a' : '#ff5a4f'}"></i></div>`));
    }
  }
  meter.hidden = !pitchingNow;
  if (pitchingNow) {
    meter.querySelector('.needle').style.left = `calc(${clamp(ps.needle, 0, 1) * 100}% - 2px)`;
    meter.querySelector('.pow').style.width = (ps.stage === 'acc' ? ps.power * 100 : ps.stage === 'power' ? ps.needle * 100 : 0) + '%';
    meter.querySelector('.lbl').textContent = ps.stage === 'aim' ? T('choosePitch') : ps.stage === 'power' ? T('meterPower') : T('meterAcc');
  }
  // help line
  let help = '';
  if (!g.human[0] && !g.human[1]) help = T('helpWatch');
  else if (g.phase === 'play' && g.humanFields()) help = T('helpField');
  else if (g.phase === 'play' && g.humanBats()) help = T('helpRun');
  else if (g.humanBats()) help = T('helpBat');
  else if (g.humanFields()) help = T('helpPitch');
  if ($('#help').textContent !== help) $('#help').textContent = help;
  if (lastCall && performance.now() - lastCall > 1500) { $('#call').classList.remove('show'); lastCall = null; }
  buildTouch(false);
}

function boardInfo(g) {
  const s = g.sides;
  const b = g.batter(), bs = g.stat(g.batIdx, b).bat;
  return {
    title: EN ? 'DIAMOND DUEL' : '鑽石對決 DIAMOND DUEL', innings: g.innings,
    teams: s.map((x) => ({ short: x.team.short, color: x.team.c1, line: x.line.slice(), R: x.R, H: x.H, E: x.E })),
    count: `B ${g.balls}  S ${g.strikes}  O ${g.outs}`,
    batter: `#${b.num} ${b.en}`, batLine: `${bs.h}-${bs.ab}  HR ${bs.hr}  RBI ${bs.rbi}`, pitchLine: g.lastPitch ? `${PITCHES[g.lastPitch.type].en}  ${Math.round(g.lastPitch.mph)} MPH` : '',
    big: g.phase === 'dead' && g.play && g.play.hr && !g.derby ? 'HOME RUN!' : null,
  };
}

// ------------------------------------------------------------------------------------------------ end screens
function boxScore(g) {
  const s = g.sides, n = Math.max(g.innings, s[0].line.length, s[1].line.length);
  let h = `<table class="box"><tr><th></th>${Array.from({ length: n }, (_, i) => `<th>${i + 1}</th>`).join('')}<th>R</th><th>H</th><th>E</th></tr>`;
  for (const x of s) h += `<tr><td><b>${esc(EN ? x.team.en : x.team.zh)}</b></td>${Array.from({ length: n }, (_, i) => `<td>${x.line[i] ?? (g.mode === 'duel' && x.k === 1 ? '' : 'x')}</td>`).join('')}<td><b>${x.R}</b></td><td>${x.H}</td><td>${x.E}</td></tr>`;
  h += '</table><div class="two">';
  for (const x of s) {
    h += `<div><b>${esc(EN ? x.team.en : x.team.zh)}</b><table class="box"><tr><th>${EN ? 'Batter' : '打者'}</th><th>AB</th><th>R</th><th>H</th><th>RBI</th><th>BB</th><th>SO</th><th>HR</th></tr>`;
    const tot = { ab: 0, r: 0, h: 0, rbi: 0, bb: 0, so: 0, hr: 0 };
    for (const p of x.hitters) { const b = x.stats.get(p.id).bat; for (const k in tot) tot[k] += b[k]; h += `<tr><td>${esc(nm(p))} <span class="small">${posName(p.pos)}</span></td><td>${b.ab}</td><td>${b.r}</td><td>${b.h}</td><td>${b.rbi}</td><td>${b.bb}</td><td>${b.so}</td><td>${b.hr}</td></tr>`; }
    h += `<tr class="tot"><td>${EN ? 'Totals' : '合計'}</td><td>${tot.ab}</td><td>${tot.r}</td><td>${tot.h}</td><td>${tot.rbi}</td><td>${tot.bb}</td><td>${tot.so}</td><td>${tot.hr}</td></tr></table>`;
    h += `<table class="box"><tr><th>${EN ? 'Pitcher' : '投手'}</th><th>IP</th><th>H</th><th>R</th><th>BB</th><th>SO</th><th>NP</th></tr>`;
    for (const p of x.pitchers) { if (!x.used.has(p.id)) continue; const q = x.stats.get(p.id).pit; h += `<tr><td>${esc(nm(p))}</td><td>${fmtIP(q.outs)}</td><td>${q.h}</td><td>${q.r}</td><td>${q.bb}</td><td>${q.so}</td><td>${q.np}</td></tr>`; }
    h += '</table></div>';
  }
  return h + '</div>';
}
function endScreen(g) {
  if (g !== game) return;
  const c = el('div', { cls: 'card' });
  const a = g.sides[0], h = g.sides[1];
  let head;
  if (g.derby) { const d = g.derby; head = `<h2 style="margin:0">${T('derbyEnd')}</h2><p style="font-size:20px">${T('hr')} <b class="num" style="font-size:34px;color:var(--gold)">${d.hr}</b> · ${T('longest')} ${Math.round(d.longest / 0.3048)} ft (${Math.round(d.longest)} m) · ${T('total')} ${Math.round(d.total / 0.3048)} ft</p>`; }
  else if (g.duel) { const d = g.duel; const score = Math.max(0, 1000 - d.runs * 180 - d.hits * 40 - d.bb * 30 + d.k * 60); const r = score > 1100 ? 'S' : score > 900 ? 'A' : score > 650 ? 'B' : score > 400 ? 'C' : 'D'; head = `<h2 style="margin:0">${T('duelEnd')}</h2><p style="font-size:18px">${T('runsAllowed')} <b>${d.runs}</b> · ${T('ks')} <b>${d.k}</b> · ${T('rating')} <b class="num" style="font-size:34px;color:var(--gold)">${r}</b> (${score})</p>` + boxScore(g); }
  else { const w = a.R === h.R ? T('tie') : `${esc(EN ? (a.R > h.R ? a : h).team.en : (a.R > h.R ? a : h).team.zh)} ${T('winner')}`; head = `<h2 style="margin:0">${T('final')} · ${a.team.short} ${a.R} - ${h.R} ${h.team.short}</h2><p style="color:var(--gold);margin:4px 0">${w}</p>` + boxScore(g); }
  c.innerHTML = head;
  const act = el('div', { cls: 'actions' });
  act.append(el('button', { cls: 'btn', on: { click: mainMenu } }, T('menu')), el('button', { cls: 'btn go', on: { click: () => startGame(gmode) } }, T('again')));
  c.append(act); show(c); $('#hud').hidden = true;
}

// ------------------------------------------------------------------------------------------------ the frame
function director(g) {
  if (!game) return view.setCam(demo ? (demo.phase === 'play' ? 'field' : 'tv') : 'menu');
  if (camOverride) return view.setCam(camOverride);
  const ph = g.phase;
  let cam = lastCam;
  if (ph === 'pre' || ph === 'windup' || ph === 'pitch') cam = g.humanBats() || g.derby ? 'bat' : g.humanFields() ? 'pitch' : 'tv';
  else if (ph === 'play') cam = g.derby && g.humanBats() && g.play && g.play.t < 0.25 ? 'bat' : 'field';
  else if (ph === 'over') cam = 'overview';
  else if (ph === 'dead') { if (lastCam !== 'field' || g.phaseT > g.deadT - 0.25) cam = g.humanBats() || g.derby ? 'bat' : g.humanFields() ? 'pitch' : 'tv'; }
  if (cam !== lastCam) { lastCam = cam; }
  view.setCam(cam);
}
function buildUi(g) {
  const ph = g.phase, hb = game && g.humanBats(), hf = game && g.humanFields();
  ui.showZone = ph === 'pre' || ph === 'windup' || ph === 'pitch' || (ph === 'dead' && !g.play?.path && view.camMode !== 'field');
  ui.pci = hb && (ph === 'pre' || ph === 'windup' || ph === 'pitch') ? (g.bat && g.bat.swingAt != null && ph === 'pitch' ? g.bat.aim : aim) : null;
  ui.pciColor = g.buntStance ? '#7cf' : '#ffe066';
  ui.aimMark = hf && ph === 'pre' && ps && !g.derby ? ps.aim : null;
  ui.dots = ph === 'dead' || ph === 'pre' ? dots : [];
  ui.trailColor = g.ball.mode === 'pitch' && S.difficulty === 'easy' && hb ? PITCHES[g.pitch.type].color : '#ffffff';
  ui.landing = null; ui.camTarget = null;
  if (ph === 'play' && hf && g.ball.mode === 'batted' && S.difficulty !== 'hard') { const c = g.fielders.find((f) => f.role === 'chase'); if (c && c.ic) ui.landing = [c.ic.p[0], c.ic.p[2]]; }
  if (ph === 'play' && hf && g.control) { const b = g.ball.p, f = g.control; ui.camTarget = [b[0] * 0.6 + f.x * 0.4, b[1] * 0.6, b[2] * 0.6 + f.z * 0.4]; }
  excite = Math.max(0, excite - 0.25 / 60);
  ui.excite = excite;
}

let last = performance.now(), boardT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (window.__ddFreeze) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  tick(dt);
}
function tick(dt) {
  handleInput(dt);
  const g = game || demo;
  if (pendingReplay && performance.now() >= pendingReplay.at && game) {
    const r = pendingReplay; pendingReplay = null;
    view.startReplay(r.from, r.to, game.batterSide() > 0 ? -1 : 1, () => { if (game && game.phase === 'dead') game.phaseT = Math.max(game.phaseT, game.deadT - 0.8); view.camCut = true; });
    sayCall('replay');
  }
  if (g && !paused && !view.replay) {
    acc += dt * speed;
    let n = 0;
    while (acc >= DT && n < 40) { g.step(DT); acc -= DT; n++; }
    processEvents(g, g === game);
    if (demo && demo.over) { demo = null; startDemo(); }
  }
  if (g) {
    director(g); buildUi(g);
    boardT -= dt; if (boardT <= 0 && view.stadium) { view.stadium.updateBoard(boardInfo(g)); boardT = 0.5; }
    A.crowdLevel(0.3 + excite * 0.4);
    view.update(g, ui, dt);
  }
  hud();
}

// ------------------------------------------------------------------------------------------------ boot
$('#pauseBtn').onclick = () => { if (game && !game.over) { if (paused) { paused = false; show(null); } else pauseMenu(); } };
addEventListener('resize', () => view.resize());
addEventListener('pointerdown', () => A.wake(), { once: false });
const renderHook = () => { const g = game || demo; director(g); buildUi(g); if (view.stadium) view.stadium.updateBoard(boardInfo(g)); view.camCut = true; for (let i = 0; i < 10; i++) view.update(g, ui, 1 / 60); hud(); };
window.__dd = {
  ready: () => !!view.stadium, view, get game() { return game; }, set game(v) { game = v; },
  start: (mode, opts = {}) => { Object.assign(S, opts); startGame(mode); return game; },
  step: (n = 1) => { for (let i = 0; i < n; i++) { game.step(DT); } processEvents(game, false); },
  tick: (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) tick(dt); },
  render: () => { const g = game || demo; director(g); buildUi(g); if (view.stadium) view.stadium.updateBoard(boardInfo(g)); view.camCut = true; for (let i = 0; i < 10; i++) view.update(g, ui, 1 / 60); hud(); },
  // simulate without drawing (the replay buffer is still recorded)
  sim: (n = 1) => { for (let i = 0; i < n; i++) { game.step(DT); view.record(game, game.actors()); processEvents(game, false); } },
  setAim: (x, y) => { aim = { x, y }; },
  get _render() { return renderHook; }, ps: () => ps, setPs: (o) => { ps = o; }, input, S, menu: mainMenu, show,
};
(async () => {
  view.resize();
  await view.init();
  if (qs.get('mode')) { A.wake(); startGame(qs.get('mode')); } else mainMenu();
  requestAnimationFrame(frame);
})();
