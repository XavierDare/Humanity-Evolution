// Sound: ambience beds and effects are synthesized with the Web Audio API. Music is the owner's tracks
// (src/audio/music, inlined as data URLs so the offline single-file build plays them too), on two layers,
// calm and combat, that crossfade with the game's tension level.
import calmNeutral from './music/calm_neutral.mp3?inline';
import calmGameOn from './music/calm_gameon.mp3?inline';
import combatAction from './music/combat_action.mp3?inline';
import combatDark from './music/combat_dark.mp3?inline';
import combatCyber from './music/combat_cyber.mp3?inline';

interface Track { title: string; url: string }
const T_NEUTRAL: Track = { title: 'Neutral Background (AtlasAudio)', url: calmNeutral };
const T_GAMEON: Track = { title: 'Game On (DopeStuff)', url: calmGameOn };
/** Calm music: planets open on the ambient piece, space views on the brighter one; each then alternates. */
const CALM_SURFACE = [T_NEUTRAL, T_GAMEON], CALM_SPACE = [T_GAMEON, T_NEUTRAL];
const COMBAT: Track[] = [
  { title: 'Action (AtlasAudio)', url: combatAction },
  { title: 'Dark Ambient (Cinematic Soul)', url: combatDark },
  { title: 'Synthetic Deception (JoelFazhari)', url: combatCyber },
];

export type Env = 'galaxy' | 'system' | 'orbit' | 'terran' | 'ruined' | 'ocean' | 'jungle' | 'desert' | 'ice' | 'tundra'
  | 'lava' | 'barren' | 'toxic' | 'crystal' | 'asteroid';

type Ambience = 'space' | 'station' | 'wind' | 'waves' | 'jungle' | 'ice' | 'lava' | 'toxic' | 'crystal';
interface Profile {
  root: number;          // MIDI note of the tonic
  scale: number[];       // semitone offsets
  prog: number[];        // chord roots as scale degrees, one per 2 bars
  pad: OscillatorType;
  cutoff: number;        // pad brightness
  bells: number;         // chance per beat of a melody/bell note in the calm layer
  ambience: Ambience;
  windHz?: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11], PHRYG = [0, 1, 3, 5, 7, 8, 10];
const MIXO = [0, 2, 4, 5, 7, 9, 10], MAJPENT = [0, 2, 4, 7, 9, 12, 14], HARM = [0, 2, 3, 5, 7, 8, 11], LOCR = [0, 1, 3, 5, 6, 8, 10];
const PROFILES: Record<Env, Profile> = {
  galaxy:   { root: 38, scale: LYDIAN, prog: [0, 4, 5, 3], pad: 'sine', cutoff: 1400, bells: 0.22, ambience: 'space' },
  system:   { root: 37, scale: DORIAN, prog: [0, 3, 6, 4], pad: 'triangle', cutoff: 1200, bells: 0.16, ambience: 'space' },
  orbit:    { root: 40, scale: MIXO, prog: [0, 6, 3, 4], pad: 'triangle', cutoff: 1500, bells: 0.14, ambience: 'station' },
  terran:   { root: 43, scale: MAJPENT, prog: [0, 3, 4, 2], pad: 'triangle', cutoff: 1800, bells: 0.2, ambience: 'wind', windHz: 500 },
  ruined:   { root: 45, scale: DORIAN, prog: [0, 5, 3, 4], pad: 'sawtooth', cutoff: 700, bells: 0.1, ambience: 'wind', windHz: 380 },
  ocean:    { root: 40, scale: MAJPENT, prog: [0, 4, 2, 3], pad: 'sine', cutoff: 1600, bells: 0.18, ambience: 'waves' },
  jungle:   { root: 42, scale: MIXO, prog: [0, 6, 4, 3], pad: 'triangle', cutoff: 1300, bells: 0.24, ambience: 'jungle' },
  desert:   { root: 41, scale: PHRYG, prog: [0, 1, 0, 6], pad: 'sawtooth', cutoff: 800, bells: 0.12, ambience: 'wind', windHz: 650 },
  ice:      { root: 47, scale: LYDIAN, prog: [0, 1, 4, 5], pad: 'sine', cutoff: 2600, bells: 0.3, ambience: 'ice', windHz: 1100 },
  tundra:   { root: 44, scale: DORIAN, prog: [0, 3, 0, 4], pad: 'triangle', cutoff: 1100, bells: 0.14, ambience: 'wind', windHz: 800 },
  lava:     { root: 36, scale: HARM, prog: [0, 5, 1, 4], pad: 'sawtooth', cutoff: 600, bells: 0.08, ambience: 'lava' },
  barren:   { root: 39, scale: MINOR, prog: [0, 5, 6, 4], pad: 'triangle', cutoff: 900, bells: 0.1, ambience: 'wind', windHz: 300 },
  toxic:    { root: 38, scale: LOCR, prog: [0, 1, 4, 3], pad: 'sawtooth', cutoff: 750, bells: 0.12, ambience: 'toxic' },
  crystal:  { root: 46, scale: LYDIAN, prog: [0, 2, 4, 1], pad: 'sine', cutoff: 3000, bells: 0.34, ambience: 'crystal' },
  asteroid: { root: 37, scale: PHRYG, prog: [0, 6, 5, 1], pad: 'triangle', cutoff: 900, bells: 0.1, ambience: 'space' },
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export interface SoundSettings { master: number; music: number; sfx: number; ambience: number; muted: boolean }
const DEFAULTS: SoundSettings = { master: 0.8, music: 0.55, sfx: 0.8, ambience: 0.6, muted: false };
const STORE = 'humanity-evolution-sound';

export type SfxName =
  | 'click' | 'select' | 'move' | 'error' | 'endturn' | 'newturn' | 'build' | 'complete' | 'research' | 'unitready'
  | 'popup' | 'alert' | 'victory' | 'found' | 'queue' | 'shot-kinetic' | 'shot-energy' | 'shot-heavy' | 'missile'
  | 'impact' | 'explosion' | 'melee' | 'roar' | 'turret' | 'jump' | 'launch'
  | 'bombard' | 'satcrash' | 'spacebattle' | 'treaty' | 'proposal' | 'war' | 'landing';

export class Audio {
  ctx: AudioContext | null = null;
  settings: SoundSettings = { ...DEFAULTS };
  private master!: GainNode; private musicBus!: GainNode; private sfxBus!: GainNode; private ambBus!: GainNode;
  private calmBus!: GainNode; private aggBus!: GainNode; private reverb!: ConvolverNode; private revSend!: GainNode;
  private noiseBuf!: AudioBuffer; private brownBuf!: AudioBuffer;
  private env: Env = 'ruined';
  private tension = 0;           // 0..1, smoothed
  private aggressive = false;
  private layers: Record<'calm' | 'combat', { el: HTMLAudioElement; list: Track[]; i: number; cur: Track | null }> | null = null;
  private combatStop: number | null = null;
  private ambNodes: AudioNode[] = [];
  private ambTimer: number | null = null;
  private active = 0;            // concurrent one-shot voices, to keep busy turns from turning into noise
  private lastPlayed = new Map<string, number>();

  constructor() {
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(STORE) ?? '{}')); } catch { /* storage blocked */ }
  }

  /** Browsers only allow audio after a user gesture: call this from the first click or key press. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
    this.master = ctx.createGain(); this.master.connect(comp); comp.connect(ctx.destination);
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 2048; comp.connect(this.analyser);
    this.musicBus = this.gain(this.master); this.sfxBus = this.gain(this.master); this.ambBus = this.gain(this.master);
    this.calmBus = this.gain(this.musicBus, 1); this.aggBus = this.gain(this.musicBus, 0);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = this.impulse(3.2, 2.6);
    this.revSend = this.gain(this.reverb, 0.9); this.reverb.connect(this.master);
    this.noiseBuf = this.makeNoise('white'); this.brownBuf = this.makeNoise('brown');
    this.applySettings();
    this.startMusic();
    this.startAmbience();
  }

  // ------------------------------------------------------------ settings
  set(k: keyof SoundSettings, v: number | boolean) {
    (this.settings as any)[k] = v;
    try { localStorage.setItem(STORE, JSON.stringify(this.settings)); } catch { /* ignore */ }
    this.applySettings();
  }
  private applySettings() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, S = this.settings;
    this.master.gain.setTargetAtTime(S.muted ? 0 : S.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(S.music * 0.7, t, 0.1);
    this.sfxBus.gain.setTargetAtTime(S.sfx, t, 0.05);
    this.ambBus.gain.setTargetAtTime(S.ambience * 0.8, t, 0.1);
  }

  // ------------------------------------------------------------ state from the game
  /** Which soundscape and music profile to use. */
  setEnvironment(e: Env) {
    if (e === this.env) return;
    const space = (x: Env) => x === 'galaxy' || x === 'system' || x === 'orbit';
    const swap = space(e) !== space(this.env);
    this.env = e;
    if (!this.ctx) return;
    this.startAmbience();
    if (swap && this.layers) {
      // moving between space and a planet: fade the calm track out and start the one for the new setting
      const L = this.layers.calm, t = this.ctx.currentTime;
      L.list = space(e) ? CALM_SPACE : CALM_SURFACE; L.i = 0;
      this.calmBus.gain.setTargetAtTime(0, t, 0.4);
      setTimeout(() => { this.playNext('calm'); if (!this.aggressive) this.calmBus.gain.setTargetAtTime(1, this.ctx!.currentTime, 0.8); }, 1600);
    }
  }
  /** 0 = peace, 1 = open battle. Above ~0.5 the combat score takes over (with hysteresis). */
  setTension(level: number) {
    this.tension += (Math.max(0, Math.min(1, level)) - this.tension) * 0.25;
    const want = this.aggressive ? this.tension > 0.32 : this.tension > 0.5;
    if (want !== this.aggressive && this.ctx) {
      this.aggressive = want;
      const t = this.ctx.currentTime;
      this.calmBus.gain.setTargetAtTime(want ? 0 : 1, t, want ? 0.6 : 2.5);
      this.aggBus.gain.setTargetAtTime(want ? 1 : 0, t, want ? 0.5 : 2.5);
      if (this.combatStop) { clearTimeout(this.combatStop); this.combatStop = null; }
      // a fresh combat track each time fighting starts; once it has faded out after the battle, pause it
      if (want && this.layers?.combat.el.paused) this.playNext('combat');
      if (!want) this.combatStop = window.setTimeout(() => { this.layers?.combat.el.pause(); this.combatStop = null; }, 12000);
    }
  }
  get combat() { return this.aggressive; }
  private analyser: AnalyserNode | null = null;
  /** RMS output level (0..1), for meters and tests. */
  level() {
    if (!this.analyser) return 0;
    const d = new Float32Array(this.analyser.fftSize); this.analyser.getFloatTimeDomainData(d);
    let sum = 0; for (const v of d) sum += v * v;
    return Math.sqrt(sum / d.length);
  }
  get nowPlaying() {
    const names: Record<Env, string> = { galaxy: 'Deep Space', system: 'Star System', orbit: 'Orbital Station', terran: 'Temperate World', ruined: 'Scorched Earth', ocean: 'Ocean World',
      jungle: 'Xeno Jungle', desert: 'Desert World', ice: 'Ice World', tundra: 'Tundra', lava: 'Volcanic World', barren: 'Barren Rock', toxic: 'Toxic World', crystal: 'Crystal World', asteroid: 'Asteroid Belt' };
    const tr = this.layers?.[this.aggressive ? 'combat' : 'calm'].cur;
    return `${tr ? tr.title + ' - ' : ''}${names[this.env]} (${this.aggressive ? 'combat' : 'calm'})${this.ctx ? '' : ' - starts after your first click'}`;
  }

  // ------------------------------------------------------------ building blocks
  private gain(to: AudioNode, v = 1) { const g = this.ctx!.createGain(); g.gain.value = v; g.connect(to); return g; }
  private makeNoise(kind: 'white' | 'brown') {
    const ctx = this.ctx!, len = ctx.sampleRate * 3, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w; else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    }
    return b;
  }
  private impulse(sec: number, decay: number) {
    const ctx = this.ctx!, len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  private noiseSrc(brown = false, loop = false) {
    const n = this.ctx!.createBufferSource(); n.buffer = brown ? this.brownBuf : this.noiseBuf; n.loop = loop;
    if (!loop) n.playbackRate.value = rnd(0.9, 1.1);
    return n;
  }
  /** Gain envelope: attack, hold at peak, exponential release. */
  private envGain(to: AudioNode, t: number, a: number, hold: number, r: number, peak: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + r);
    g.connect(to);
    return g;
  }
  private osc(type: OscillatorType, f: number, t: number, dur: number, to: AudioNode, detune = 0) {
    const o = this.ctx!.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune;
    o.connect(to); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  private filter(type: BiquadFilterType, f: number, q = 1, to?: AudioNode) {
    const b = this.ctx!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b;
  }
  private panner(pan: number, to: AudioNode) { const p = this.ctx!.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(to); return p; }
  private send(node: AudioNode, amt: number) { const g = this.gain(this.revSend, amt); node.connect(g); }

  // ------------------------------------------------------------ music
  private startMusic() {
    const ctx = this.ctx!;
    const mk = (bus: GainNode, list: Track[], layer: 'calm' | 'combat') => {
      const el = new window.Audio(); el.preload = 'auto';
      el.addEventListener('ended', () => this.playNext(layer));
      ctx.createMediaElementSource(el).connect(bus);
      return { el, list, i: 0, cur: null as Track | null };
    };
    const space = this.env === 'galaxy' || this.env === 'system' || this.env === 'orbit';
    this.layers = { calm: mk(this.calmBus, space ? CALM_SPACE : CALM_SURFACE, 'calm'), combat: mk(this.aggBus, COMBAT, 'combat') };
    this.layers.combat.i = Math.floor(Math.random() * COMBAT.length);
    this.playNext('calm');
    if (this.aggressive) this.playNext('combat');
  }
  /** Start the next track of a layer's playlist. */
  private playNext(layer: 'calm' | 'combat') {
    const L = this.layers?.[layer]; if (!L) return;
    const tr = L.list[L.i % L.list.length]; L.i++;
    L.cur = tr; L.el.src = tr.url; L.el.currentTime = 0;
    void L.el.play().catch(() => { /* blocked until a gesture: unlock() resumes */ });
  }
  private bell(f: number, t: number, bus: AudioNode) {
    const g = this.envGain(bus, t, 0.005, 0, 2.6, 0.06); this.send(g, 1.2);
    this.osc('sine', f, t, 2.7, g); this.osc('sine', f * 2.76, t, 1.2, this.envGain(g, t, 0.003, 0, 0.9, 0.35));
  }
  private bass(f: number, t: number, dur: number, bus: AudioNode, vol: number, type: OscillatorType) {
    const flt = this.filter('lowpass', type === 'sine' ? 400 : 520, 2);
    const g = this.envGain(bus, t, 0.01, dur * 0.5, dur * 0.5, vol); flt.connect(g);
    this.osc(type, f, t, dur, flt); if (type !== 'sine') this.osc('sine', f / 2, t, dur, flt);
  }
  private kick(t: number, bus: AudioNode, vol: number) {
    const g = this.envGain(bus, t, 0.002, 0.02, 0.35, 0.6 * vol);
    const o = this.osc('sine', 120, t, 0.4, g); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
  }
  private stopAmbience() {
    const t = this.ctx!.currentTime;
    for (const n of this.ambNodes) { if (n instanceof GainNode) n.gain.setTargetAtTime(0, t, 0.6); }
    const old = this.ambNodes; setTimeout(() => old.forEach(n => { try { (n as any).stop?.(); n.disconnect(); } catch { /* gone */ } }), 3000);
    this.ambNodes = [];
    if (this.ambTimer) { clearInterval(this.ambTimer); this.ambTimer = null; }
  }
  private startAmbience() {
    const ctx = this.ctx!;
    this.stopAmbience();
    const P = PROFILES[this.env], t = ctx.currentTime;
    const keep = (...n: AudioNode[]) => { this.ambNodes.push(...n); };
    const bed = (brown: boolean, ftype: BiquadFilterType, f: number, q: number, vol: number, lfoHz = 0.07, lfoDepth = 0.5) => {
      const n = this.noiseSrc(brown, true); const flt = this.filter(ftype, f, q); const g = ctx.createGain();
      g.gain.value = 0; g.gain.setTargetAtTime(vol, t, 1.5); n.connect(flt); flt.connect(g); g.connect(this.ambBus);
      const lfo = ctx.createOscillator(); lfo.frequency.value = lfoHz; const lg = ctx.createGain(); lg.gain.value = f * lfoDepth; lfo.connect(lg); lg.connect(flt.frequency);
      n.start(t); lfo.start(t); keep(n, flt, g, lfo, lg);
      return g;
    };
    const hum = (f: number, vol: number) => {
      const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(vol, t, 2); g.connect(this.ambBus);
      for (const [mul, type] of [[1, 'sine'], [2.01, 'sine'], [0.5, 'triangle']] as [number, OscillatorType][]) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * mul; o.connect(g); o.start(t); keep(o); }
      keep(g);
    };
    // periodic one-shot details (gusts, chirps, beeps, creaks)
    const every = (ms: number, fn: () => void) => { this.ambTimer = window.setInterval(() => { if (ctx.state === 'running') fn(); }, ms); };
    switch (P.ambience) {
      case 'space': hum(41, 0.05); bed(true, 'lowpass', 160, 0.5, 0.25, 0.03, 0.4); every(2400, () => { if (Math.random() < 0.4) this.bell(mtof(P.root + 36 + pick(P.scale)), ctx.currentTime, this.ambBus); }); break;
      case 'station': hum(55, 0.06); bed(true, 'lowpass', 220, 0.7, 0.18, 0.05, 0.2); every(1800, () => { if (Math.random() < 0.35) this.beep(ctx.currentTime); }); break;
      case 'wind': bed(true, 'bandpass', P.windHz ?? 500, 0.8, 0.5, 0.06, 0.6); bed(false, 'bandpass', (P.windHz ?? 500) * 3, 3, 0.04, 0.11, 0.5);
        every(2000, () => { if (Math.random() < 0.3) this.gust(ctx.currentTime, P.windHz ?? 500); if (this.env === 'ruined' && Math.random() < 0.12) this.creak(ctx.currentTime); }); break;
      case 'waves': bed(true, 'lowpass', 600, 0.6, 0.35, 0.09, 0.7); every(2600, () => this.wave(ctx.currentTime)); every(2600, () => { if (Math.random() < 0.3) this.gull(ctx.currentTime); }); break;
      case 'jungle': bed(true, 'lowpass', 900, 0.5, 0.18, 0.05, 0.3); bed(false, 'bandpass', 5200, 12, 0.03, 7, 0.08); every(700, () => { if (Math.random() < 0.55) this.chirp(ctx.currentTime); }); break;
      case 'ice': bed(true, 'bandpass', P.windHz ?? 1100, 1.4, 0.35, 0.05, 0.5); every(1500, () => { if (Math.random() < 0.35) this.bell(mtof(P.root + 36 + pick(P.scale)), ctx.currentTime, this.ambBus); }); break;
      case 'crystal': hum(P.root ? mtof(P.root) : 110, 0.025); bed(true, 'bandpass', 900, 1, 0.15, 0.04, 0.4); every(900, () => { if (Math.random() < 0.5) this.bell(mtof(P.root + 24 + pick(P.scale) + pick([0, 12])), ctx.currentTime, this.ambBus); }); break;
      case 'lava': bed(true, 'lowpass', 140, 0.8, 0.5, 0.04, 0.5); hum(32, 0.06); every(1200, () => { if (Math.random() < 0.4) this.rumble(ctx.currentTime); }); break;
      case 'toxic': bed(true, 'lowpass', 400, 1, 0.25, 0.06, 0.5); every(500, () => { if (Math.random() < 0.45) this.bubble(ctx.currentTime); }); break;
    }
  }
  private gust(t: number, hz: number) {
    const n = this.noiseSrc(true); const f = this.filter('bandpass', hz, 1.2); f.frequency.setValueAtTime(hz * 0.7, t); f.frequency.linearRampToValueAtTime(hz * 1.6, t + 1.6); f.frequency.linearRampToValueAtTime(hz, t + 3.2);
    n.connect(f); f.connect(this.envGain(this.ambBus, t, 1.4, 0.4, 1.6, 0.35)); n.start(t); n.stop(t + 3.6);
  }
  private creak(t: number) {
    const o = this.ctx!.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(rnd(70, 110), t); o.frequency.linearRampToValueAtTime(rnd(50, 140), t + 1.2);
    const f = this.filter('bandpass', 700, 6); o.connect(f); const g = this.envGain(this.ambBus, t, 0.3, 0.5, 0.6, 0.03); f.connect(g); this.send(g, 1); o.start(t); o.stop(t + 1.6);
  }
  private beep(t: number) { const g = this.envGain(this.ambBus, t, 0.005, 0.06, 0.1, 0.03); this.osc('square', pick([880, 1320, 1760]), t, 0.2, this.filter('lowpass', 2500, 1, g)); }
  private wave(t: number) { const n = this.noiseSrc(true); const f = this.filter('lowpass', 500, 0.7); f.frequency.linearRampToValueAtTime(1800, t + 1.2); f.frequency.linearRampToValueAtTime(400, t + 3); n.connect(f); f.connect(this.envGain(this.ambBus, t, 1.1, 0.3, 1.8, 0.45)); n.start(t); n.stop(t + 3.4); }
  private gull(t: number) { const g = this.envGain(this.ambBus, t, 0.02, 0.1, 0.25, 0.025); this.send(g, 1); const o = this.osc('triangle', 1300, t, 0.4, g); o.frequency.linearRampToValueAtTime(1800, t + 0.1); o.frequency.linearRampToValueAtTime(1100, t + 0.35); }
  private chirp(t: number) {
    const base = rnd(1800, 4200), n = Math.floor(rnd(1, 4)), g = this.envGain(this.ambBus, t, 0.005, 0.05 * n, 0.12, 0.02); this.send(g, 0.8);
    for (let i = 0; i < n; i++) { const o = this.osc('sine', base, t + i * 0.07, 0.06, g); o.frequency.setValueAtTime(base, t + i * 0.07); o.frequency.exponentialRampToValueAtTime(base * rnd(1.3, 1.8), t + i * 0.07 + 0.05); }
  }
  private rumble(t: number) { const n = this.noiseSrc(true); const f = this.filter('lowpass', 90, 1); n.connect(f); f.connect(this.envGain(this.ambBus, t, 0.4, 0.4, 1.2, 0.6)); n.start(t); n.stop(t + 2.2); }
  private bubble(t: number) { const g = this.envGain(this.ambBus, t, 0.002, 0.01, 0.08, 0.04); const o = this.osc('sine', rnd(200, 500), t, 0.12, g); o.frequency.exponentialRampToValueAtTime(rnd(600, 1200), t + 0.08); }

  // ------------------------------------------------------------ sound effects
  /**
   * Play a one-shot. `pan` -1..1 places it in the stereo field, `vol` scales it (distance falloff).
   * Repeats of the same sound within `minGap` seconds are dropped.
   */
  play(name: SfxName, opts: { pan?: number; vol?: number; minGap?: number } = {}) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.settings.muted) return;
    const now = ctx.currentTime, gap = opts.minGap ?? 0.04;
    if ((this.lastPlayed.get(name) ?? -1) > now - gap) return;
    if (this.active > 24 && !['click', 'error', 'endturn', 'newturn', 'victory'].includes(name)) return;
    this.lastPlayed.set(name, now);
    this.active++; setTimeout(() => this.active--, 900);
    const out = this.panner(opts.pan ?? 0, this.gain(this.sfxBus, opts.vol ?? 1));
    const t = now + 0.005;
    const E = (a: number, h: number, r: number, p: number, to: AudioNode = out) => this.envGain(to, t, a, h, r, p);
    switch (name) {
      case 'click': this.osc('triangle', 1600, t, 0.05, E(0.001, 0.005, 0.04, 0.06)); break;
      case 'select': { const g = E(0.002, 0.04, 0.09, 0.07); this.osc('square', 1200, t, 0.08, this.filter('lowpass', 2400, 1, g)); this.osc('square', 1800, t + 0.06, 0.08, this.filter('lowpass', 2400, 1, E(0.002, 0.03, 0.08, 0.05))); break; }
      case 'move': case 'queue': { const g = E(0.003, 0.05, 0.12, 0.06); const o = this.osc('sine', name === 'queue' ? 900 : 600, t, 0.2, g); o.frequency.exponentialRampToValueAtTime(name === 'queue' ? 1400 : 1000, t + 0.12); break; }
      case 'error': { const g = E(0.003, 0.12, 0.08, 0.07); this.osc('square', 180, t, 0.22, this.filter('lowpass', 900, 1, g)); this.osc('square', 140, t, 0.22, this.filter('lowpass', 900, 1, g)); break; }
      case 'endturn': { const g = E(0.01, 0.2, 0.9, 0.12); this.send(g, 0.6); [0, 7, 12].forEach((s, i) => this.osc('triangle', mtof(57 + s), t + i * 0.07, 1.2, g)); break; }
      case 'newturn': { const g = E(0.02, 0.1, 1.4, 0.08); this.send(g, 1); this.osc('sine', mtof(69), t, 1.6, g); this.osc('sine', mtof(76), t + 0.12, 1.5, g); break; }
      case 'build': { for (let i = 0; i < 3; i++) { const n = this.noiseSrc(); const f = this.filter('bandpass', 2500, 3, E(0.001, 0.01, 0.06, 0.12)); n.connect(f); n.start(t + i * 0.11); n.stop(t + i * 0.11 + 0.1); this.osc('square', 300, t + i * 0.11, 0.04, this.filter('lowpass', 800, 1, E(0.001, 0.01, 0.05, 0.05))); } break; }
      case 'complete': case 'unitready': { const g = E(0.005, 0.15, 0.7, 0.08); this.send(g, 0.8); const base = name === 'complete' ? 64 : 67; [0, 4, 7, 12].forEach((s, i) => this.osc('triangle', mtof(base + s), t + i * 0.08, 0.8, g)); break; }
      case 'research': { const g = E(0.01, 0.3, 1.6, 0.08); this.send(g, 1.3); [0, 4, 7, 11, 14].forEach((s, i) => this.bellTo(mtof(72 + s), t + i * 0.09, g)); break; }
      case 'popup': { const g = E(0.05, 0.2, 0.9, 0.06); this.send(g, 1); this.osc('sine', mtof(62), t, 1.1, g); this.osc('sine', mtof(69), t + 0.05, 1.1, g); break; }
      case 'alert': { for (let i = 0; i < 3; i++) { const g = this.envGain(out, t + i * 0.32, 0.01, 0.16, 0.08, 0.08); this.osc('sawtooth', 560, t + i * 0.32, 0.26, this.filter('lowpass', 1600, 2, g)).frequency.linearRampToValueAtTime(760, t + i * 0.32 + 0.2); } break; }
      case 'victory': { const g = E(0.05, 1.2, 2.5, 0.12); this.send(g, 1); [0, 4, 7, 12, 16].forEach((s, i) => this.osc('sawtooth', mtof(55 + s), t + i * 0.15, 3.5, this.filter('lowpass', 1800, 1, g))); break; }
      case 'found': { const g = E(0.02, 0.4, 1.2, 0.1); this.send(g, 1); [0, 7, 12, 19].forEach((s, i) => this.osc('triangle', mtof(52 + s), t + i * 0.12, 1.6, g)); this.kick(t, out, 0.7); break; }
      case 'shot-kinetic': {
        // coilgun: sharp electric crack + metallic ring
        const n = this.noiseSrc(); const f = this.filter('highpass', 1400, 0.8, E(0.001, 0.005, 0.09, 0.35)); n.connect(f); n.start(t); n.stop(t + 0.12);
        const o = this.osc('square', 1900, t, 0.08, this.filter('bandpass', 2200, 4, E(0.001, 0, 0.07, 0.08))); o.frequency.exponentialRampToValueAtTime(500, t + 0.07);
        const b = this.osc('sine', 140, t, 0.12, E(0.001, 0, 0.1, 0.25)); b.frequency.exponentialRampToValueAtTime(60, t + 0.1);
        break;
      }
      case 'shot-energy': {
        const g = E(0.002, 0.02, 0.16, 0.12); this.send(g, 0.4);
        const o = this.osc('sawtooth', 2400, t, 0.2, this.filter('lowpass', 4000, 3, g)); o.frequency.exponentialRampToValueAtTime(240, t + 0.18);
        this.osc('sine', 1200, t, 0.18, g).frequency.exponentialRampToValueAtTime(300, t + 0.16);
        break;
      }
      case 'shot-heavy': case 'turret': {
        const n = this.noiseSrc(true); const f = this.filter('lowpass', name === 'turret' ? 1600 : 1100, 0.8, E(0.001, 0.02, 0.35, 0.6)); n.connect(f); n.start(t); n.stop(t + 0.45);
        const o = this.osc('sine', 90, t, 0.4, E(0.001, 0.02, 0.32, 0.5)); o.frequency.exponentialRampToValueAtTime(38, t + 0.3);
        const c = this.noiseSrc(); c.connect(this.filter('highpass', 2500, 1, E(0.001, 0, 0.05, 0.25))); c.start(t); c.stop(t + 0.07);
        break;
      }
      case 'missile': case 'launch': {
        const n = this.noiseSrc(); const f = this.filter('bandpass', 600, 1.2); f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(name === 'launch' ? 200 : 2400, t + (name === 'launch' ? 2.5 : 0.9));
        n.connect(f); f.connect(E(0.03, name === 'launch' ? 1.6 : 0.5, 0.7, 0.35)); n.start(t); n.stop(t + (name === 'launch' ? 3 : 1.4));
        if (name === 'launch') this.osc('sawtooth', 50, t, 2.8, this.filter('lowpass', 160, 1, E(0.4, 1.5, 0.9, 0.3)));
        break;
      }
      case 'impact': {
        const n = this.noiseSrc(); const f = this.filter('bandpass', 1800, 1.5, E(0.001, 0.005, 0.08, 0.25)); n.connect(f); n.start(t); n.stop(t + 0.1);
        this.osc('triangle', rnd(700, 1100), t, 0.12, E(0.001, 0, 0.1, 0.06)).frequency.exponentialRampToValueAtTime(300, t + 0.1);
        break;
      }
      case 'explosion': {
        const g = E(0.002, 0.08, 1.4, 0.8); this.send(g, 0.5);
        const n = this.noiseSrc(true); const f = this.filter('lowpass', 2200, 0.7, g); f.frequency.exponentialRampToValueAtTime(120, t + 1.2); n.connect(f); n.start(t); n.stop(t + 1.6);
        const o = this.osc('sine', 70, t, 1, E(0.002, 0.05, 0.8, 0.7)); o.frequency.exponentialRampToValueAtTime(28, t + 0.8);
        const c = this.noiseSrc(); c.connect(this.filter('highpass', 1800, 1, E(0.001, 0.02, 0.25, 0.3))); c.start(t); c.stop(t + 0.3);
        break;
      }
      case 'melee': case 'roar': {
        const g = E(0.02, name === 'roar' ? 0.3 : 0.06, name === 'roar' ? 0.5 : 0.15, 0.25);
        const o = this.osc('sawtooth', name === 'roar' ? 95 : 160, t, 0.9, this.filter('lowpass', 900, 3, g));
        o.frequency.linearRampToValueAtTime(name === 'roar' ? 70 : 80, t + 0.6);
        const lfo = this.ctx!.createOscillator(); lfo.frequency.value = 28; const lg = this.ctx!.createGain(); lg.gain.value = 25; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + 1);
        const n = this.noiseSrc(); n.connect(this.filter('bandpass', 1200, 1, E(0.005, 0.05, 0.12, 0.2))); n.start(t); n.stop(t + 0.25);
        break;
      }
      case 'bombard': {   // shells whistling down from orbit, then a deep layered blast
        const w = this.osc('sine', 2200, t, 1.1, E(0.05, 0.6, 0.3, 0.07)); w.frequency.exponentialRampToValueAtTime(260, t + 1.0);
        const t2 = t + 1.0, g = this.envGain(out, t2, 0.002, 0.12, 1.8, 0.9); this.send(g, 0.6);
        const n = this.noiseSrc(true); const f = this.filter('lowpass', 1800, 0.7, g); f.frequency.setValueAtTime(1800, t2); f.frequency.exponentialRampToValueAtTime(90, t2 + 1.6); n.connect(f); n.start(t2); n.stop(t2 + 2);
        const o = this.osc('sine', 55, t2, 1.4, this.envGain(out, t2, 0.002, 0.05, 1.2, 0.8)); o.frequency.exponentialRampToValueAtTime(24, t2 + 1.2);
        this.kick(t2 + 0.25, out, 0.5);
        break;
      }
      case 'satcrash': {  // re-entry roar rising to an impact
        const n = this.noiseSrc(true); const f = this.filter('bandpass', 300, 0.9, this.envGain(out, t, 1.2, 0.4, 0.2, 0.35)); f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2600, t + 1.6); n.connect(f); n.start(t); n.stop(t + 1.9);
        const t2 = t + 1.7, g = this.envGain(out, t2, 0.002, 0.1, 1.2, 0.7); this.send(g, 0.5);
        const b = this.noiseSrc(true); b.connect(this.filter('lowpass', 1400, 0.7, g)); b.start(t2); b.stop(t2 + 1.4);
        this.osc('sine', 62, t2, 1, this.envGain(out, t2, 0.002, 0.04, 0.9, 0.6)).frequency.exponentialRampToValueAtTime(28, t2 + 0.9);
        const c = this.noiseSrc(); c.connect(this.filter('highpass', 3000, 1, this.envGain(out, t2, 0.001, 0.05, 0.6, 0.2))); c.start(t2); c.stop(t2 + 0.7);   // scattering debris
        break;
      }
      case 'spacebattle': {  // distant beam fire and muffled detonations
        for (let i = 0; i < 6; i++) {
          const ti = t + i * 0.22 + Math.random() * 0.1, g = this.envGain(out, ti, 0.002, 0.02, 0.18, 0.07); this.send(g, 0.8);
          this.osc('sawtooth', rnd(1600, 2600), ti, 0.2, this.filter('lowpass', 3000, 2, g)).frequency.exponentialRampToValueAtTime(rnd(200, 400), ti + 0.18);
        }
        for (let i = 0; i < 3; i++) {
          const ti = t + 0.3 + i * 0.45, g = this.envGain(out, ti, 0.01, 0.1, 0.9, 0.35); this.send(g, 1.2);
          const n = this.noiseSrc(true); n.connect(this.filter('lowpass', 500, 0.7, g)); n.start(ti); n.stop(ti + 1);
        }
        break;
      }
      case 'treaty': {  // warm chord with a bell on top: an agreement signed
        const g = E(0.08, 0.6, 1.8, 0.07); this.send(g, 1.2);
        [0, 4, 7].forEach(sv => this.osc('triangle', mtof(55 + sv), t, 2.2, this.filter('lowpass', 1600, 0.7, g)));
        [12, 16, 19, 24].forEach((sv, i) => this.bellTo(mtof(67 + sv - 12), t + 0.25 + i * 0.12, this.envGain(out, t + 0.25 + i * 0.12, 0.002, 0, 1.2, 0.05)));
        break;
      }
      case 'proposal': {  // a question: two soft tones rising, then a third left hanging
        const g = E(0.03, 0.2, 1, 0.06); this.send(g, 1);
        this.osc('sine', mtof(64), t, 0.5, g); this.osc('sine', mtof(69), t + 0.18, 0.5, g); this.osc('sine', mtof(71), t + 0.36, 0.9, g);
        break;
      }
      case 'war': {  // low brass stab and war drums
        const g = E(0.02, 0.4, 1.1, 0.14); this.send(g, 0.7);
        [0, 6, 12].forEach(sv => this.osc('sawtooth', mtof(38 + sv), t, 1.6, this.filter('lowpass', 700, 2, g)));
        for (let i = 0; i < 3; i++) this.kick(t + 0.45 + i * 0.28, out, 0.7);
        break;
      }
      case 'landing': {  // dropships: rising thrust then heavy touchdown
        const n = this.noiseSrc(); const f = this.filter('bandpass', 400, 1, this.envGain(out, t, 0.4, 0.4, 0.3, 0.25)); f.frequency.setValueAtTime(1600, t); f.frequency.exponentialRampToValueAtTime(260, t + 1.1); n.connect(f); n.start(t); n.stop(t + 1.3);
        this.kick(t + 1.1, out, 0.8); this.kick(t + 1.3, out, 0.6);
        break;
      }
      case 'jump': {
        const g = E(0.3, 0.2, 1.2, 0.2); this.send(g, 1.5);
        const o = this.osc('sawtooth', 60, t, 1.8, this.filter('lowpass', 1200, 6, g)); o.frequency.exponentialRampToValueAtTime(900, t + 0.7); o.frequency.exponentialRampToValueAtTime(40, t + 1.6);
        break;
      }
    }
  }
  private bellTo(f: number, t: number, to: AudioNode) { this.osc('sine', f, t, 1.8, to); this.osc('sine', f * 2.76, t, 0.6, this.envGain(to, t, 0.002, 0, 0.5, 0.3)); }

  /**
   * Movement sound lasting `dur` seconds: boots for infantry, engines for vehicles, motor and splash for boats.
   * Returns nothing; voices end on their own.
   */
  movement(cat: string, model: string, dur: number, pan: number, vol: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.settings.muted || vol < 0.03) return;
    if (this.active > 18) return;
    this.active++; setTimeout(() => this.active--, dur * 1000);
    const out = this.panner(pan, this.gain(this.sfxBus, vol));
    const t = ctx.currentTime + 0.01;
    if (cat === 'infantry' || model === 'beast' || model === 'walker') {
      // footsteps: soft gravel crunches at marching pace, two feet per squad member blurred together
      const heavy = model === 'walker' || model === 'exo';
      const step = heavy ? 0.42 : model === 'beast' ? 0.26 : 0.3;
      for (let k = 0; k * step < dur; k++) {
        const tt = t + k * step + rnd(-0.02, 0.02);
        const n = this.noiseSrc(); const f = this.filter('bandpass', heavy ? 300 : rnd(900, 1400), 1.2, this.envGain(out, tt, 0.004, 0.01, heavy ? 0.16 : 0.07, heavy ? 0.4 : 0.16));
        n.connect(f); n.start(tt); n.stop(tt + 0.2);
        if (heavy) { const o = this.osc('sine', 70, tt, 0.15, this.envGain(out, tt, 0.002, 0, 0.12, 0.3)); o.frequency.exponentialRampToValueAtTime(40, tt + 0.1); }
      }
      return;
    }
    if (cat === 'water') {
      const n = this.noiseSrc(true, true); const f = this.filter('lowpass', 700, 0.8); const g = this.envGain(out, t, 0.4, Math.max(0.1, dur - 0.9), 0.5, 0.35);
      n.connect(f); f.connect(g); n.start(t); n.stop(t + dur + 0.2);
      this.osc('sawtooth', 48, t, dur, this.filter('lowpass', 220, 1, this.envGain(out, t, 0.3, Math.max(0.1, dur - 0.8), 0.5, 0.12)));
      return;
    }
    // vehicles: engine drone that revs up and settles, plus tyre/track noise
    const hover = model === 'hover';
    const base = hover ? 180 : model === 'tank' ? 34 : model === 'rover' ? 70 : 52;
    const flt = this.filter('lowpass', hover ? 1800 : 380, 2);
    const g = this.envGain(out, t, 0.25, Math.max(0.1, dur - 0.7), 0.45, hover ? 0.1 : 0.22);
    flt.connect(g);
    const lfo = ctx.createOscillator(); lfo.frequency.value = hover ? 6 : 11; const lg = ctx.createGain(); lg.gain.value = base * 0.06; lfo.connect(lg);
    lfo.start(t); lfo.stop(t + dur + 0.3);
    for (const det of [0, 9]) {
      const o = this.osc(hover ? 'triangle' : 'sawtooth', base, t, dur + 0.3, flt, det);
      o.frequency.setValueAtTime(base * 0.8, t); o.frequency.linearRampToValueAtTime(base * 1.25, t + 0.4); o.frequency.linearRampToValueAtTime(base, t + Math.max(0.5, dur - 0.3));
      lg.connect(o.frequency); // engine wobble
    }
    const n = this.noiseSrc(true, true); const nf = this.filter('bandpass', model === 'tank' ? 220 : 600, 0.9); n.connect(nf); nf.connect(this.envGain(out, t, 0.2, Math.max(0.1, dur - 0.6), 0.4, model === 'tank' ? 0.3 : 0.15)); n.start(t); n.stop(t + dur + 0.2);
  }
}

export const audio = new Audio();
