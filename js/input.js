// Keyboard, mouse, touch and gamepad, reduced to a few things the game cares about: a stick (screen-space x right, y up),
// a pointer on the canvas (normalised device coordinates), and named button presses / releases as events.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set(); this.events = []; this.pointer = null; this.pointerDelta = { x: 0, y: 0 };
    this.stick = { x: 0, y: 0 }; this.touchStick = { x: 0, y: 0 }; this.pad = null; this.padPrev = {};
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    const KEYMAP = {
      Space: 'primary', Enter: 'primary', KeyB: 'bunt', KeyR: 'steal', KeyE: 'advance', KeyQ: 'retreat',
      KeyL: 'b1', KeyI: 'b2', KeyJ: 'b3', KeyK: 'b4', Digit1: 'n1', Digit2: 'n2', Digit3: 'n3', Digit4: 'n4', Digit5: 'n5', Digit6: 'n6',
      Numpad1: 'n1', Numpad2: 'n2', Numpad3: 'n3', Numpad4: 'n4', Numpad5: 'n5', Numpad6: 'n6',
      ShiftLeft: 'jump', ShiftRight: 'jump', KeyF: 'jump', Tab: 'switch', KeyC: 'camera', Escape: 'pause', KeyP: 'pause',
    };
    addEventListener('keydown', (e) => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (this.keys.has(e.code)) return;
      this.keys.add(e.code);
      const n = KEYMAP[e.code]; if (n) this.events.push({ n, down: true });
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); const n = KEYMAP[e.code]; if (n) this.events.push({ n, down: false }); });
    addEventListener('blur', () => this.keys.clear());
    const ndc = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) }; };
    canvas.addEventListener('mousemove', (e) => { this.pointer = ndc(e); this.pointerKind = 'mouse'; });
    canvas.addEventListener('mousedown', (e) => { if (e.button === 0) { this.pointer = ndc(e); this.events.push({ n: 'click', down: true, p: this.pointer }); } });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.events.push({ n: 'click', down: false }); });
    // touch on the canvas: a drag moves the aim (relative), a tap is a tap
    let tid = null, last = null, startT = 0, moved = 0;
    canvas.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; if (tid == null) { tid = t.identifier; last = { x: t.clientX, y: t.clientY }; startT = performance.now(); moved = 0; } e.preventDefault(); }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (t.identifier === tid) { const r = canvas.getBoundingClientRect(); this.pointerDelta.x += (t.clientX - last.x) / r.width * 2; this.pointerDelta.y -= (t.clientY - last.y) / r.height * 2; moved += Math.abs(t.clientX - last.x) + Math.abs(t.clientY - last.y); last = { x: t.clientX, y: t.clientY }; }
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) if (t.identifier === tid) { if (moved < 12 && performance.now() - startT < 350) this.events.push({ n: 'tap', p: ndc(t) }); tid = null; }
    });
  }
  // a virtual joystick element: drag inside it
  bindJoystick(el, knob) {
    let id = null, cx = 0, cy = 0, R = 50;
    const set = (x, y) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy), k = l > R ? R / l : 1; this.touchStick = { x: dx * k / R, y: -dy * k / R }; knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`; };
    el.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; id = t.identifier; const r = el.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; R = r.width * 0.38; set(t.clientX, t.clientY); e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === id) set(t.clientX, t.clientY); e.preventDefault(); }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === id) { id = null; this.touchStick = { x: 0, y: 0 }; knob.style.transform = ''; } };
    el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  }
  // an on-screen button that sends a named press and release
  bindButton(el, n) {
    const down = (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('on'); this.events.push({ n, down: true }); };
    const up = (e) => { e.preventDefault(); el.classList.remove('on'); this.events.push({ n, down: false }); };
    el.addEventListener('touchstart', down, { passive: false }); el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('mousedown', down); el.addEventListener('mouseup', up); el.addEventListener('mouseleave', (e) => { if (el.classList.contains('on')) up(e); });
  }
  poll() {
    const k = this.keys;
    let x = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let y = (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0) - (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0);
    if (Math.abs(this.touchStick.x) + Math.abs(this.touchStick.y) > 0.05) { x = this.touchStick.x; y = this.touchStick.y; }
    // gamepad: left stick, A swing / pitch, B bunt; in the field A/B/X/Y throw home/1B/3B/2B (the diamond), RB dive, LB jump
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && [...pads].find((p) => p && p.connected);
    if (gp) {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.18) { x = ax; y = -ay; }
      const B = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const map = { 0: 'padA', 1: 'padB', 2: 'padX', 3: 'padY', 4: 'jump', 5: 'dive', 9: 'pause', 8: 'camera', 6: 'switch', 7: 'advance', 12: 'dup', 13: 'ddown', 14: 'dleft', 15: 'dright' };
      for (const i in map) { const v = B(+i); if (v !== !!this.padPrev[i]) this.events.push({ n: map[i], down: v, pad: true }); this.padPrev[i] = v; }
      this.pad = gp;
    }
    this.stick = { x, y };
    const ev = this.events; this.events = [];
    const d = this.pointerDelta; this.pointerDelta = { x: 0, y: 0 };
    return { ev, stick: this.stick, pointer: this.pointer, delta: d };
  }
}
