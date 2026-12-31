import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LS, native } from './net.ts';

/** Bütün səslər yerində sintez olunur: daş şaqqıltısı və tar kimi sim (Karplus–Strong). */
let ctx: AudioContext | null = null;
let out: GainNode;
export const prefs = { sound: LS.get('qosa.sound') !== '0', haptic: LS.get('qosa.haptic') !== '0', autoDraw: LS.get('qosa.autodraw') === '1' };
export function setPref(k: keyof typeof prefs, v: boolean) { prefs[k] = v; LS.set(`qosa.${k.toLowerCase()}`, v ? '1' : '0'); }

function ac(): AudioContext | null {
  if (!prefs.sound) return null;
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
    out = ctx.createGain(); out.gain.value = 0.7;
    const c = ctx.createDynamicsCompressor(); out.connect(c); c.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  mixed ??= mixdown(ctx.sampleRate);
  return ctx;
}
addEventListener('pointerdown', () => ac(), { passive: true });

export function clack(power = 1) { const c = ac(); if (c) knock(c, out, c.currentTime, power); }
/** Daşın daşa və ya masaya dəyməsi: üç rezonans və qısa taxta gumbultusu */
function knock(c: BaseAudioContext, to: AudioNode, t: number, power: number, pitch = 1, body = 1) {
  const n = c.createBufferSource(), b = c.createBuffer(1, c.sampleRate * 0.09, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.0045));
  n.buffer = b;
  const v = (0.94 + Math.random() * 0.12) * pitch;
  for (const [f, q, g] of [[2350, 9, 1.5], [3900, 12, 0.8], [980, 5, 1.1]]) {
    const k = c.createBiquadFilter(); k.type = 'bandpass'; k.frequency.value = f * v; k.Q.value = q;
    const a = c.createGain(); a.gain.value = g * power; n.connect(k); k.connect(a); a.connect(to);
  }
  n.start(t);
  if (!body) return;
  const o = c.createOscillator(), a = c.createGain();
  o.frequency.setValueAtTime(170 * v, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.07);
  a.gain.setValueAtTime(0.5 * power * body, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  o.connect(a); a.connect(to); o.start(t); o.stop(t + 0.12);
}
/** Qarışdırmanın səsi əvvəlcədən stereo yazılır: iki əl iki tərəfdən, sürünmə, daş şaqqıltısı və otağın əks-sədası. Oyun vaxtı telefon yalnız hazır yazını çalır. */
let mixed: Promise<AudioBuffer> | null = null;
function mixdown(rate: number): Promise<AudioBuffer> {
  const L = 3.7, c = new OfflineAudioContext(2, Math.ceil(rate * L), rate), dry = c.createGain(), wet = c.createConvolver(), wg = c.createGain();
  const ir = c.createBuffer(2, Math.ceil(rate * 0.42), rate);
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (rate * 0.07)); }
  wet.buffer = ir; wg.gain.value = 0.16; dry.connect(c.destination); dry.connect(wet); wet.connect(wg); wg.connect(c.destination);
  const noise = c.createBuffer(1, Math.ceil(rate * 2), rate), nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  for (const side of [1, -1]) {
    const pan = c.createStereoPanner(); pan.pan.value = side * 0.55; pan.connect(dry);
    // Daşların arxası xalçada sürünür: hər yarım dairədə güclənib zəifləyir
    for (const [f, q, g] of [[620, 0.9, 0.2], [2600, 1.2, 0.07]]) {
      const n = c.createBufferSource(); n.buffer = noise; n.loop = true;
      const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q;
      const a = c.createGain(); a.gain.setValueAtTime(0, 0.5);
      for (let i = 0; i <= 44; i++) { const x = i / 44, w = Math.sin(Math.PI * x) ** 0.4; a.gain.linearRampToValueAtTime(g * w * (0.55 + 0.45 * Math.sin(x * Math.PI * 9.2 + (side > 0 ? 0 : Math.PI))), 0.55 + x * 1.85); }
      n.connect(b); b.connect(a); a.connect(pan); n.start(0, side > 0 ? 0 : 0.7); n.stop(2.6);
    }
    for (let t = 0.6; t < 2.38; t += 0.022 + Math.random() * 0.046) {
      const beat = 0.6 + 0.4 * Math.sin(((t - 0.6) / 1.76) * Math.PI * 9.2 + (side > 0 ? 0 : Math.PI));
      knock(c, pan, t, (0.08 + Math.random() ** 2 * 0.4) * beat, 0.82 + Math.random() * 0.5, 0.35);
    }
  }
  // Daşlar yerlərə paylanır və əldə düzülür
  for (let i = 0; i < 14; i++) knock(c, dry, 2.62 + i * 0.045 + Math.random() * 0.012, 0.26 + Math.random() * 0.2, 0.95 + (i % 3) * 0.08);
  return c.startRendering();
}
function pluck(f: number, at: number, g = 0.35) {
  const c = ac(); if (!c) return;
  const N = Math.round(c.sampleRate / f), len = Math.floor(c.sampleRate * 0.9), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < N; i++) d[i] = Math.random() * 2 - 1;
  for (let i = N; i < len; i++) d[i] = (d[i - N] * 0.5 + d[i - N + (i % N ? 1 : 0)] * 0.5) * 0.994;
  const s = c.createBufferSource(), a = c.createGain(); s.buffer = b; a.gain.value = g;
  s.connect(a); a.connect(out); s.start(c.currentTime + at);
}
/** Nağara zərbəsi: dəri membranın alçaq tonu və barmaq şaqqıltısı */
function drum(at: number, low = true, g = 0.7) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), a = c.createGain();
  o.frequency.setValueAtTime(low ? 150 : 310, t); o.frequency.exponentialRampToValueAtTime(low ? 58 : 210, t + 0.13);
  a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.001, t + (low ? 0.34 : 0.13));
  o.connect(a); a.connect(out); o.start(t); o.stop(t + 0.4);
}
/** Su damcısı: tezliyi qalxan qısa ton */
function drop(at: number, f: number, g = 0.22) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at, o = c.createOscillator(), a = c.createGain();
  o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 2.3, t + 0.1);
  a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + 0.015); a.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
  o.connect(a); a.connect(out); o.start(t); o.stop(t + 0.16);
}
// Şur ladına yaxın pillələr
const SHUR = [293.7, 318, 349.2, 392, 440, 466.2, 523.3, 587.3];
export const sfx = {
  score(n: number) { const k = Math.min(5, Math.max(2, Math.round(n / 5) + 1)); for (let i = 0; i < k; i++) pluck(SHUR[(i * 2) % 8] * (i > 3 ? 2 : 1), i * 0.065); },
  turn() { pluck(440, 0, 0.18); pluck(587.3, 0.09, 0.16); },
  /** Yallı ritmi üstündə tar */
  win() { [0, 2, 4, 7, 6, 7, 4, 7].forEach((i, k) => pluck(SHUR[i], k * 0.15, 0.4)); [0, 0.3, 0.45, 0.6, 0.9, 1.05, 1.2].forEach((t, i) => drum(t, i % 3 !== 1, i % 3 === 1 ? 0.35 : 0.6)); pluck(293.7, 1.2, 0.4); pluck(587.3, 1.2, 0.3); },
  hand() { [2, 4, 7].forEach((i, k) => pluck(SHUR[i], k * 0.09, 0.32)); drum(0, true, 0.4); },
  fish() { [420, 560, 380, 640, 500].forEach((f, k) => drop(k * 0.17 + (k % 2) * 0.05, f)); pluck(SHUR[3] / 2, 0.1, 0.3); pluck(SHUR[1] / 2, 0.55, 0.3); },
  knockout() { drum(0, true, 1.1); drum(0.09, true, 0.8); clack(1.2); SHUR.forEach((f, k) => pluck(f, 0.16 + k * 0.045, 0.3)); drum(0.6, true, 0.9); pluck(587.3, 0.6, 0.45); },
  lose() { [5, 4, 2, 0].forEach((i, k) => pluck(SHUR[i] / 2, k * 0.17, 0.35)); },
  tap() { clack(0.25); },
  msg() { pluck(523.3, 0, 0.2); },
  /** İki əl daşları sürüyür, sonda paylama */
  shuffle() {
    const c = ac(); if (!c) return;
    const at = c.currentTime;
    void (mixed ??= mixdown(c.sampleRate)).then((b) => { const late = c.currentTime - at; if (late > 2.5) return; const n = c.createBufferSource(), g = c.createGain(); g.gain.value = 1.25; n.buffer = b; n.connect(g); g.connect(out); n.start(0, late); }, () => { mixed = null; });
  },
};
export function buzz(s: 'light' | 'medium' | 'heavy' = 'light') {
  if (!prefs.haptic) return;
  if (native) void Haptics.impact({ style: s === 'light' ? ImpactStyle.Light : s === 'medium' ? ImpactStyle.Medium : ImpactStyle.Heavy }).catch(() => {});
  else navigator.vibrate?.(s === 'light' ? 8 : s === 'medium' ? 18 : 35);
}
