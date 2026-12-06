// Sound: CC0 recordings (bat, glove, crowd; see CREDITS.md) through Web Audio, an organ synthesised in code for the stings,
// and the umpire's calls through the browser's own speech synthesis (no voice recordings are shipped).
import { asset } from './assets.js';

let ctx = null, master = null, crowdGain = null, crowdSrc = null, muted = false;
const buf = {};
const FILES = ['bat1', 'bat2', 'tap', 'glove1', 'glove2', 'glove3', 'crowd', 'cheer1', 'cheer2', 'groan', 'sigh', 'ooh'];
try { muted = localStorage.getItem('dd.mute') === '1'; } catch (e) { /* storage blocked */ }

export function wake() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0.35; crowdGain.connect(master);
  for (const f of FILES) fetch(asset('assets/sfx/' + f + '.mp3')).then((r) => r.arrayBuffer()).then((a) => ctx.decodeAudioData(a)).then((b) => { buf[f] = b; if (f === 'crowd') startCrowd(); }).catch(() => {});
}
export function isMuted() { return muted; }
export function setMuted(m) { muted = m; try { localStorage.setItem('dd.mute', m ? '1' : '0'); } catch (e) { /* storage blocked */ } if (master) master.gain.value = m ? 0 : 0.9; if (m && window.speechSynthesis) speechSynthesis.cancel(); }

function startCrowd() {
  if (crowdSrc || !buf.crowd) return;
  crowdSrc = ctx.createBufferSource(); crowdSrc.buffer = buf.crowd; crowdSrc.loop = true; crowdSrc.connect(crowdGain); crowdSrc.start();
}
export function crowdLevel(v) { if (crowdGain) crowdGain.gain.setTargetAtTime(v, ctx.currentTime, 0.4); }

export function play(name, { vol = 1, rate = 1, delay = 0 } = {}) {
  if (!ctx || !buf[name] || muted) return;
  const s = ctx.createBufferSource(); s.buffer = buf[name]; s.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = vol; s.connect(g); g.connect(master); s.start(ctx.currentTime + delay);
}

// The crack of the bat: a clean, ringing crack for a barrel, a duller one for a mishit, a tap for a bunt.
export function batSound(quality, bunt) {
  if (bunt) return play('tap', { vol: 0.9, rate: 1.1 });
  if (quality > 0.6) { play('bat1', { vol: 1, rate: 1.05 + Math.random() * 0.05 }); play('bat2', { vol: 0.35, rate: 1.3 }); }
  else if (quality > 0.3) play('bat1', { vol: 0.85, rate: 0.9 + Math.random() * 0.08 });
  else play('bat2', { vol: 0.8, rate: 0.85 + Math.random() * 0.1 });
}
export function glove(hard) { play(Math.random() < 0.5 ? 'glove1' : 'glove2', { vol: 0.5 + Math.min(0.5, hard * 0.5), rate: 0.95 + Math.random() * 0.1 }); }

// A short organ phrase (original motifs), drawbar-style additive tones.
const MOTIFS = {
  charge: [[67, 0.16], [72, 0.16], [76, 0.16], [79, 0.32], [76, 0.16], [79, 0.5]],
  rally: [[60, 0.14], [64, 0.14], [67, 0.14], [72, 0.14], [71, 0.14], [72, 0.4]],
  walkup: [[62, 0.2], [66, 0.2], [69, 0.2], [74, 0.4]],
  homer: [[72, 0.12], [76, 0.12], [79, 0.12], [84, 0.24], [79, 0.12], [84, 0.6]],
  sad: [[67, 0.3], [63, 0.3], [60, 0.6]],
};
export function organ(name) {
  if (!ctx || muted) return;
  let t = ctx.currentTime + 0.05;
  for (const [n, d] of MOTIFS[name] || []) {
    const f = 440 * Math.pow(2, (n - 69) / 12);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.11, t + 0.02); g.gain.setValueAtTime(0.11, t + d * 0.85); g.gain.linearRampToValueAtTime(0, t + d);
    g.connect(master);
    for (const [mul, a] of [[1, 1], [2, 0.5], [3, 0.3], [4, 0.2], [0.5, 0.4]]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mul; const og = ctx.createGain(); og.gain.value = a; o.connect(og); og.connect(g); o.start(t); o.stop(t + d + 0.05); }
    // a little vibrato
    t += d;
  }
}

let voice = null;
function pickVoice() {
  if (!window.speechSynthesis) return null;
  const vs = speechSynthesis.getVoices();
  return vs.find((v) => /en-US/i.test(v.lang) && /male|david|guy|fred/i.test(v.name)) || vs.find((v) => /^en/i.test(v.lang)) || null;
}
// The umpire. (Umpires call in English in Taiwan's leagues too.)
export function ump(text, rate = 1.05, pitch = 0.75) {
  if (muted || !window.speechSynthesis) return;
  try {
    if (!voice) voice = pickVoice();
    const u = new SpeechSynthesisUtterance(text); if (voice) u.voice = voice; u.lang = 'en-US'; u.rate = rate; u.pitch = pitch; u.volume = 0.9;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) { /* no speech */ }
}
