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
  return ctx;
}
addEventListener('pointerdown', () => ac(), { passive: true });

export function clack(power = 1) {
  const c = ac(); if (!c) return;
  const t = c.currentTime, n = c.createBufferSource(), b = c.createBuffer(1, c.sampleRate * 0.09, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.0045));
  n.buffer = b;
  const v = 0.94 + Math.random() * 0.12;
  for (const [f, q, g] of [[2350, 9, 1.5], [3900, 12, 0.8], [980, 5, 1.1]]) {
    const k = c.createBiquadFilter(); k.type = 'bandpass'; k.frequency.value = f * v; k.Q.value = q;
    const a = c.createGain(); a.gain.value = g * power; n.connect(k); k.connect(a); a.connect(out);
  }
  n.start(t);
  const o = c.createOscillator(), a = c.createGain();
  o.frequency.setValueAtTime(170 * v, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.07);
  a.gain.setValueAtTime(0.5 * power, t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  o.connect(a); a.connect(out); o.start(t); o.stop(t + 0.12);
}
function pluck(f: number, at: number, g = 0.35) {
  const c = ac(); if (!c) return;
  const N = Math.round(c.sampleRate / f), len = Math.floor(c.sampleRate * 0.9), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < N; i++) d[i] = Math.random() * 2 - 1;
  for (let i = N; i < len; i++) d[i] = (d[i - N] * 0.5 + d[i - N + (i % N ? 1 : 0)] * 0.5) * 0.994;
  const s = c.createBufferSource(), a = c.createGain(); s.buffer = b; a.gain.value = g;
  s.connect(a); a.connect(out); s.start(c.currentTime + at);
}
// Şur ladına yaxın pillələr
const SHUR = [293.7, 318, 349.2, 392, 440, 466.2, 523.3, 587.3];
export const sfx = {
  score(n: number) { const k = Math.min(5, Math.max(2, Math.round(n / 5) + 1)); for (let i = 0; i < k; i++) pluck(SHUR[(i * 2) % 8] * (i > 3 ? 2 : 1), i * 0.065); },
  turn() { pluck(440, 0, 0.18); pluck(587.3, 0.09, 0.16); },
  win() { [0, 2, 4, 7, 6, 7].forEach((i, k) => pluck(SHUR[i], k * 0.13, 0.4)); pluck(293.7, 0.8, 0.4); },
  lose() { [5, 4, 2, 0].forEach((i, k) => pluck(SHUR[i] / 2, k * 0.17, 0.35)); },
  tap() { clack(0.25); },
  msg() { pluck(523.3, 0, 0.2); },
  shuffle() { for (let i = 0; i < 7; i++) setTimeout(() => clack(0.3 + Math.random() * 0.3), i * 70 + Math.random() * 30); },
};
export function buzz(s: 'light' | 'medium' | 'heavy' = 'light') {
  if (!prefs.haptic) return;
  if (native) void Haptics.impact({ style: s === 'light' ? ImpactStyle.Light : s === 'medium' ? ImpactStyle.Medium : ImpactStyle.Heavy }).catch(() => {});
  else navigator.vibrate?.(s === 'light' ? 8 : s === 'medium' ? 18 : 35);
}
