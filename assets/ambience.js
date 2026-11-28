/**
 * The sound of the place, synthesised: no samples, no downloads.
 *
 *  - "yard-day":  a light wind over the pasture and birds, now and then
 *  - "yard-dusk": the same wind, lower, with crickets and a far owl
 *  - "course":    the murmur of a racecourse before the off
 *  - null:        silence (screens of tables and money)
 *
 * Quiet by design: it sits under the game's own sounds and steps aside (ducks) while a race or a
 * birth is on stage. It follows the game's sound switch, starts only after the player has touched
 * the page (browsers forbid sound before that), and stops while the tab is hidden.
 */

const LEVEL = { "yard-day": 0.055, "yard-dusk": 0.05, course: 0.045 };

export class Ambience {
  constructor() {
    this.enabled = false;
    this.scene = null; // what is wanted
    this.playing = null; // what is sounding
    this.ducked = false;
    this.ctx = null;
    this.timers = new Set();
    this.onGesture = () => { this.touched = true; this.sync(); };
    this.touched = false;
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, this.onGesture, { once: true, capture: true });
    document.addEventListener("visibilitychange", () => this.sync());
  }

  setEnabled(on) { this.enabled = Boolean(on); this.sync(); }
  setScene(scene) { this.scene = scene && LEVEL[scene] ? scene : null; this.sync(); }
  /** Step aside for a race or a birth, and come back after. */
  duck(on) { this.ducked = Boolean(on); this.sync(); }

  /** What should be sounding right now, given everything. */
  wanted() {
    return this.enabled && this.touched && !document.hidden ? this.scene : null;
  }

  sync() {
    const want = this.wanted();
    if (want !== this.playing) {
      this.stopScene();
      if (want) this.startScene(want);
    }
    if (this.master && this.ctx) {
      const level = this.playing ? LEVEL[this.playing] * (this.ducked ? 0.12 : 1) : 0;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.6);
    }
  }

  ensure() {
    if (this.ctx) return true;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      // two seconds of noise, the raw material of wind and crowds
      const length = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      return true;
    } catch {
      this.ctx = null;
      return false;
    }
  }

  startScene(scene) {
    if (!this.ensure()) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    this.playing = scene;
    this.bus = this.ctx.createGain();
    this.bus.gain.value = 1;
    this.bus.connect(this.master);
    this.nodes = [];
    if (scene === "course") {
      this.bed({ type: "bandpass", frequency: 700, q: 0.6, gain: 0.9, sway: 0.25, swayHz: 0.13 });
      this.bed({ type: "bandpass", frequency: 1600, q: 0.8, gain: 0.35, sway: 0.4, swayHz: 0.31 });
      this.every(5000, 11000, () => this.swell());
    } else {
      const dusk = scene === "yard-dusk";
      this.bed({ type: "lowpass", frequency: dusk ? 320 : 480, q: 0.3, gain: dusk ? 0.7 : 0.9, sway: 0.5, swayHz: 0.08 });
      if (dusk) {
        this.crickets();
        this.every(9000, 20000, () => this.owl());
      } else {
        this.every(1800, 6500, () => this.bird());
      }
    }
  }

  stopScene() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    if (this.bus && this.ctx) {
      const bus = this.bus, nodes = this.nodes ?? [];
      bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
      setTimeout(() => {
        for (const node of nodes) { try { node.stop(); } catch { /* already stopped */ } }
        try { bus.disconnect(); } catch { /* already gone */ }
      }, 1200);
    }
    this.bus = null;
    this.nodes = [];
    this.playing = null;
  }

  /** A continuous bed of filtered noise whose loudness sways slowly. */
  bed({ type, frequency, q, gain, sway, swayHz }) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const level = this.ctx.createGain();
    level.gain.value = gain;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = swayHz;
    const depth = this.ctx.createGain();
    depth.gain.value = gain * sway;
    lfo.connect(depth).connect(level.gain);
    src.connect(filter).connect(level).connect(this.bus);
    src.start();
    lfo.start();
    this.nodes.push(src, lfo);
  }

  /** Call `fn` again and again at a random interval, for as long as this scene plays. */
  every(min, max, fn) {
    const scene = this.playing;
    const again = () => {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        if (this.playing !== scene) return;
        try { fn(); } catch { /* one missed chirp is nothing */ }
        again();
      }, min + Math.random() * (max - min));
      this.timers.add(timer);
    };
    again();
  }

  tone({ from, to, at, length, gain, pan = 0, type = "sine" }) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + length * 0.25);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    let out = amp;
    if (this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      amp.connect(panner);
      out = panner;
    }
    osc.connect(amp);
    out.connect(this.bus);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }

  /** A small bird: two to five quick rising notes, somewhere left or right. */
  bird() {
    const now = this.ctx.currentTime;
    const pan = Math.random() * 1.6 - 0.8;
    const base = 2400 + Math.random() * 1600;
    const notes = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < notes; i += 1) {
      const start = now + i * (0.09 + Math.random() * 0.05);
      this.tone({ from: base * (0.9 + Math.random() * 0.2), to: base * (1.15 + Math.random() * 0.3), at: start, length: 0.07 + Math.random() * 0.06, gain: 0.5, pan });
    }
  }

  /** Crickets: a high tone chopped fast, in bursts. */
  crickets() {
    const osc = this.ctx.createOscillator();
    osc.frequency.value = 4300;
    const chop = this.ctx.createOscillator();
    chop.type = "square";
    chop.frequency.value = 38;
    const chopDepth = this.ctx.createGain();
    chopDepth.gain.value = 0.5;
    const amp = this.ctx.createGain();
    amp.gain.value = 0.5;
    chop.connect(chopDepth).connect(amp.gain);
    const burst = this.ctx.createOscillator();
    burst.frequency.value = 0.9;
    const burstDepth = this.ctx.createGain();
    burstDepth.gain.value = 0.11;
    const level = this.ctx.createGain();
    level.gain.value = 0.11;
    burst.connect(burstDepth).connect(level.gain);
    osc.connect(amp).connect(level).connect(this.bus);
    osc.start(); chop.start(); burst.start();
    this.nodes.push(osc, chop, burst);
  }

  /** An owl, far off: two low soft notes. */
  owl() {
    const now = this.ctx.currentTime;
    const pan = Math.random() * 1.2 - 0.6;
    this.tone({ from: 420, to: 380, at: now, length: 0.35, gain: 0.35, pan });
    this.tone({ from: 400, to: 340, at: now + 0.5, length: 0.6, gain: 0.3, pan });
  }

  /** The crowd lifts for a moment: someone has seen a horse they like. */
  swell() {
    if (!this.bus) return;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(1.5, now, 0.5);
    this.bus.gain.setTargetAtTime(1, now + 1.6, 0.9);
  }
}

/** Which scene a screen calls for. `dusk` decides between the two yards. */
export function sceneFor(screen, dusk) {
  if (screen === "yard" || screen === "breeding") return dusk ? "yard-dusk" : "yard-day";
  if (screen === "racing" || screen === "goings") return "course";
  return null;
}
