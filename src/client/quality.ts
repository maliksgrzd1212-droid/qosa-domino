import { LS } from './net.ts';

/** 2: tam, 1: orta, 0: yüngül. "auto" rejimində telefon oyun gedə-gedə ölçülür. */
export type Tier = 0 | 1 | 2;
export type Gfx = 'auto' | 'high' | 'light';
export const PIXELS = [1, 1.5, 2] as const, SHADOW = [0, 1024, 2048] as const;
const WEEK = 7 * 864e5;

function learned(): Tier | null {
  const [t, at] = (LS.get('qosa.tier') ?? '').split(':').map(Number);
  // Həftədə bir yenidən ölç: telefon o vaxt sadəcə qızmış ola bilər
  return (t === 0 || t === 1) && Date.now() - at < WEEK ? t : null;
}
const guess = (): Tier => (((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 3 ? 1 : 2);

const saved = LS.get('qosa.gfx');
export const gfx: { mode: Gfx; auto: Tier } = { mode: saved === 'high' || saved === 'light' ? saved : 'auto', auto: learned() ?? guess() };
export function setGfx(mode: Gfx) { gfx.mode = mode; LS.set('qosa.gfx', mode === 'auto' ? null : mode); if (mode === 'auto') { LS.set('qosa.tier', null); gfx.auto = guess(); } }
export const tier = (): Tier => (gfx.mode === 'high' ? 2 : gfx.mode === 'light' ? 0 : gfx.auto);

/** Kadrlar arası vaxtı ölçür. Medianı 24 ms-dən böyükdürsə (≈42 kadr/s-dən az) bir pillə endirir. */
export class Meter {
  private d: number[] = [];
  private last = 0;
  constructor(private n = 45, private limit = 24) {}
  /** Fasilədən sonrakı ilk kadr sayılmır */
  pause() { this.last = 0; }
  tick(now: number): boolean {
    const dt = now - this.last, had = this.last > 0;
    this.last = now;
    if (!had || dt > 250) return false;
    this.d.push(dt);
    if (this.d.length < this.n) return false;
    const m = this.d.sort((a, b) => a - b)[this.n >> 1];
    this.d = [];
    if (m <= this.limit || gfx.mode !== 'auto' || gfx.auto === 0) return false;
    gfx.auto = (gfx.auto - 1) as Tier;
    LS.set('qosa.tier', `${gfx.auto}:${Date.now()}`);
    return true;
  }
}
