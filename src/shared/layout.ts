/**
 * Lövhənin 2D düzülüşü. Vahid: daşın eni = 1, uzunu = 2.
 * Daşlar qoyulma ardıcıllığı ilə yerləşir, ona görə qoyulmuş daş heç vaxt tərpənmir.
 */
import type { Board, End, Placed } from './engine.ts';

export interface Slot { x: number; y: number; dx: number; dy: number; double: boolean; w: number; h: number }
type V = [number, number];
interface Tip { x: number; y: number; d: V; double: boolean }
const EPS = 1e-6;
const GAP = 0.04;

function rectAt(tip: Tip, d: V, double: boolean): { slot: Slot; tip: Tip } | null {
  const straight = tip.d[0] === d[0] && tip.d[1] === d[1];
  // tip = axırıncı yarının mərkəzi. Qoşa eninə durur: döngədə onun qısa ucundan çıxılır.
  const step = straight ? 1 : tip.double ? 1.5 : 1;
  const g = GAP;
  const hx = tip.x + d[0] * (step + g), hy = tip.y + d[1] * (step + g);
  if (double) {
    return { slot: { x: hx, y: hy, dx: d[0], dy: d[1], double, w: d[0] ? 1 : 2, h: d[0] ? 2 : 1 }, tip: { x: hx, y: hy, d, double } };
  }
  return {
    slot: { x: hx + d[0] / 2, y: hy + d[1] / 2, dx: d[0], dy: d[1], double, w: d[0] ? 2 : 1, h: d[0] ? 1 : 2 },
    tip: { x: hx + d[0], y: hy + d[1], d, double },
  };
}

const overlap = (a: Slot, b: Slot, m: number) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + m - EPS && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + m - EPS;

const DIR: Record<End, V> = { L: [-1, 0], R: [1, 0], U: [0, 1], D: [0, -1] };
/** Kənara çatanda üstün dönmə istiqaməti: hər qol öz rübündə qalır */
const TURN: Record<End, V> = { R: [0, 1], U: [-1, 0], L: [0, -1], D: [1, 0] };

export interface Layout { slots: Slot[]; next: Partial<Record<End, (double: boolean) => Slot>> }

/** Çox nadir halda qol sıxılsa, lövhə daha geniş sərhədlə yenidən düzülür. */
export function layoutBoard(b: Board, x = 4.6, y = 5.6): Layout {
  let first: Layout | null = null;
  for (const g of [0, 1.5, 3, 5, 8]) {
    const l = tryLayout(b, { x: x + g, y: y + g });
    first ??= l;
    if (l.slots.every((s, i) => l.slots.slice(0, i).every((q) => !overlap(s, q, -0.01)))) return l;
  }
  return first!;
}

function tryLayout(b: Board, bounds: { x: number; y: number }): Layout {
  const slots: Slot[] = [];
  const tips: Partial<Record<End, Tip>> = {};
  const lastOf: Partial<Record<End, number>> = {};
  let phoneSeen = -1;

  /** Qoşanın uzun tərəfi zəncirə perpendikulyardırmı (adi hal) */
  const isLong = (s: Slot) => (s.dx ? s.h > s.w : s.w > s.h);
  const armDir = (s: Slot, e: 'U' | 'D'): V => (s.dx ? DIR[e] : e === 'U' ? [-1, 0] : [1, 0]);

  const arms = (s: Slot, ends: ('U' | 'D')[] = ['U', 'D']): Slot[] => ends.flatMap((e) => {
    const [dx, dy] = armDir(s, e);
    // Qolun birinci daşı eninə qoşa ola bilər: yaxında 2, sonra 1 enində yer
    const near = isLong(s) ? 1.04 : 0.54;
    return [[near + 0.5, 1, 2], [near + 1.5, 1.1, 1]].map(([o, l, w]) =>
      ({ ...s, x: s.x + dx * o, y: s.y + dy * o, w: dx ? l : w, h: dx ? w : l }));
  });

  const reserved = (skip: number): Slot[] => {
    // Telefon ola biləcək qoşaların yuxarı-aşağısını boş saxla
    const r: Slot[] = [];
    b.order.slice(0, slots.length).forEach((p, i) => {
      if (!p.double || i === skip) return;
      if (phoneSeen >= 0 ? i !== phoneSeen : !(p.end === 'O' || p.end === 'L' || p.end === 'R')) return;
      const s = slots[i];
      r.push(...arms(s, (['U', 'D'] as const).filter((e) => lastOf[e] === undefined)));
    });
    return r;
  };

  const free = (s: Slot, parent: number, bx: number, by: number, extra: Slot[], hard: Slot[], m = 0.22) => {
    if (Math.abs(s.x) + s.w / 2 > bx || Math.abs(s.y) + s.h / 2 > by) return false;
    for (let i = 0; i < slots.length; i++) if (overlap(s, slots[i], i === parent ? 0 : m)) return false;
    for (const e of extra) if (overlap(s, e, 0.1)) return false;
    for (const h of hard) if (overlap(s, h, 0)) return false;
    return true;
  };

  /** Bu mövqedən sonra daha neçə daş sığar (dərinliyi məhdud axtarış) */
  const room = (tip: Tip, end: End, depth: number, bx: number, by: number, trail: Slot[], hard: Slot[]): number => {
    if (!depth) return 0;
    let best = 0;
    for (const d of dirs(tip, end)) {
      const c = rectAt(tip, d, false)!;
      const near = trail[trail.length - 1];
      if (!free(c.slot, -2, bx, by, trail.filter((t) => t !== near), hard) || overlap(c.slot, near, 0)) continue;
      best = Math.max(best, 1 + room(c.tip, end, depth - 1, bx, by, [...trail, c.slot], hard));
      if (best === depth) break;
    }
    return best;
  };

  const dirs = (tip: Tip, end: End): V[] => {
    const t = TURN[end];
    const cross: V[] = tip.d[0] !== 0 ? [[0, 1], [0, -1]] : [[-1, 0], [1, 0]];
    cross.sort((a, c) => (c[0] === t[0] && c[1] === t[1] ? 1 : 0) - (a[0] === t[0] && a[1] === t[1] ? 1 : 0));
    // Qoşadan sonra yalnız düz: yandan çıxmaq telefon kimi görünərdi (son çarə kimi sınanır)
    return [tip.d, ...cross];
  };

  /** Ucdan lövhənin kənarına bir daş enində yol qalıbmı (0.5 addımlı şəbəkədə BFS) */
  const N = 48, OFF = N / 2;
  const escapes = (tip: Tip, own: number, extra: Slot, hard: Slot[]): boolean => {
    const g = new Uint8Array(N * N);
    const block = (s: Slot, m: number) => {
      const ex = (s.w + 1) / 2 + m - 0.01, ey = (s.h + 1) / 2 + m - 0.01;
      const x0 = Math.max(0, Math.ceil((s.x - ex) * 2 + OFF)), x1 = Math.min(N - 1, Math.floor((s.x + ex) * 2 + OFF));
      const y0 = Math.max(0, Math.ceil((s.y - ey) * 2 + OFF)), y1 = Math.min(N - 1, Math.floor((s.y + ey) * 2 + OFF));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * N + x] = 1;
    };
    for (let i = 0; i < slots.length; i++) if (i !== own) block(slots[i], 0.2);
    if (own !== -9) block(extra, 0.2);
    for (const h of hard) block(h, 0);
    const q: number[] = [];
    const push = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= N || y >= N || g[y * N + x]) return;
      g[y * N + x] = 1; q.push(y * N + x);
    };
    const sides: V[] = tip.double ? [tip.d] : [tip.d, [tip.d[1], tip.d[0]], [-tip.d[1], -tip.d[0]]];
    for (const d of sides) {
      const x = (tip.x + d[0] * 1.04) * 2 + OFF, y = (tip.y + d[1] * 1.04) * 2 + OFF;
      push(Math.round(x), Math.round(y));
    }
    for (let i = 0; i < q.length; i++) {
      const x = q[i] % N, y = (q[i] / N) | 0;
      if (x < 2 || y < 2 || x > N - 3 || y > N - 3) return true;
      push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
    }
    return false;
  };

  const armTip = (end: End): Tip => {
    const s = slots[phoneSeen];
    const d = armDir(s, end as 'U' | 'D');
    const o = isLong(s) ? 0.5 : 0;
    return { x: s.x + d[0] * o, y: s.y + d[1] * o, d, double: false };
  };

  const choose = (end: End, double: boolean): { slot: Slot; tip: Tip } => {
    const newArm = !tips[end];
    const tip = tips[end] ?? armTip(end);
    const parent = newArm ? phoneSeen : lastOf[end]!;
    const hard = reserved(newArm ? phoneSeen : -1);
    const ds = newArm ? [tip.d] : dirs(tip, end);
    const cands: { slot: Slot; tip: Tip; esc: boolean; k: number }[] = [];
    // Pillələr: normal boşluq → sıx → qoşa uzununa (çox nadir)
    for (const [m, inline] of [[0.22, false], [0.02, false], [0.22, true], [0.02, true]] as const) {
      if (cands.some((c) => c.esc) || (inline && !double)) break;
      for (let k = 0; k < ds.length; k++) {
        const c = rectAt(tip, ds[k], double && !inline)!;
        c.slot.double = double;
        if (!free(c.slot, parent, 99, 99, [], hard, m)) continue;
        let esc = escapes(c.tip, -9, c.slot, hard);
        // Telefon ola biləcək qoşanın hər iki yanı boş qalmalıdır
        if (double && phoneSeen < 0) esc &&= arms(c.slot).every((r) => slots.every((q, i) => i === parent || !overlap(r, q, 0)));
        for (const e of ['L', 'R', 'U', 'D'] as End[]) {
          if (!esc || e === end) continue;
          const t = tips[e] ?? (phoneSeen >= 0 ? armTip(e) : null);
          if (t) esc = escapes(t, tips[e] ? lastOf[e]! : phoneSeen, c.slot, tips[e] ? hard : []);
        }
        cands.push({ ...c, esc, k: k + (m < 0.1 ? 3 : 0) + (inline ? 3 : 0) });
      }
    }
    if (!cands.length) {
      // Rezervləri nəzərə almadan istənilən boş yer
      for (let k = 0; k < ds.length; k++) for (const dbl of double ? [true, false] : [false]) {
        const c = rectAt(tip, ds[k], dbl)!;
        c.slot.double = double;
        if (free(c.slot, parent, 99, 99, [], [], 0)) cands.push({ ...c, esc: false, k });
      }
    }
    const pool = cands.some((c) => c.esc) ? cands.filter((c) => c.esc) : cands;
    if (!pool.length) return rectAt(tip, tip.d, double)!;
    let best = pool[0], bestV = -Infinity;
    for (const c of pool) {
      let v = -c.k * 0.1 - (tip.double && c.k ? 6 : 0);
      for (let grow = 0; grow < 8; grow++) {
        const bx = bounds.x + grow, by = bounds.y + grow;
        if (Math.abs(c.slot.x) + c.slot.w / 2 > bx || Math.abs(c.slot.y) + c.slot.h / 2 > by) { v -= 3; continue; }
        const r = room(c.tip, end, 4, bx, by, [c.slot], hard);
        if (r >= 3) break;
        v -= 3 - r;
        if (grow > 2) break;
      }
      if (v > bestV) { bestV = v; best = c; }
    }
    return best;
  };

  const put = (p: Placed) => {
    if (p.end === 'O') {
      slots.push({ x: 0, y: 0, dx: 1, dy: 0, double: p.double, w: p.double ? 1 : 2, h: p.double ? 2 : 1 });
      const o = p.double ? 0 : 0.5;
      tips.R = { x: o, y: 0, d: [1, 0], double: p.double };
      tips.L = { x: -o, y: 0, d: [-1, 0], double: p.double };
      lastOf.L = lastOf.R = 0;
      return;
    }
    const c = choose(p.end, p.double);
    const covered = lastOf[p.end];
    slots.push(c.slot);
    tips[p.end] = c.tip;
    lastOf[p.end] = slots.length - 1;
    if (phoneSeen < 0 && b.phone >= 0 && covered === b.phone
      && !(b.order[b.phone].end === 'O' && (lastOf.L === b.phone || lastOf.R === b.phone))) phoneSeen = b.phone;
  };
  b.order.forEach(put);

  const next: Layout['next'] = {};
  if (slots.length) {
    next.L = (dbl) => choose('L', dbl).slot;
    next.R = (dbl) => choose('R', dbl).slot;
    if (phoneSeen >= 0) { next.U = (dbl) => choose('U', dbl).slot; next.D = (dbl) => choose('D', dbl).slot; }
  }
  return { slots, next };
}
