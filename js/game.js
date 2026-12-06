// The game itself: count, outs, innings, the pitch, contact, the ball in play, nine fielders, the runners and the rules.
// It knows nothing about three.js or the DOM, so the tests can play complete CPU-versus-CPU games in node. The renderer
// reads actors() and drains ev; main.js feeds human input through the methods marked "input".
import { rng, clamp, dist2 } from './util.js';
import { BASES, BASE, DEFENSE, ZONE, PLATE_FRONT, MOUND, isFairXZ, fenceDist, inStands, MPH } from './field.js';
import { PITCHES, aimPitch, flyPitch, flyBall, pathAt, launch, G } from './physics.js';
import { swingContact, SWING_T, CONTACT_Z, BAT_ASSIST } from './batting.js';
import { choosePitch, pitchExec, batterDecision, inZone, DIFF } from './ai.js';
import { TEAMS, roster } from './teams.js';

export const DT = 1 / 120;
const CATCH_Z = -0.75; // where the catcher receives the pitch
const REACH = 2.35, JUMP_REACH = 3.25, CATCH_R = 0.85, DIVE_R = 2.5;

function newBat() { return { pa: 0, ab: 0, r: 0, h: 0, d: 0, t: 0, hr: 0, rbi: 0, bb: 0, so: 0 }; }
function newPit() { return { outs: 0, h: 0, r: 0, bb: 0, so: 0, hr: 0, np: 0 }; }

export class Game {
  constructor(o = {}) {
    this.opts = Object.assign({ away: 0, home: 1, innings: 9, mode: 'game', difficulty: 'normal', human: [false, false], seed: 1 }, o);
    this.R = rng(this.opts.seed);
    this.mode = this.opts.mode;
    this.diff = DIFF[this.opts.difficulty] || DIFF.normal;
    this.human = this.opts.human.slice();
    this.innings = this.mode === 'duel' ? (o.innings || 3) : this.opts.innings;
    this.sides = [this.opts.away, this.opts.home].map((ti, k) => {
      const team = TEAMS[ti], r = roster(team);
      const side = { k, team, hitters: r.hitters, pitchers: r.pitchers, order: 0, pIdx: k === 0 ? 1 : 0, used: new Set(), stats: new Map(), pState: new Map(), line: [], R: 0, H: 0, E: 0, lob: 0 };
      for (const p of [...r.hitters, ...r.pitchers]) side.stats.set(p.id, { bat: newBat(), pit: newPit(), p });
      side.used.add(side.pitchers[side.pIdx].id);
      return side;
    });
    this.inning = 1; this.half = 0; this.outs = 0; this.balls = 0; this.strikes = 0;
    this.bases = [null, null, null]; // runner objects standing on 1B, 2B, 3B (maintained from this.runners)
    this.runners = [];
    this.t = 0; this.phase = 'pre'; this.phaseT = 0; this.ev = []; this.over = false; this.result = null;
    this.zoneTop = ZONE.top; this.zoneBot = ZONE.bot;
    this.derby = this.mode === 'derby' ? { outs: 0, maxOuts: o.derbyOuts || 10, hr: 0, longest: 0, total: 0, swings: 0, log: [] } : null;
    this.duel = this.mode === 'duel' ? { k: 0, runs: 0, hits: 0, bb: 0 } : null;
    this.ball = { mode: 'held', p: [0, 1.5, 18.2], holder: null, spin: [0, 0, 0] };
    this.control = null; this.stick = { x: 0, z: 0 }; this.touchedStick = false;
    this.lastPlay = null; this.message = null; this.callText = null; this.replay = null;
    this.setupHalf();
  }

  // ------------------------------------------------------------------------------------------------- queries
  get batIdx() { return this.half; } // top: away (0) bats
  get fieldIdx() { return 1 - this.half; }
  pitcherOf(k) { const s = this.sides[k]; return s.pitchers[s.pIdx]; }
  batter() { const s = this.sides[this.batIdx]; return s.hitters[s.order % 9]; }
  humanBats() { return !!this.human[this.batIdx]; }
  humanFields() { return !!this.human[this.fieldIdx]; }
  batterSide() { return this.batter().bats === 'L' ? -1 : 1; }
  stat(k, p) { return this.sides[k].stats.get(p.id); }
  pState(k, p) { const s = this.sides[k]; if (!s.pState.has(p.id)) s.pState.set(p.id, { pitches: 0, runs: 0 }); return s.pState.get(p.id); }
  fatigue(k) { const p = this.pitcherOf(k), st = this.pState(k, p); return Math.max(0, (st.pitches - p.stamina * 1.05) / 30); }
  emit(type, o = {}) { this.ev.push(Object.assign({ type, t: this.t }, o)); }
  assist() { return this.humanBats() ? BAT_ASSIST[this.opts.difficulty] || BAT_ASSIST.normal : BAT_ASSIST.cpu; }

  // the nine fielders of the side in the field
  setupHalf() {
    const side = this.sides[this.fieldIdx];
    const pitcher = side.pitchers[side.pIdx];
    this.fielders = [];
    for (let pos = 1; pos <= 9; pos++) {
      const pl = pos === 1 ? pitcher : side.hitters.find((h) => h.pos === pos);
      const d = DEFENSE[pos];
      this.fielders.push({ pos, player: pl, x: d.x, z: d.z, y: 0, vx: 0, vz: 0, face: Math.atan2(-d.x, -d.z), anim: pos === 2 ? 'crouch' : 'ready', at: 0, role: 'idle', target: null, hasBall: false, hold: 0, react: 0, coverBase: -1, busy: 0, action: null });
    }
    this.runners = []; this.bases = [null, null, null];
    this.ball.mode = 'held'; this.ball.holder = this.fielders[0]; this.fielders[0].hasBall = true;
    this.newPA(true);
  }
  fielder(pos) { return this.fielders[pos - 1]; }

  newPA(first) {
    this.balls = 0; this.strikes = 0; this.buntStance = false;
    const b = this.batter();
    const h = b.height || 1.85;
    this.zoneTop = 1.06 * h / 1.85; this.zoneBot = 0.48 * h / 1.85;
    this.batterActor = { key: 'batter', player: b, x: this.batterSide() * 0.82, z: 0.32, y: 0, face: this.batterSide() > 0 ? -Math.PI / 2 : Math.PI / 2, anim: 'stance', at: 0, team: this.batIdx };
    if (!first) this.emit('pa', { batter: b });
    this.resetPositions();
    this.toPhase('pre');
  }

  // fielders back to their spots (shading for runners), runners take leads
  resetPositions() {
    for (const f of this.fielders) {
      let d = { ...DEFENSE[f.pos] };
      if (f.pos === 3 && this.bases[0] && !this.bases[1]) d = { x: BASES[1].x - 1.2, z: BASES[1].z + 0.9 }; // holding the runner
      if ((f.pos === 4 || f.pos === 6) && this.bases[0] && this.outs < 2) { d.z -= 2.2; d.x *= 0.92; } // double-play depth
      f.home = d; f.x = d.x; f.z = d.z; f.vx = f.vz = 0; f.role = 'idle'; f.target = null; f.hasBall = false; f.hold = 0; f.busy = 0; f.action = null; f.y = 0;
      f.anim = f.pos === 2 ? 'crouch' : f.pos === 1 ? 'set' : 'ready'; f.at = 0;
      f.face = Math.atan2(0 - f.x, 0.5 - f.z);
    }
    const P = this.fielder(1); P.x = 0; P.z = MOUND.z - 0.25; P.face = Math.PI; P.hasBall = true;
    this.ball.mode = 'held'; this.ball.holder = P;
    for (const r of this.runners) { r.prog = r.base < 3 ? 2.6 : 1.2; r.dir = 0; r.target = r.base; r.v = 0; r.steal = false; r.anim = 'lead'; r.mustTag = false; r.halfway = null; r.delay = 0; r.forced = false; }
    this.syncBases();
    this.control = null;
    if (this.batterActor) { this.batterActor.anim = this.buntStance && this.humanBats() ? 'bunt' : 'stance'; this.batterActor.at = 0; }
  }
  syncBases() {
    this.bases = [null, null, null];
    for (const r of this.runners) if (!r.out && !r.scored && r.base >= 1 && r.base <= 3) this.bases[r.base - 1] = r;
  }
  toPhase(p) { this.phase = p; this.phaseT = 0; this.emit('phase', { phase: p }); }

  // ------------------------------------------------------------------------------------------------- input
  // a human pitch: type, target (x, y at the plate), meter power 0..1 and accuracy error -1..1
  humanPitch(o) { if (this.phase === 'pre' && this.humanFields() && !this.pending) this.pending = o; }
  setAim(x, y) { this.aim = { x: clamp(x, -0.55, 0.55), y: clamp(y, 0.15, 1.45) }; }
  swing() {
    if (this.phase !== 'pitch' || !this.humanBats() || this.bat.swingAt != null || this.bat.bunt) return;
    this.bat.swingAt = this.pitchT; this.bat.aim = { ...(this.aim || { x: 0, y: 0.8 }) };
    this.batterActor.anim = 'swing'; this.batterActor.at = 0;
  }
  release() { // releasing the swing button very early checks the swing
    if (this.phase !== 'pitch' || this.bat.swingAt == null || this.bat.resolved) return;
    const held = this.pitchT - this.bat.swingAt;
    if (held < 0.085) { this.bat.check = held; this.batterActor.anim = 'check'; }
  }
  setBunt(on) {
    if (!this.humanBats() || (this.phase !== 'pre' && this.phase !== 'windup' && this.phase !== 'pitch')) return;
    if (this.phase === 'pitch' && this.bat && this.bat.swingAt != null) return;
    this.buntStance = on; this.batterActor.anim = on ? 'bunt' : 'stance';
    if (this.bat && this.phase === 'pitch') this.bat.bunt = on;
  }
  stickInput(x, z) { this.stick = { x, z }; if (Math.hypot(x, z) > 0.2 && this.phase === 'play') this.touchedStick = true; }
  fieldAction(a) {
    if (this.phase !== 'play' || !this.control) return;
    const f = this.control;
    this.touchedStick = true;
    if (a === 'dive' && !f.hasBall && !f.busy) { f.busy = 0.8; f.action = 'dive'; f.anim = 'dive'; f.at = 0; this.emit('dive', { f }); }
    if (a === 'jump' && !f.hasBall && !f.busy) { f.busy = 0.75; f.action = 'jump'; f.anim = 'jump'; f.at = 0; }
    if (a === 'switch') { this.switchControl(); }
  }
  throwTo(b) { // 1, 2, 3 bases, 4 home
    if (this.phase !== 'play' || !this.humanFields()) return;
    this.touchedStick = true;
    this.queuedThrow = b; // thrown as soon as the fielder has the ball in his hand
  }
  runnerCmd(c) {
    if (!this.humanBats()) return;
    if (c === 'steal' && (this.phase === 'pre' || this.phase === 'windup')) {
      const r = this.bases[1] && !this.bases[2] ? this.bases[1] : this.bases[0] && !this.bases[1] ? this.bases[0] : null;
      if (r) { r.stealCall = !r.stealCall; this.emit('note', { key: r.stealCall ? 'steal_on' : 'steal_off' }); }
      return;
    }
    if (this.phase !== 'play') return;
    for (const r of this.activeRunners()) {
      if (c === 'advance' && r.dir === 0 && r.base < 4 && !(r.mustTag && r.prog > 0)) { const nb = r.base + 1; if (nb === 4 || !this.occupiedAhead(r, nb)) { r.target = nb; r.dir = 1; r.manual = true; } }
      if (c === 'retreat' && r.dir > 0 && !r.forced && r.prog > 0) { r.target = r.base; r.dir = -1; r.manual = true; }
    }
  }

  // ------------------------------------------------------------------------------------------------- the loop
  step(dt = DT) {
    if (this.over) return;
    this.t += dt; this.phaseT += dt;
    const ph = this.phase;
    if (ph === 'pre') this.stepPre(dt);
    else if (ph === 'windup') this.stepWindup(dt);
    else if (ph === 'pitch') this.stepPitch(dt);
    else if (ph === 'play') this.stepPlay(dt);
    else if (ph === 'dead') this.stepDead(dt);
    for (const f of this.fielders) f.at += dt;
    this.batterActor.at += dt;
    for (const r of this.runners) r.at = (r.at || 0) + dt;
  }

  stepPre() {
    const fieldHuman = this.humanFields();
    if (this.phaseT < (this.mode === 'derby' ? 0.5 : 0.9)) return;
    let choice;
    if (fieldHuman && this.mode !== 'derby') { if (!this.pending) return; choice = this.pending; }
    else {
      const p = this.pitcherOf(this.fieldIdx);
      if (this.mode === 'derby') choice = { type: 'ff', tx: (this.R() - 0.5) * 0.3, ty: 0.62 + this.R() * 0.35, power: 0.75, acc: 0, bp: true };
      else choice = { ...choosePitch(this.R, p, this.balls, this.strikes, this.batterSide()), power: 0.9 + this.R() * 0.1, acc: 0 };
    }
    this.pending = null;
    this.prepPitch(choice);
    // CPU base stealing
    if (!this.humanBats() && this.mode === 'game') {
      const r = this.bases[0] && !this.bases[1] ? this.bases[0] : null;
      const cArm = this.fielder(2).player.arm;
      if (r && this.outs < 2 && r.player.speed > 66 && this.R() < (r.player.speed - 60) / 110 * (1.2 - cArm / 140)) r.stealCall = true;
    }
    this.toPhase('windup');
    this.fielder(1).anim = 'windup'; this.fielder(1).at = 0;
    this.batterActor.anim = this.buntStance && this.humanBats() ? 'bunt' : 'stance';
  }

  prepPitch(c) {
    const k = this.fieldIdx, p = this.pitcherOf(k);
    const fat = this.fatigue(k);
    const ex = pitchExec(p, c.type, fat, this.human[k] ? 0 : this.diff.cpuPitch);
    let mph = ex.mph * (0.94 + 0.06 * (c.power ?? 1));
    let sigma = ex.sigma * (this.human[k] ? 0.75 : 1) + Math.abs(c.acc || 0) * 0.22;
    if (c.bp) { mph = 72 + this.R() * 6; sigma = 0.02; }
    const hand = p.throws;
    const release = releasePoint(hand);
    let tx = c.tx + this.R.gauss() * sigma, ty = c.ty + this.R.gauss() * sigma;
    if (c.acc) { tx += (c.acc) * 0.12; ty -= Math.abs(c.acc) * 0.06; }
    const { v0, w0 } = aimPitch(c.type, release, tx, ty, mph, hand, ex.rpmScale);
    const fp = flyPitch(release, v0, w0, 1 / 400);
    const cross = fp.cross || { x: tx, y: ty, t: 0.45, v: v0 };
    let tContact = cross.t, tCatch = cross.t + 0.1;
    for (let i = 1; i < fp.pts.length; i++) {
      if (fp.pts[i - 1].p[2] > CONTACT_Z && fp.pts[i].p[2] <= CONTACT_Z) tContact = fp.pts[i].t;
      if (fp.pts[i - 1].p[2] > CATCH_Z && fp.pts[i].p[2] <= CATCH_Z) { tCatch = fp.pts[i].t; break; }
    }
    const side = this.batterSide();
    const hbp = !c.bp && cross.x * side > 0.5 && cross.x * side < 1.1 && cross.y > 0.25 && cross.y < 1.7;
    this.pitch = { type: c.type, mph, release, v0, w0, pts: fp.pts, cross, tContact, tCatch, strike: inZone(cross.x, cross.y, this.zoneTop, this.zoneBot), hbp, aimed: { x: c.tx, y: c.ty }, vp: Math.hypot(...cross.v), plateMph: Math.hypot(...cross.v) / MPH };
    this.bat = { swingAt: null, aim: null, check: null, bunt: false, resolved: false, decided: false, cpu: null };
  }

  // the windup's length: a quicker delivery from the stretch with runners on
  windupT() { return this.runners.length > 0 ? 0.85 : 1.25; }
  stepWindup() {
    const T = this.windupT();
    // runners take their secondary lead, a stealing runner breaks with the pitcher's first move from the stretch
    for (const r of this.runners) if (r.stealCall && this.phaseT > 0.1) { r.steal = true; r.stealCall = false; r.dir = 1; r.target = r.base + 1; r.anim = 'run'; r.v = 3; }
    if (this.phaseT >= T) {
      this.pitchT = 0;
      this.ball.mode = 'pitch'; this.ball.holder = null; this.fielder(1).hasBall = false;
      this.ball.spin = this.pitch.w0;
      this.fielder(1).anim = 'pitch'; this.fielder(1).at = 0;
      if (this.humanBats() && this.buntStance) this.bat.bunt = true;
      this.pState(this.fieldIdx, this.pitcherOf(this.fieldIdx)).pitches++;
      this.stat(this.fieldIdx, this.pitcherOf(this.fieldIdx)).pit.np++;
      this.emit('release', { pitch: this.pitch });
      this.toPhase('pitch');
    }
  }

  ballOnPitch(t) {
    const pts = this.pitch.pts, i = Math.min(pts.length - 2, Math.max(0, Math.floor(t * 400)));
    const a = pts[i], b = pts[i + 1], f = clamp((t - a.t) / (b.t - a.t || 1), 0, 1);
    return [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f, a.p[2] + (b.p[2] - a.p[2]) * f];
  }

  stepPitch(dt) {
    this.pitchT += dt;
    const P = this.pitch, B = this.bat;
    this.ball.p = this.ballOnPitch(this.pitchT);
    // runners on the move
    for (const r of this.runners) this.moveRunner(r, dt);
    // the CPU hitter decides once it has seen the ball for a moment
    if (!this.humanBats() && !B.decided && this.pitchT > 0.17) {
      B.decided = true;
      const d = batterDecision(this.R, this, this.batter(), P, this.diff.cpuBat * (this.human[this.fieldIdx] ? 1 : 0));
      if (d) { B.cpu = d; if (d.bunt) { B.bunt = true; B.aim = d.aim; this.batterActor.anim = 'bunt'; } }
    }
    if (B.cpu && !B.bunt && B.swingAt == null && this.pitchT >= B.cpu.swingAt) { B.swingAt = this.pitchT; B.aim = B.cpu.aim; this.batterActor.anim = 'swing'; this.batterActor.at = 0; }
    // resolve the swing when the bat reaches the zone
    if (!B.resolved && B.swingAt != null && this.pitchT >= B.swingAt + SWING_T) {
      B.resolved = true;
      if (B.check != null) {
        const went = B.check > 0.06 && this.R() < (B.check - 0.06) / 0.03;
        if (went) B.swungThrough = true; else B.checked = true;
      } else {
        const dtc = B.swingAt + SWING_T - P.tContact;
        const ballAt = this.ballOnPitch(P.tContact);
        const res = swingContact({ aim: B.aim, ball: { x: ballAt[0], y: ballAt[1] }, dt: dtc, vp: P.vp, bat: this.batter(), side: this.batterSide(), assist: this.assist(), R: this.R });
        if (res.kind === 'inplay') return this.contact(res, ballAt);
        if (res.kind === 'foultip') { B.foulTip = true; return this.endPitch('foul', true); }
        B.swungThrough = true;
        this.emit('whiff', {});
      }
    }
    if (B.bunt && !B.resolved && this.pitchT >= P.tContact) {
      B.resolved = true;
      const ballAt = this.ballOnPitch(P.tContact);
      const aim = B.aim || this.aim || { x: 0, y: 0.8 };
      // bunting at a pitch out of the zone: a human or CPU pulls the bat back when it is clearly a ball
      if (!inZone(P.cross.x, P.cross.y, this.zoneTop + 0.12, this.zoneBot - 0.1) && !this.humanBats()) B.bunt = false;
      else {
        const res = swingContact({ aim, ball: { x: ballAt[0], y: ballAt[1] }, dt: 0, vp: P.vp, bat: this.batter(), side: this.batterSide(), assist: this.assist(), R: this.R, bunt: true });
        if (res.kind === 'inplay') return this.contact(res, ballAt);
        B.swungThrough = true;
      }
    }
    if (this.pitchT >= P.tCatch) {
      this.emit('glove', { who: 'C', hard: P.mph / 100 });
      let call;
      if (B.swungThrough) call = 'strike_s';
      else if (P.hbp) call = 'hbp';
      else call = P.strike ? 'strike_c' : 'ball';
      this.endPitch(call);
    }
  }

  // the pitch is over without the ball in play
  endPitch(call, foulTip = false) {
    const P = this.pitch;
    let text = call;
    if (call === 'foul') {
      // a foul tip into the mitt on strike three is a strikeout
      if (foulTip && this.strikes === 2 && this.R() < 0.12) { call = 'strike_s'; text = 'foultip_k'; }
    }
    this.lastPitch = { type: P.type, mph: P.mph, call, x: P.cross.x, y: P.cross.y, strike: P.strike };
    this.emit('pitchResult', { call, pitch: P });
    const stealers = this.runners.filter((r) => r.steal && !r.out);
    let walk = false, k = false;
    if (call === 'ball') { this.balls++; if (this.balls >= 4) walk = true; }
    else if (call === 'strike_c' || call === 'strike_s') { this.strikes++; if (this.strikes >= 3) k = true; }
    else if (call === 'foul') { if (this.strikes < 2) this.strikes++; }
    if (this.derby) {
      if (call === 'strike_s' || call === 'foul') { this.derby.outs++; this.derby.swings++; this.derby.log.push({ hr: false }); }
      this.ball.mode = 'dead';
      this.say(call === 'foul' ? 'foul' : call === 'strike_s' ? 'derby_out' : 'take');
      return this.toDead(1.0);
    }
    if (call === 'hbp') { this.say('hbp'); return this.award(1, 'hbp'); }
    if (walk) { this.say('walk'); return this.award(1, 'bb'); }
    if (k) {
      this.say('strikeout');
      const b = this.batter();
      this.stat(this.batIdx, b).bat.so++; this.stat(this.batIdx, b).bat.ab++; this.stat(this.batIdx, b).bat.pa++;
      this.stat(this.fieldIdx, this.pitcherOf(this.fieldIdx)).pit.so++;
      if (this.duel) this.duel.k++;
      this.addOut();
      this.emit('call', { call: 'strikeout' });
      if (this.outs >= 3) return this.toDead(1.8, 'side');
      // a strikeout with a runner stealing: the catcher throws
      if (stealers.length) return this.startStealPlay(true);
      this.sides[this.batIdx].order++;
      return this.toDead(1.5, 'next');
    }
    if (call === 'foul') {
      this.say(text === 'foultip_k' ? 'strikeout' : 'foul');
      for (const r of this.runners) { r.steal = false; }
      return this.toDead(0.9, 'same');
    }
    this.say(call === 'ball' ? 'ball' : 'strike');
    if (stealers.length) return this.startStealPlay(false);
    this.ball.mode = 'held'; this.ball.holder = this.fielder(2);
    this.toDead(0.7, 'same');
  }

  // a stolen-base attempt: the catcher has the ball and the play goes on
  startStealPlay(afterK) {
    this.ball.mode = 'held'; const C = this.fielder(2); this.ball.holder = C; C.hasBall = true; C.hold = 0; C.transfer = 0.5 + (100 - C.player.arm) * 0.004;
    if (this.humanFields()) this.control = C;
    this.play = this.newPlayRecord(null);
    this.play.steal = true; this.play.afterK = afterK;
    this.assignCover(null);
    this.toPhase('play');
  }

  // walk or hit batsman: the batter to first, forced runners move up
  award(n, why) {
    const b = this.batter(), st = this.stat(this.batIdx, b);
    st.bat.pa++; if (why === 'bb') st.bat.bb++;
    this.stat(this.fieldIdx, this.pitcherOf(this.fieldIdx)).pit.bb++;
    if (this.duel) this.duel.bb++;
    // forced advances
    const occ = [!!this.bases[0], !!this.bases[1], !!this.bases[2]];
    let runs = 0;
    if (occ[0]) { if (occ[1]) { if (occ[2]) { this.score(this.bases[2], false); runs++; } this.bases[1].base = 3; } this.bases[0].base = 2; }
    this.runners = this.runners.filter((r) => !r.scored);
    const r = this.makeRunner(b, 1); this.runners.push(r);
    for (const x of this.runners) x.startBase = x.base;
    st.bat.rbi += runs;
    this.syncBases();
    this.sides[this.batIdx].order++;
    this.emit('call', { call: why });
    this.toDead(1.4, 'next');
  }

  makeRunner(player, base) { return { key: 'r' + player.id, player, base, startBase: base, prog: 0, dir: 0, target: base, v: 0, forced: false, out: false, scored: false, mustTag: false, halfway: null, delay: 0, anim: 'idle', at: 0, team: this.batIdx }; }

  // ------------------------------------------------------------------------------------------------- contact
  contact(res, ballAt) {
    const side = this.batterSide();
    if (this.derby && !res.bunt) res.ev *= 1.07; // a livelier derby ball, as in exhibition contests
    this.emit('contact', { ev: res.ev, quality: res.quality, bunt: !!res.bunt, la: res.la, spray: res.spray });
    const p0 = [ballAt[0], ballAt[1], CONTACT_Z + 0.05];
    const L = launch(p0, res.ev, res.la, res.spray, res.back, res.side);
    const path = flyBall(L.p, L.v, L.w);
    this.ball.mode = 'batted'; this.ball.path = path; this.ball.bt = 0; this.ball.spin = L.w; this.ball.landed = false;
    this.lastHit = { ev: res.ev / MPH, la: res.la * 180 / Math.PI, spray: res.spray * 180 / Math.PI, dist: null, quality: res.quality };
    const hrEv = path.ev.find((e) => e.type === 'hr');
    const land = path.ev.find((e) => e.type === 'land' || e.type === 'hr' || e.type === 'stands');
    if (land) this.lastHit.dist = Math.hypot(land.x, land.z);
    if (hrEv) { // extrapolate the full carry for the distance readout
      const last = path.pts[path.pts.length - 1].p; this.lastHit.dist = Math.hypot(last[0], last[2]);
    }
    this.batterActor.anim = res.bunt ? 'buntHit' : 'swing';
    this.play = this.newPlayRecord(path);
    this.play.contactType = res.bunt ? 'bunt' : res.la < 0.17 ? 'ground' : res.la < 0.44 ? 'line' : res.la < 0.87 ? 'fly' : 'pop';
    if (this.derby) { this.toPhase('play'); return; }
    // the batter becomes a runner
    const br = this.makeRunner(this.batter(), 0); br.batter = true; br.target = 1; br.dir = 1; br.delay = res.bunt ? 0.15 : 0.32; br.forced = true; br.anim = 'run';
    this.runners.push(br);
    this.batterRunner = br;
    this.computeForces();
    for (const r of this.runners) { r.steal = false; }
    this.assignCover(path);
    for (const r of this.runners) if (!r.batter) this.decideRunner(r, true);
    this.control = this.humanFields() ? this.fielders.find((f) => f.role === 'chase') : null;
    this.touchedStick = false; this.queuedThrow = null;
    this.toPhase('play');
  }

  newPlayRecord(path) {
    return { path, fair: null, landed: false, caught: false, errors: 0, outs: [], runs: [], startOuts: this.outs, fc: false, batterOut: false, hr: false, grd: false, t: 0, idle: 0, closeCalls: new Set() };
  }

  // A runner is forced if every base behind him is occupied by a forced runner (the batter-runner is always forced).
  computeForces() {
    const act = this.activeRunners();
    for (const r of act) r.forced = false;
    const br = act.find((r) => r.batter);
    if (!br || (this.play && this.play.caught)) return;
    br.forced = true; br.forceBase = 1;
    for (let b = 1; b <= 3; b++) {
      const r = act.find((x) => !x.batter && (x.startBase ?? x.base) === b);
      if (!r) break;
      r.forced = true; r.forceBase = b + 1;
    }
  }
  activeRunners() { return this.runners.filter((r) => !r.out && !r.scored); }
  occupiedAhead(r, nb) { return this.activeRunners().some((o) => o !== r && (o.base === nb || (o.base === nb - 1 && o.prog > 0 && o.dir >= 0 && o.target >= nb))); }

  // ------------------------------------------------------------------------------------------------- fielding plan
  // Earliest time a fielder can reach the ball's path (null if never before it stops).
  intercept(f, path, now, reactT) {
    const vmax = 6.6 + f.player.speed * 0.021;
    const nearWall = (p) => Math.hypot(p[0], p[2]) > fenceDist(Math.atan2(p[0], p[2])) - 3.2;
    const end = path.pts[path.pts.length - 1].t;
    for (let t = Math.max(now, 0.1); t <= end; t += 0.05) {
      const p = pathAt(path, t);
      const reach = nearWall(p) ? JUMP_REACH : REACH;
      if (p[1] > reach) continue;
      if (inStands(p[0], p[2])) continue;
      const d = Math.max(0, Math.hypot(p[0] - f.x, p[2] - f.z) - CATCH_R * 0.8);
      const tn = now + reactT + runTime(d, vmax);
      if (tn <= t) return { t, p, air: !this.ballLandedBy(path, t) };
    }
    const p = path.pts[path.pts.length - 1].p;
    if (inStands(p[0], p[2])) return null;
    const d = Math.hypot(p[0] - f.x, p[2] - f.z);
    return { t: Math.max(end, now + reactT + runTime(d, vmax)), p, air: false };
  }
  ballLandedBy(path, t) { const l = path.ev.find((e) => e.type === 'land'); return l && l.t <= t; }

  assignCover(path) {
    const F = this.fielders;
    for (const f of F) { f.role = 'idle'; f.target = null; f.coverBase = -1; f.react = 0.12 + (100 - f.player.field) * 0.0025 + (this.human[this.fieldIdx] ? 0 : -this.diff.cpuField * 0.002); }
    let chase = null;
    if (path) {
      let best = null;
      for (const f of F) {
        const ic = this.intercept(f, path, 0, f.react);
        f.ic = ic;
        if (ic && (!best || ic.t < best.ic.t - (f.pos === 1 ? 0.25 : 0))) best = f; // the pitcher yields
      }
      chase = best;
      if (chase) { chase.role = 'chase'; chase.target = { x: chase.ic.p[0], z: chase.ic.p[2] }; }
    }
    const spray = path ? Math.atan2(path.pts[Math.min(30, path.pts.length - 1)].p[0], path.pts[Math.min(30, path.pts.length - 1)].p[2]) : 0;
    const free = (pos) => { const f = this.fielder(pos); return f.role === 'idle' ? f : null; };
    const cover = (b, ...cands) => { for (const c of cands) { const f = free(c); if (f) { f.role = 'cover'; f.coverBase = b; f.target = { x: BASES[b].x, z: BASES[b].z }; return f; } } return null; };
    cover(1, 3, 4, 1);
    if (spray < 0) cover(2, 6, 4); else cover(2, 4, 6);
    cover(3, 5, 6, 1);
    cover(0, 2, 1);
    // outfielders back up the play; the pitcher backs up third or home on a hit to the outfield
    const ballPt = chase && chase.ic ? chase.ic.p : [0, 0, 30];
    const deep = Math.hypot(ballPt[0], ballPt[2]) > 40;
    for (const pos of [7, 8, 9]) {
      const f = free(pos); if (!f) continue;
      f.role = 'backup';
      const bx = ballPt[0] * 1.12, bz = ballPt[2] * 1.12;
      const d = Math.hypot(bx - f.x, bz - f.z);
      f.target = d < 30 || deep ? { x: bx + (f.x - bx) * 0.25, z: bz + (f.z - bz) * 0.25 } : { x: f.home.x, z: f.home.z };
    }
    // a cutoff man between the ball and the infield on a ball to the outfield
    if (deep) {
      const cut = free(spray > 0 ? 6 : 4) || free(spray > 0 ? 4 : 6) || free(3);
      if (cut) { cut.role = 'cutoff'; cut.target = { x: ballPt[0] * 0.5, z: ballPt[2] * 0.55 }; }
      const P = free(1); if (P) { P.role = 'backup'; P.target = { x: 4, z: -5 }; }
    }
    for (const f of F) if (f.role === 'idle') f.target = { x: f.home.x, z: f.home.z };
  }

  switchControl() {
    if (!this.control) return;
    const bp = this.ball.p;
    const others = this.fielders.filter((f) => f !== this.control).sort((a, b) => dist2(a.x, a.z, bp[0], bp[2]) - dist2(b.x, b.z, bp[0], bp[2]));
    this.control = others[0];
  }

  // ------------------------------------------------------------------------------------------------- the ball in play
  stepPlay(dt) {
    const pl = this.play; pl.t += dt;
    const ball = this.ball;
    // ---- the ball
    if (ball.mode === 'batted') {
      const t0 = ball.bt; ball.bt += dt; const t1 = ball.bt;
      ball.p = pathAt(ball.path, t1);
      for (const e of ball.path.ev) if (e.t > t0 && e.t <= t1) this.pathEvent(e);
      if (this.phase !== 'play') return;
      // a ball still to be judged that rolls past first or third base is judged where it passes
      if (pl.fair === null && pl.landed && Math.hypot(ball.p[0], ball.p[2]) > BASE + 0.6) this.judge(ball.p[0], ball.p[2]);
      if (this.phase !== 'play') return;
    } else if (ball.mode === 'thrown') {
      const T = ball.thr; T.t += dt;
      const f = clamp(T.t / T.T, 0, 1);
      ball.p = [T.a[0] + (T.b[0] - T.a[0]) * f, T.a[1] + (T.b[1] - T.a[1]) * f + Math.sin(f * Math.PI) * T.arc, T.a[2] + (T.b[2] - T.a[2]) * f];
      if (f >= 1) this.throwArrives();
    } else if (ball.mode === 'held' && ball.holder) {
      const h = ball.holder; ball.p = [h.x + Math.sin(h.face) * 0.3, 1.2 + h.y, h.z + Math.cos(h.face) * 0.3];
    }
    if (this.derby) return this.stepDerbyPlay();
    // ---- fielders
    for (const f of this.fielders) this.moveFielder(f, dt);
    if (ball.mode === 'batted') this.tryField();
    if (this.phase !== 'play') return;
    // the fielder with the ball
    if (ball.mode === 'held' && ball.holder) this.holderThink(ball.holder, dt);
    if (this.phase !== 'play') return;
    // ---- runners
    for (const r of this.activeRunners()) this.moveRunner(r, dt);
    this.checkOuts();
    if (this.phase !== 'play') return;
    // ---- is it over?
    const moving = this.activeRunners().some((r) => r.dir !== 0 || r.prog > 0.05);
    const held = ball.mode === 'held';
    if (held && !moving) pl.idle += dt; else pl.idle = 0;
    if (pl.idle > 0.6 || pl.t > 28) this.endPlay();
  }

  stepDerbyPlay() {
    const pl = this.play, b = this.ball;
    const done = b.bt > b.path.pts[b.path.pts.length - 1].t + 0.3 || pl.t > 7;
    if (pl.fair === false && pl.t > 1.2) return this.derbyResult(false);
    if (done) this.derbyResult(!!b.path.hr && pl.fair !== false);
  }
  derbyResult(hr) {
    const d = this.derby; d.swings++;
    const dist = this.lastHit ? this.lastHit.dist : 0;
    if (hr) { d.hr++; d.total += dist; d.longest = Math.max(d.longest, dist); this.say('homer'); this.emit('hr', { dist }); }
    else { d.outs++; this.say('derby_out'); }
    d.log.push({ hr, dist });
    this.ball.mode = 'dead';
    this.toDead(hr ? 2.4 : 1.2);
  }

  pathEvent(e) {
    const pl = this.play;
    if (e.type === 'land') {
      pl.landed = true; this.ball.landed = true;
      this.emit('bounce', { x: e.x, z: e.z, v: e.vy });
      const r = Math.hypot(e.x, e.z);
      if (r > BASE + 1.5 || !isFairXZ(e.x, e.z) && r > BASE * 0.95) this.judge(e.x, e.z);
      if (!this.derby && this.phase === 'play') for (const rr of this.activeRunners()) this.decideRunner(rr, false);
    } else if (e.type === 'bounce') this.emit('bounce', { x: e.x, z: e.z, v: e.vy, soft: true });
    else if (e.type === 'wall') this.emit('wall', { x: e.x, y: e.y, z: e.z });
    else if (e.type === 'pole') this.emit('pole', {});
    else if (e.type === 'hr') { if (!this.derby) this.homeRun(); else { pl.fair = true; } }
    else if (e.type === 'grd') { if (!this.derby) this.groundRule(); else pl.fair = true; }
    else if (e.type === 'stands') {
      if (pl.landed && pl.fair !== false && isFairXZ(this.ball.p[0], this.ball.p[2])) this.groundRule();
      else if (pl.fair === null || pl.fair === false) { pl.fair = false; this.foulBall(); }
    } else if (e.type === 'stop') { if (pl.fair === null) this.judge(e.x, e.z); }
  }

  judge(x, z) {
    const pl = this.play; if (pl.fair !== null) return;
    pl.fair = isFairXZ(x, z);
    if (!pl.fair) this.foulBall(); else this.emit('fair', {});
  }

  foulBall() {
    const pl = this.play; pl.fair = false;
    this.emit('call', { call: 'foul' });
    if (this.derby) return;
    // undo the play: runners back where they were, the batter still at the plate
    this.runners = this.runners.filter((r) => !r.batter);
    for (const r of this.runners) { r.prog = 0; r.dir = 0; r.target = r.base; }
    this.ball.mode = 'dead';
    this.lastPitch = { type: this.pitch.type, mph: this.pitch.mph, call: 'foul', x: this.pitch.cross.x, y: this.pitch.cross.y, strike: this.pitch.strike };
    if (this.strikes < 2) this.strikes++;
    this.say('foul');
    this.toDead(1.1, 'same');
  }

  homeRun() {
    const pl = this.play; pl.hr = true; pl.fair = true;
    const runs = this.activeRunners();
    let n = 0;
    for (const r of runs) { this.score(r, true); n++; }
    const b = this.batter(), st = this.stat(this.batIdx, b).bat;
    st.pa++; st.ab++; st.h++; st.hr++; st.rbi += n;
    const ps = this.stat(this.fieldIdx, this.pitcherOf(this.fieldIdx)).pit; ps.h++; ps.hr++;
    this.sides[this.batIdx].H++;
    this.runners = [];
    this.syncBases();
    this.sides[this.batIdx].order++;
    this.say(n === 4 ? 'grandslam' : 'homer');
    this.emit('hr', { runs: n, dist: this.lastHit && this.lastHit.dist });
    this.emit('call', { call: 'hr' });
    this.toDead(4.6, 'next');
  }

  groundRule() {
    // a fair ball that bounces into the seats: two bases for everyone
    const pl = this.play; pl.grd = true;
    for (const r of this.activeRunners()) { const nb = Math.min(4, (r.batter ? 0 : r.startBase ?? r.base) + 2); r.base = nb; r.prog = 0; r.dir = 0; r.target = nb; if (nb >= 4) this.score(r, true); }
    this.say('grd');
    this.endPlay(true);
  }

  // A fielder gets to the ball: catch in the air, field it on the ground, or boot it.
  tryField() {
    const b = this.ball, p = b.p, pl = this.play;
    if (b.noCatch > 0) { b.noCatch -= DT; return; }
    for (const f of this.fielders) {
      if (f.busy > 0 && f.action === 'recover') continue;
      const reachH = f.action === 'jump' ? JUMP_REACH : f.action === 'dive' ? 1.2 : REACH;
      const r = f.action === 'dive' ? DIVE_R * (0.5 + 0.5 * clamp(f.at / 0.25, 0, 1)) : CATCH_R;
      const d = Math.hypot(p[0] - f.x, p[2] - f.z);
      if (d > r || p[1] > reachH) continue;
      if (inStands(f.x, f.z)) continue;
      // chance of an error
      const hard = Math.hypot(...pathVel(b.path, b.bt));
      let pe = 0.003 + (100 - f.player.field) * 0.00012 + Math.max(0, hard - 32) * 0.0012;
      if (f.action === 'dive') pe += 0.22; if (f.action === 'jump') pe += 0.3;
      if (!pl.landed && f.role !== 'chase' && f.action !== 'dive') pe += 0.01;
      if (this.R() < pe) { this.bobble(f); return; }
      const air = !pl.landed;
      if (!air && pl.fair === null) { if (!isFairXZ(p[0], p[2])) return this.foulBall(); pl.fair = true; this.emit('fair', {}); }
      b.mode = 'held'; b.holder = f; f.hasBall = true; f.hold = 0;
      if (this.humanFields()) this.control = f;
      f.transfer = 0.42 + (100 - f.player.field) * 0.004 + (air ? 0.15 : 0);
      f.anim = air ? (f.action === 'dive' ? 'diveCatch' : f.action === 'jump' ? 'jumpCatch' : 'catch') : (f.action === 'dive' ? 'diveCatch' : 'field'); f.at = 0;
      if (f.action === 'dive') { f.busy = 0.7; f.transfer += 0.55; f.action = 'recover'; }
      this.emit('glove', { who: f.pos, air });
      if (air) return this.flyCaught(f);
      return;
    }
  }

  bobble(f) {
    const b = this.ball, pl = this.play;
    pl.errors++; this.sides[this.fieldIdx].E++;
    pl.errorBy = f;
    this.emit('error', { f });
    const a = this.R() * Math.PI * 2, sp = 2 + this.R() * 4;
    const L = { p: [b.p[0], Math.max(0.3, b.p[1]), b.p[2]], v: [Math.sin(a) * sp, 1.5, Math.cos(a) * sp], w: [0, 0, 0] };
    b.path = flyBall(L.p, L.v, L.w); b.bt = 0; b.noCatch = 0.35;
    if (!pl.landed) { pl.landed = true; this.ball.landed = true; }
    if (pl.fair === null) pl.fair = isFairXZ(f.x, f.z);
    f.busy = 0.5; f.action = 'recover'; f.anim = 'stumble'; f.at = 0;
    this.assignChaseOnly();
    for (const r of this.activeRunners()) this.decideRunner(r, false);
  }
  assignChaseOnly() {
    let best = null;
    for (const f of this.fielders) { const ic = this.intercept(f, this.ball.path, this.ball.bt, 0.15); f.ic = ic; if (ic && (!best || ic.t < best.ic.t)) best = f; }
    for (const f of this.fielders) if (f.role === 'chase') { f.role = 'backup'; }
    if (best) { best.role = 'chase'; best.target = { x: best.ic.p[0], z: best.ic.p[2] }; if (this.humanFields()) this.control = best; }
  }

  flyCaught(f) {
    const pl = this.play; pl.caught = true;
    const b = this.batter();
    this.say(f.anim === 'diveCatch' ? 'divingcatch' : f.anim === 'jumpCatch' ? 'robbed' : 'flyout');
    this.emit('catch', { f, dive: f.anim === 'diveCatch', jump: f.anim === 'jumpCatch' });
    const br = this.batterRunner; if (br) { br.out = true; br.dir = 0; }
    pl.batterOut = true;
    this.emit('call', { call: 'out', x: f.x, z: f.z });
    this.recordOut(br, 'fly');
    if (this.phase !== 'play') return;
    this.computeForces();
    // runners must go back and tag their base; runners already on their base may tag up
    for (const r of this.activeRunners()) {
      r.halfway = null;
      if (r.prog > 0.05) { r.mustTag = true; r.target = r.base; r.dir = -1; r.v = Math.min(r.v, 2); }
      else { r.mustTag = false; this.decideTagUp(r, f); }
    }
  }

  // ------------------------------------------------------------------------------------------------- movement
  moveFielder(f, dt) {
    if (f.busy > 0) { f.busy -= dt; if (f.action === 'dive') { const s = Math.max(0, 5.5 - f.at * 8); f.x += Math.sin(f.face) * s * dt; f.z += Math.cos(f.face) * s * dt; } if (f.action === 'jump') f.y = Math.max(0, Math.sin(clamp(f.at / 0.7, 0, 1) * Math.PI) * 0.75); if (f.busy <= 0) { f.y = 0; if (f.action === 'dive') { f.action = 'recover'; f.busy = 0.55; f.anim = 'getup'; f.at = 0; } else f.action = null; } return; }
    if (f.hasBall) return; // the fielder with the ball is moved by holderThink
    const vmax = 6.6 + f.player.speed * 0.021;
    let tx = null, tz = null;
    const human = this.control === f && this.humanFields() && this.touchedStick && !f.hasBall;
    if (human) {
      const s = this.stick, m = Math.hypot(s.x, s.z);
      if (m > 0.15) { f.vx = s.x / Math.max(1, m) * vmax; f.vz = s.z / Math.max(1, m) * vmax; } else { f.vx *= 0.7; f.vz *= 0.7; }
      this.autoDive(f);
    } else {
      // AI: re-aim at the ball every so often
      if (f.role === 'chase' && this.ball.mode === 'batted' && Math.floor(this.play.t * 4) !== Math.floor((this.play.t - dt) * 4)) {
        const ic = this.intercept(f, this.ball.path, this.ball.bt, 0); if (ic) { f.ic = ic; f.target = { x: ic.p[0], z: ic.p[2] }; }
      }
      if (f.role === 'chase' && this.ball.mode === 'batted') this.autoDive(f);
      if (f.role === 'cover' && f.coverBase >= 0) f.target = { x: BASES[f.coverBase].x + (f.coverBase === 1 ? -0.3 : 0), z: BASES[f.coverBase].z };
      if (f.target) { tx = f.target.x; tz = f.target.z; }
      if (f.react > 0 && this.play && this.play.t < f.react) tx = null;
      if (tx != null) {
        const dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
        if (d > 0.08) { const sp = Math.min(vmax, d * 4); f.vx += (dx / d * sp - f.vx) * Math.min(1, dt * 6); f.vz += (dz / d * sp - f.vz) * Math.min(1, dt * 6); }
        else { f.vx *= 0.5; f.vz *= 0.5; }
      } else { f.vx *= 0.8; f.vz *= 0.8; }
    }
    f.x += f.vx * dt; f.z += f.vz * dt;
    // the fence and the stands stop him
    const r = Math.hypot(f.x, f.z), fd = fenceDist(Math.atan2(f.x, f.z)) - 0.5;
    if (r > fd) { f.x *= fd / r; f.z *= fd / r; }
    const sp = Math.hypot(f.vx, f.vz);
    const bp = this.ball.p;
    if (sp > 0.6) { f.face = Math.atan2(f.vx, f.vz); if (!f.hasBall || f.hold > (f.transfer || 0)) { f.anim = sp > 4.5 ? 'sprint' : 'run'; } }
    else if (!f.hasBall && !['catch', 'field', 'throw', 'diveCatch', 'jumpCatch', 'getup'].includes(f.anim) || (['catch', 'field', 'throw'].includes(f.anim) && f.at > 0.8)) {
      f.face = Math.atan2(bp[0] - f.x, bp[2] - f.z); f.anim = f.pos === 2 && this.play && this.play.t < 0.6 ? 'crouch' : 'ready';
    }
  }

  // a CPU fielder (or a human's fielder on assist) dives or jumps when the ball is just out of reach
  autoDive(f) {
    const b = this.ball; if (b.mode !== 'batted' || f.busy > 0) return;
    const human = this.control === f && this.humanFields() && this.touchedStick;
    const look = 0.22;
    const p = pathAt(b.path, b.bt + look);
    const d = Math.hypot(p[0] - f.x, p[2] - f.z);
    const nearWall = Math.hypot(f.x, f.z) > fenceDist(Math.atan2(f.x, f.z)) - 2.5;
    if (nearWall && p[1] > REACH && p[1] < JUMP_REACH + 0.2 && d < 1.6 && (!human || this.opts.difficulty === 'easy')) { f.busy = 0.75; f.action = 'jump'; f.anim = 'jump'; f.at = 0; return; }
    if (human && this.opts.difficulty !== 'easy') return;
    // dive only when the ball is about to go by and running cannot get there
    const vmax = 6.6 + f.player.speed * 0.021;
    let best = null;
    for (let k = 1; k <= 8; k++) {
      const q = pathAt(b.path, b.bt + k * 0.05); if (q[1] > 1.5) continue;
      const gap = Math.hypot(q[0] - f.x, q[2] - f.z) - vmax * Math.max(0, k * 0.05 - 0.08);
      if (!best || gap < best.gap) best = { gap, q, k };
    }
    if (best && best.k <= 4 && best.gap > CATCH_R && best.gap < DIVE_R * 0.92) { f.face = Math.atan2(best.q[0] - f.x, best.q[2] - f.z); f.busy = 0.8; f.action = 'dive'; f.anim = 'dive'; f.at = 0; this.emit('dive', { f }); }
  }

  moveRunner(r, dt) {
    if (r.out || r.scored) return;
    if (r.delay > 0) { r.delay -= dt; return; }
    const vmax = (r.trot ? 5 : 6.4 + r.player.speed * 0.022);
    if (r.dir > 0) {
      r.v = Math.min(vmax, r.v + 5.5 * dt);
      let lim = BASE;
      if (r.halfway != null) lim = r.halfway;
      r.prog += r.v * dt;
      r.anim = 'run';
      if (r.halfway != null && r.prog >= lim) { r.prog = lim; r.v = 0; r.anim = 'lead'; return; }
      if (r.prog >= BASE) {
        r.base++; r.prog = 0;
        if (r.base >= 4) { this.score(r, false); return; }
        this.emit('touch', { r, base: r.base });
        this.closeCall(r, r.base);
        if (r.base >= r.target) { r.dir = 0; r.v = 0; r.anim = 'idle'; if (this.phase === 'play') this.decideRunner(r, false); }
      }
    } else if (r.dir < 0) {
      r.v = Math.min(vmax * 0.9, r.v + 5 * dt);
      r.prog -= r.v * dt; r.anim = 'runBack';
      if (r.prog <= 0) { r.prog = 0; r.dir = 0; r.v = 0; r.anim = 'idle'; if (r.mustTag) { r.mustTag = false; if (this.play && this.play.caught) this.decideTagUp(r, this.ball.holder); } }
    } else if (this.phase === 'play' && r.prog > 0 && r.halfway == null && !r.mustTag) {
      // stranded between bases: go back
      r.target = r.base; r.dir = -1;
    }
  }

  // A runner's position on the diamond.
  runnerPos(r) {
    const a = BASES[r.base % 4], b = BASES[(r.base + 1) % 4], f = r.prog / BASE;
    let x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
    if (r.base === 0 && r.prog === 0 && r.batter) { x = this.batterActor.x; z = this.batterActor.z; }
    // leads are taken toward the outfield side of the line a little
    return { x, z };
  }

  // Decide where a runner goes. initial = at the moment of contact.
  decideRunner(r, initial) {
    if (r.out || r.scored || r.manual) return;
    const pl = this.play; if (!pl) return;
    const twoOut = this.outs >= 2;
    const inAir = this.ball.mode === 'batted' && !pl.landed && pl.path;
    if (r.forced && r.base < (r.forceBase || 1) && (r.dir === 0 || r.target <= r.base) && !pl.caught) {
      const nb = r.base + 1;
      if (inAir && !twoOut && !r.batter) { r.target = nb; r.dir = 1; r.halfway = this.halfwayFor(r); return; }
      r.target = nb; r.dir = 1; r.halfway = null; return;
    }
    if (inAir && !twoOut) {
      if (r.batter) return;
      // tag up from third on a deep fly, otherwise go part of the way
      const chase = this.fielders.find((f) => f.role === 'chase');
      const depth = chase && chase.ic ? Math.hypot(chase.ic.p[0], chase.ic.p[2]) : 0;
      if (r.base === 3 && depth > 62 && chase.ic.air) { r.tagging = true; r.target = 3; r.dir = 0; r.halfway = null; return; }
      if (r.base === 2 && depth > 80 && chase && chase.ic && chase.ic.air) { r.tagging = true; r.target = 2; r.dir = 0; return; }
      r.target = r.base + 1; r.dir = 1; r.halfway = this.halfwayFor(r); return;
    }
    if (initial && pl.contactType === 'ground' && !r.forced && !twoOut) {
      // a runner on second goes on a ground ball to the right side; a runner on third holds on a ground ball
      const sp = pl.path ? Math.atan2(pl.path.pts[Math.min(20, pl.path.pts.length - 1)].p[0], pl.path.pts[Math.min(20, pl.path.pts.length - 1)].p[2]) : 0;
      if (r.base === 2 && sp < -0.1 && !this.bases[2]) { r.target = 3; r.dir = 1; } else { r.target = r.base; r.dir = r.prog > 0 ? -1 : 0; }
      return;
    }
    r.halfway = null;
    // take the next base if the ball cannot beat him there
    const goFor = r.dir > 0 && r.target > r.base ? r.target : r.base + 1;
    if (goFor > 4) return;
    if (goFor < 4 && this.occupiedAhead(r, goFor) && !this.activeRunners().some((o) => o !== r && o.base === goFor && o.dir > 0)) { if (r.dir > 0 && r.target > r.base) { /* keep going to the base already chosen */ } else { r.target = r.base; r.dir = r.prog > 0 ? -1 : 0; } return; }
    const tRun = (BASE * (goFor - r.base) - r.prog) / (6.4 + r.player.speed * 0.022) + (r.dir > 0 ? 0 : 0.35);
    const tBall = this.ballEta(goFor === 4 ? 0 : goFor);
    const margin = (twoOut ? 0.15 : 0.45) + (goFor === 4 ? -0.1 : 0) + (r.batter && goFor === 1 ? -9 : 0);
    if (tRun + margin < tBall || (r.batter && goFor === 1)) { r.target = goFor; r.dir = 1; }
    else if (r.dir > 0 && r.target > r.base && r.prog > BASE * 0.5) { /* committed */ }
    else { r.target = r.base; r.dir = r.prog > 0.05 ? -1 : 0; }
  }
  halfwayFor(r) { return r.base === 2 ? 7 : r.base === 1 ? 9 : 4; }
  decideTagUp(r, catcher) {
    if (r.out || r.scored || r.base >= 4) return;
    if (r.manual) return;
    const nb = r.base + 1;
    if (this.outs >= 3) return;
    if (nb < 4 && this.occupiedAhead(r, nb)) return;
    const tRun = BASE / (6.4 + r.player.speed * 0.022) + 0.25;
    const tBall = this.ballEta(nb === 4 ? 0 : nb);
    if (tRun + 0.2 < tBall) { r.target = nb; r.dir = 1; r.tagging = false; this.emit('note', { key: 'tagup' }); }
  }

  // How long until the defence can have the ball at base b.
  ballEta(b) {
    const B = BASES[b], ball = this.ball;
    const thr = (f) => 27 + f.player.arm * 0.13;
    if (ball.mode === 'held' && ball.holder) { const h = ball.holder; return Math.max(0, (h.transfer || 0.4) - h.hold) + Math.hypot(B.x - h.x, B.z - h.z) / thr(h) + 0.15; }
    if (ball.mode === 'thrown') { const T = ball.thr; const rem = T.T - T.t; const tb = BASES[T.base ?? 0]; return rem + (T.base === b ? 0 : Math.hypot(B.x - tb.x, B.z - tb.z) / 33 + 0.5); }
    if (ball.mode === 'batted') {
      const f = this.fielders.find((x) => x.role === 'chase') || this.fielders[0];
      const ic = f.ic || { t: ball.bt + 2, p: ball.p };
      return Math.max(0, ic.t - ball.bt) + 0.6 + Math.hypot(B.x - ic.p[0], B.z - ic.p[2]) / thr(f);
    }
    return 99;
  }

  // ------------------------------------------------------------------------------------------------- the fielder with the ball
  holderThink(h, dt) {
    h.hold += dt;
    if (h.hold < (h.transfer || 0.4)) { h.vx *= 0.8; h.vz *= 0.8; return; }
    const human = this.humanFields() && (this.touchedStick || this.opts.difficulty === 'hard');
    if (this.queuedThrow != null && this.humanFields()) { const b = this.queuedThrow; this.queuedThrow = null; return this.doThrow(h, b === 4 ? 0 : b); }
    const autoAfter = this.opts.difficulty === 'easy' ? 0.35 : this.opts.difficulty === 'normal' ? 1.0 : 2.2;
    if (human && h.hold < (h.transfer || 0.4) + autoAfter) {
      // the human may run with the ball to a base
      if (this.control === h) {
        const s = this.stick, m = Math.hypot(s.x, s.z), vmax = 6.6 + h.player.speed * 0.021;
        if (m > 0.15) { h.vx = s.x / Math.max(1, m) * vmax; h.vz = s.z / Math.max(1, m) * vmax; h.x += h.vx * dt; h.z += h.vz * dt; h.face = Math.atan2(h.vx, h.vz); h.anim = 'run'; return; }
      }
      return;
    }
    const plan = this.planThrow(h);
    if (plan.kind === 'throw') this.doThrow(h, plan.base);
    else if (plan.kind === 'run') {
      const B = BASES[plan.base]; const dx = B.x - h.x, dz = B.z - h.z, d = Math.hypot(dx, dz), vmax = 6.6 + h.player.speed * 0.021;
      if (d > 0.3) { h.vx = dx / d * vmax; h.vz = dz / d * vmax; h.x += h.vx * dt; h.z += h.vz * dt; h.face = Math.atan2(dx, dz); h.anim = 'run'; }
    } else if (plan.kind === 'chase') {
      const p = this.runnerPos(plan.r); const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz), vmax = 6.6 + h.player.speed * 0.021;
      if (d > 0.3) { h.vx = dx / d * vmax; h.vz = dz / d * vmax; h.x += h.vx * dt; h.z += h.vz * dt; h.face = Math.atan2(dx, dz); h.anim = 'run'; }
    } else { h.vx = h.vz = 0; if (h.anim === 'run' || h.anim === 'sprint') h.anim = 'ready'; }
  }

  // Where to go with the ball: get the lead runner if possible, else the sure out, else hold the runners.
  planThrow(h) {
    const act = this.activeRunners().filter((r) => r.dir !== 0 || r.prog > 0.3 || r.mustTag);
    const thrSp = 27 + h.player.arm * 0.13;
    let best = null;
    for (const r of act) {
      let b = r.dir < 0 || r.mustTag ? r.base : r.target; if (b > 4) continue;
      const bi = b % 4;
      const B = BASES[bi];
      const remain = r.dir < 0 || r.mustTag ? r.prog : BASE * (b - r.base) - r.prog;
      const tR = remain / Math.max(4, (6.4 + r.player.speed * 0.022)) + (r.delay || 0);
      const dHolder = Math.hypot(B.x - h.x, B.z - h.z);
      // step on the bag / tag him ourselves if we are right there
      if (dHolder < 7 && dHolder / 7 < tR - 0.1) { const v = 10 + b + (r.forced || r.mustTag ? 2 : 0); if (!best || v > best.v) best = { kind: 'run', base: bi, v }; continue; }
      const cov = this.coverFor(bi, h);
      const tCov = cov ? Math.hypot(B.x - cov.x, B.z - cov.z) / 7.5 : 9;
      const tThrow = dHolder / thrSp + 0.1;
      const tBall = Math.max(tThrow, tCov) + (r.forced || r.mustTag ? 0.05 : 0.25);
      if (tBall < tR) { const v = b + (r.forced || r.mustTag ? 2 : 0) + (tR - tBall); if (!best || v > best.v) best = { kind: 'throw', base: bi, v }; }
    }
    if (best) return best;
    // a runner caught between bases near the fielder: run him down
    for (const r of act) { const p = this.runnerPos(r); if (r.prog > 2 && r.prog < BASE - 2 && Math.hypot(p.x - h.x, p.z - h.z) < 9) return { kind: 'chase', r }; }
    // nobody to get: get the ball back to the infield
    const fromMound = Math.hypot(h.x - MOUND.x, h.z - MOUND.z);
    if (fromMound > 26) {
      // throw to the base ahead of the lead runner, so nobody takes another
      const lead = act.slice().sort((a, b) => (b.dir > 0 ? b.target : b.base) - (a.dir > 0 ? a.target : a.base))[0];
      const base = lead ? Math.min(4, (lead.dir > 0 ? lead.target : lead.base) + 1) % 4 : 2;
      return { kind: 'throw', base: base === 1 ? 2 : base };
    }
    return { kind: 'hold' };
  }
  coverFor(b, except) {
    let best = null, bd = 1e9;
    for (const f of this.fielders) {
      if (f === except) continue;
      const d = Math.hypot(BASES[b].x - f.x, BASES[b].z - f.z) - (f.coverBase === b ? 6 : 0);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }

  doThrow(h, base) {
    const B = BASES[base];
    const rec = this.coverFor(base, h);
    if (!rec) return;
    rec.role = 'cover'; rec.coverBase = base; rec.target = { x: B.x, z: B.z };
    const a = [h.x + Math.sin(h.face) * 0.3, 1.8, h.z + Math.cos(h.face) * 0.3];
    const b = [B.x, 1.2, B.z];
    const d = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const sp = 27 + h.player.arm * 0.13;
    const T = d / sp + 0.08;
    const arc = Math.min(6, G * T * T / 8 * 0.55);
    this.ball.mode = 'thrown'; this.ball.holder = null; h.hasBall = false;
    this.ball.thr = { a, b, T, t: 0, arc, base, rec, from: h };
    // a throwing error now and then
    this.ball.thr.wild = this.R() < 0.006 + (100 - h.player.arm) * 0.0001 + (d > 60 ? 0.008 : 0);
    h.anim = 'throw'; h.at = 0; h.face = Math.atan2(b[0] - a[0], b[2] - a[2]); h.hold = 0; h.transfer = 0;
    this.emit('throw', { from: h, base, d });
    if (this.control === h && this.humanFields()) this.control = rec;
  }

  throwArrives() {
    const T = this.ball.thr, rec = T.rec;
    const d = Math.hypot(rec.x - T.b[0], rec.z - T.b[2]);
    if (T.wild || d > 4.5) {
      // past the bag: the ball rolls on
      const dir = [T.b[0] - T.a[0], 0, T.b[2] - T.a[2]]; const l = Math.hypot(dir[0], dir[2]) || 1;
      const L = { p: T.b.slice(), v: [dir[0] / l * 9 + (this.R() - 0.5) * 4, 0.5, dir[2] / l * 9 + (this.R() - 0.5) * 4], w: [0, 0, 0] };
      this.ball.mode = 'batted'; this.ball.path = flyBall(L.p, L.v, L.w); this.ball.bt = 0; this.ball.noCatch = 0.3;
      if (T.wild) { this.play.errors++; this.sides[this.fieldIdx].E++; this.play.errorBy = T.from; this.emit('error', { f: T.from }); }
      this.play.landed = true; this.play.fair = true;
      this.assignChaseOnly();
      for (const r of this.activeRunners()) { r.manual = false; this.decideRunner(r, false); }
      return;
    }
    this.ball.mode = 'held'; this.ball.holder = rec; rec.hasBall = true; rec.hold = 0; rec.transfer = 0.25; rec.anim = 'catch'; rec.at = 0;
    if (d > 0.5) { rec.x = T.b[0] + (rec.x - T.b[0]) * 0.3; rec.z = T.b[2] + (rec.z - T.b[2]) * 0.3; }
    this.emit('glove', { who: rec.pos, air: true });
  }

  // ------------------------------------------------------------------------------------------------- outs and runs
  checkOuts() {
    const b = this.ball; if (b.mode !== 'held' || !b.holder) return;
    const h = b.holder;
    for (const r of this.activeRunners()) {
      const p = this.runnerPos(r);
      // force out / doubled off: the fielder with the ball on the bag before the runner
      for (let bi = 0; bi < 4; bi++) {
        const B = BASES[bi]; if (Math.hypot(h.x - B.x, h.z - B.z) > 0.9) continue;
        const baseNum = bi === 0 ? 4 : bi;
        if (r.forced && r.forceBase === baseNum && r.base < baseNum) { this.putOut(r, 'force', h, bi); break; }
        if (r.mustTag && r.base === baseNum && r.prog > 0.05) { this.putOut(r, 'doubled', h, bi); break; }
      }
      if (r.out) continue;
      // tag: the runner off the bag within reach of the fielder holding the ball
      const between = r.prog > 0.25 && r.prog < BASE - 0.15;
      if (between && Math.hypot(p.x - h.x, p.z - h.z) < 1.15) this.putOut(r, 'tag', h, -1);
      if (this.phase !== 'play') return;
    }
  }

  putOut(r, how, f, bi) {
    r.out = true; r.dir = 0;
    this.emit('out', { r, how, f, base: bi });
    this.say(how === 'force' ? 'forceout' : how === 'doubled' ? 'doubledoff' : 'tagout');
    this.emit('call', { call: 'out', x: f.x, z: f.z });
    if (!r.batter) this.play.fc = true; else this.play.batterOut = true;
    this.play.outs.push({ r, how, t: this.play.t });
    this.recordOut(r, how);
    if (this.phase === 'play') { this.computeForces(); for (const o of this.activeRunners()) if (o.forced === false && o.dir > 0 && o.target > o.base && !o.manual) this.decideRunner(o, false); }
  }

  recordOut(r, how) {
    this.addOut();
    if (this.outs >= 3) {
      // no run counts if the third out is a force or the batter-runner before reaching first
      const nullify = how === 'force' || (r && r.batter && r.base === 0);
      if (nullify) for (const s of this.play.runs) this.unscore(s);
      this.endPlay();
    }
  }
  addOut() {
    this.outs++;
    const p = this.pitcherOf(this.fieldIdx); this.stat(this.fieldIdx, p).pit.outs++;
  }

  closeCall(r, base) {
    if (!this.play || this.play.closeCalls.has(r.key + base)) return;
    const b = this.ball;
    const B = BASES[base % 4];
    const near = (b.mode === 'thrown' && b.thr.base === base % 4) || (b.mode === 'held' && b.holder && Math.hypot(b.holder.x - B.x, b.holder.z - B.z) < 5);
    if (near) { this.play.closeCalls.add(r.key + base); this.say('safe'); this.emit('call', { call: 'safe', x: B.x, z: B.z }); }
  }

  score(r, auto) {
    r.scored = true; r.dir = 0; r.base = 4; r.prog = 0;
    const side = this.sides[this.batIdx];
    side.R++;
    const ln = side.line; while (ln.length < this.inning) ln.push(0); ln[this.inning - 1]++;
    this.stat(this.batIdx, r.player).bat.r++;
    const p = this.pitcherOf(this.fieldIdx);
    this.stat(this.fieldIdx, p).pit.r++; this.pState(this.fieldIdx, p).runs++;
    if (this.duel) this.duel.runs++;
    if (this.play) this.play.runs.push(r);
    this.emit('run', { r });
    if (!auto) this.say('run');
  }
  unscore(r) {
    r.scored = false; r.out = true;
    const side = this.sides[this.batIdx]; side.R--; side.line[this.inning - 1]--;
    this.stat(this.batIdx, r.player).bat.r--;
    const p = this.pitcherOf(this.fieldIdx); this.stat(this.fieldIdx, p).pit.r--; this.pState(this.fieldIdx, p).runs--;
    if (this.duel) this.duel.runs--;
  }

  // ------------------------------------------------------------------------------------------------- end of a play
  endPlay(force) {
    if (this.phase !== 'play') return;
    const pl = this.play;
    if (pl.steal && !pl.path) return this.endStealPlay();
    // runners left between bases go to the nearer base (after a third out nobody moves up)
    for (const r of this.activeRunners()) {
      if (r.prog > 0.05 && this.outs < 3) { if (r.prog > BASE / 2 && !this.activeRunners().some((o) => o !== r && o.base === r.base + 1)) { r.base++; if (r.base >= 4) { this.score(r, true); continue; } } r.prog = 0; }
      r.dir = 0; r.target = r.base; r.halfway = null; r.mustTag = false; r.manual = false; r.tagging = false;
    }
    // bookkeeping for the batter
    const b = this.batter(), st = this.stat(this.batIdx, b).bat;
    const br = this.batterRunner;
    const ps = this.stat(this.fieldIdx, this.pitcherOf(this.fieldIdx)).pit;
    st.pa++;
    const runs = pl.runs.filter((r) => r.scored).length;
    let res = 'out';
    const sacFly = pl.caught && runs > 0 && pl.startOuts < 2;
    const sacBunt = pl.contactType === 'bunt' && pl.batterOut && pl.outs.length === 1 && runs >= 0 && this.activeRunners().length > 0 && !pl.fc && pl.startOuts < 2;
    if (!pl.batterOut && br && !br.out) {
      if (pl.errors > 0 && !pl.fc) { res = 'roe'; st.ab++; }
      else if (pl.fc) { res = 'fc'; st.ab++; }
      else {
        const bases = br.scored ? 4 : br.base;
        res = ['out', 'single', 'double', 'triple', 'inside'][bases] || 'single';
        st.ab++; st.h++; if (bases === 2) st.d++; if (bases === 3) st.t++; if (bases === 4) st.hr++;
        ps.h++; this.sides[this.batIdx].H++;
        if (this.duel) this.duel.hits++;
      }
    } else if (!sacFly && !sacBunt) st.ab++;
    if (res !== 'roe' && !(pl.outs.length >= 2)) st.rbi += runs;
    else if (res !== 'roe') st.rbi += runs; // (double plays are rare enough not to split hairs over)
    pl.result = res;
    if (res !== 'out') this.say(res);
    else if (pl.outs.length >= 2) this.say('doubleplay');
    this.runners = this.activeRunners();
    for (const r of this.runners) { r.batter = false; r.startBase = r.base; }
    this.batterRunner = null;
    this.syncBases();
    this.sides[this.batIdx].order++;
    this.ball.mode = 'held';
    this.toDead(this.outs >= 3 ? 1.9 : 1.5, this.outs >= 3 ? 'side' : 'next');
  }

  endStealPlay() {
    for (const r of this.activeRunners()) {
      if (r.prog > 0.05) { if (r.dir > 0 && r.prog > BASE / 2) { r.base++; } r.prog = 0; }
      r.dir = 0; r.target = r.base; r.steal = false;
    }
    this.runners = this.activeRunners(); this.syncBases();
    if (this.play.afterK) this.sides[this.batIdx].order++;
    this.toDead(this.outs >= 3 ? 1.8 : 1.2, this.outs >= 3 ? 'side' : this.play.afterK ? 'next' : 'same');
  }

  toDead(T, then = 'same') { this.deadT = T; this.deadThen = then; this.toPhase('dead'); }
  say(key) { this.callText = { key, t: this.t }; this.emit('say', { key }); }

  stepDead() {
    if (this.phaseT < this.deadT) return;
    const then = this.deadThen;
    if (this.derby) {
      if (this.derby.outs >= this.derby.maxOuts) return this.finish();
      return this.newPA();
    }
    // walk-off
    if (this.half === 1 && this.inning >= this.innings && this.sides[1].R > this.sides[0].R) return this.finish();
    if (then === 'side' || this.outs >= 3) return this.nextHalf();
    this.pitchingChange();
    if (then === 'next') return this.newPA();
    this.resetPositions(); this.toPhase('pre');
  }

  pitchingChange() {
    const k = this.fieldIdx, side = this.sides[k], p = this.pitcherOf(k), st = this.pState(k, p);
    const tired = st.pitches > p.stamina * 1.05 + 8;
    const shelled = st.runs >= 6 && side.pitchers.length > side.used.size;
    if ((tired || shelled) && this.mode !== 'derby') {
      const next = side.pitchers.findIndex((x, i) => i >= 2 && !side.used.has(x.id)) >= 0 ? side.pitchers.findIndex((x, i) => i >= 2 && !side.used.has(x.id)) : -1;
      if (next >= 0) {
        side.pIdx = next; side.used.add(side.pitchers[next].id);
        this.fielder(1).player = side.pitchers[next];
        this.emit('pitchingChange', { k, p: side.pitchers[next] });
        this.say('newpitcher');
      }
    }
  }

  nextHalf() {
    const bat = this.sides[this.batIdx];
    bat.lob += this.activeRunners().length;
    const ln = bat.line; while (ln.length < this.inning) ln.push(0);
    this.outs = 0; this.runners = []; this.syncBases();
    if (this.mode === 'duel') {
      if (this.inning >= this.innings) return this.finish();
      this.inning++; this.half = 0;
    } else if (this.half === 0) {
      if (this.inning >= this.innings && this.sides[1].R > this.sides[0].R) return this.finish();
      this.half = 1;
    } else {
      if (this.inning >= this.innings && this.sides[0].R !== this.sides[1].R) return this.finish();
      if (this.inning >= this.innings + 3) return this.finish(); // a tie after three extra innings
      this.inning++; this.half = 0;
    }
    this.pitchingChange();
    this.emit('half', { inning: this.inning, half: this.half });
    this.setupHalf();
  }

  finish() {
    this.over = true; this.phase = 'over';
    for (const s of this.sides) { while (s.line.length < this.inning) s.line.push(0); }
    this.result = { away: this.sides[0].R, home: this.sides[1].R };
    this.emit('gameover', this.result);
  }

  // ------------------------------------------------------------------------------------------------- for the renderer
  actors() {
    const out = [];
    for (const f of this.fielders) out.push({ key: 'f' + f.pos, team: this.fieldIdx, player: f.player, x: f.x, y: f.y, z: f.z, face: f.face, anim: f.anim, at: f.at, hasBall: f.hasBall, pos: f.pos, ctrl: this.control === f });
    const ba = this.batterActor;
    const brOnField = this.runners.some((r) => r.batter && (r.delay <= 0 || r.prog > 0));
    if (!brOnField) out.push({ key: 'batter', team: this.batIdx, player: ba.player, x: ba.x, y: 0, z: ba.z, face: ba.face, anim: ba.anim, at: ba.at, bat: true, side: this.batterSide(), aimY: (this.bat && this.bat.aim && this.bat.aim.y) || (this.aim && this.aim.y) || 0.8,
      // for the renderer's stride timing and bat aim (read only)
      aimX: (this.bat && this.bat.aim && this.bat.aim.x) || (this.aim && this.aim.x) || 0, wu: this.phase === 'windup' ? this.phaseT / this.windupT() : null,
      pt: this.phase === 'pitch' ? this.pitchT : null, tc: this.pitch && this.phase === 'pitch' ? this.pitch.tContact : null });
    for (const r of this.runners) {
      if (r.out || r.scored) continue;
      if (r.batter && !brOnField) continue;
      const p = this.runnerPos(r);
      const a = BASES[r.base % 4], b = BASES[(r.base + 1) % 4];
      let face = Math.atan2(b.x - a.x, b.z - a.z); if (r.dir < 0) face += Math.PI;
      out.push({ key: r.key, team: this.batIdx, player: r.player, x: p.x, y: 0, z: p.z, face, anim: r.anim, at: r.at, runner: true });
    }
    return out;
  }
}

// where the ball leaves the pitcher's hand (m): 1.85 m in front of the rubber, on the arm side
export function releasePoint(hand) { return [hand === 'L' ? -0.55 : 0.55, 1.78, MOUND.z - 1.85]; }
function runTime(d, vmax) { const acc = 6.5, dAcc = vmax * vmax / (2 * acc); return d <= dAcc ? Math.sqrt(2 * d / acc) : vmax / acc + (d - dAcc) / vmax; }
function pathVel(path, t) { const a = pathAt(path, t), b = pathAt(path, t + 0.02); return [(b[0] - a[0]) / 0.02, (b[1] - a[1]) / 0.02, (b[2] - a[2]) / 0.02]; }
export { runTime };
