/**
 * Oyun mühərriki: Telefon 365 və 101.
 * Saf məntiq: şəbəkə, vaxt və UI yoxdur. Server bunu avtoritar icra edir,
 * client isə yalnız mümkün gedişləri göstərmək üçün istifadə edir.
 */
export type Game = 'telefon' | 'd101';
export type Mode = '2' | '3' | '4' | '2x2';
export type End = 'L' | 'R' | 'U' | 'D';

export interface Rules {
  game: Game;
  mode: Mode;
  /** Bazardan bir gedişdə neçə daş çəkilir */
  draw: 1 | 2;
  /** Telefon: rəqib bu həddi keçməyibsə qələbə ikiqat (Dominant) */
  dominant: 205 | 225 | 265;
  /** Telefon: bir gedişdə düz 35 xal oyunu bitirir */
  knockout35: boolean;
  /** Telefon: 300-ə çatan tərəf əl bonusu və 5-5 açılışı almır */
  noBonusAfter300: boolean;
  /** Telefon: bir neçə qoşanı birlikdə atmaq */
  multiDoubles: boolean;
  /** 101: uyğun daş ola-ola bazara getmək olar */
  drawAnytime: boolean;
  /** Kömək: oynanıla bilən daşlar işıqlanır */
  hints: boolean;
}

export const DEFAULT_RULES: Rules = {
  game: 'telefon', mode: '2', draw: 1, dominant: 225, knockout35: true,
  noBonusAfter300: true, multiDoubles: true, drawAnytime: false, hints: true,
};

export const target = (r: Rules) => (r.game === 'telefon' ? 365 : 101);
export const seatsOf = (m: Mode) => (m === '2' ? 2 : m === '3' ? 3 : 4);
export const teamOf = (m: Mode, seat: number) => (m === '2x2' ? seat % 2 : seat);
export const teamsOf = (m: Mode) => (m === '2x2' ? 2 : seatsOf(m));

/** Daşlar 0..27: [kiçik, böyük] */
export const TILES: readonly (readonly [number, number])[] = (() => {
  const t: [number, number][] = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) t.push([a, b]);
  return t;
})();
export const tileId = (a: number, b: number) =>
  TILES.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
export const isDouble = (t: number) => TILES[t][0] === TILES[t][1];
export const pips = (t: number) => TILES[t][0] + TILES[t][1];
export const handPips = (h: readonly number[]) => h.reduce((s, t) => s + pips(t), 0);

export interface Placed { tile: number; end: End | 'O'; inner: number; outer: number; double: boolean }
export interface Board {
  /** Qoyulma ardıcıllığı; ekran düzülüşü bundan hesablanır */
  order: Placed[];
  /** Hər ucda axırıncı daşın `order` indeksi, uc bağlıdırsa -1 */
  tips: Record<End, number>;
  /** Telefon daşının `order` indeksi, hələ yoxdursa -1 */
  phone: number;
}
export interface Play { tile: number; end: End | 'O' }

export interface HandResult {
  kind: 'out' | 'blocked' | 'tie' | 'knockout';
  /** Qazanan komanda, heç-heçədə -1 */
  team: number;
  bonus: number;
  /** Bonus yazılmadısa səbəb */
  note?: 'over300' | 'pending' | 'opened' | 'bank';
  hands: number[][];
}
export interface State {
  rules: Rules;
  phase: 'play' | 'handEnd' | 'gameEnd';
  hand: number;
  hands: number[][];
  bazar: number[];
  board: Board;
  turn: number;
  opener: number;
  /** İlk əldə məcburi açılış daşı */
  mustOpen: number | null;
  scores: number[];
  /** 101: 13-ə çatana qədər yığılan xal */
  pending: number[];
  opened: boolean[];
  bank: number;
  lastPlayer: number;
  passes: number;
  result: HandResult | null;
  winner: number;
  dominantWin: boolean;
}

export type Ev =
  | { t: 'deal'; hand: number; opener: number; redeal?: boolean }
  | { t: 'play'; seat: number; plays: Play[]; sum: number; score: number }
  | { t: 'draw'; seat: number; n: number; tiles?: number[] }
  | { t: 'pass'; seat: number }
  | { t: 'handEnd'; result: HandResult }
  | { t: 'gameEnd'; team: number; dominant: boolean };

export type Rng = () => number;
const ENDS: End[] = ['L', 'R', 'U', 'D'];

export const emptyBoard = (): Board => ({ order: [], tips: { L: -1, R: -1, U: -1, D: -1 }, phone: -1 });
const cloneBoard = (b: Board): Board => ({ order: b.order.slice(), tips: { ...b.tips }, phone: b.phone });

/* ---------- Lövhə ---------- */

/** Ucun qəbul etdiyi rəqəm, uc bağlıdırsa null */
export function endValue(b: Board, e: End): number | null {
  if (!b.order.length) return null;
  if (e === 'U' || e === 'D') {
    if (b.phone < 0) return null;
    return b.tips[e] < 0 ? b.order[b.phone].outer : b.order[b.tips[e]].outer;
  }
  const p = b.order[b.tips[e]];
  // Birinci daşın sol ucu "inner", sağ ucu "outer"-dir
  return p.end === 'O' && e === 'L' ? p.inner : p.outer;
}

export function openEnds(b: Board): { end: End; value: number }[] {
  const r: { end: End; value: number }[] = [];
  for (const end of ENDS) { const value = endValue(b, end); if (value !== null) r.push({ end, value }); }
  return r;
}

/** Açıq ucların cəmi. Ucdakı qoşa iki üzü ilə sayılır, telefonun boş qolları sayılmır. */
export function endsSum(b: Board): number {
  if (!b.order.length) return 0;
  if (b.order.length === 1) return b.order[0].inner + b.order[0].outer;
  let s = 0;
  for (const e of ENDS) {
    const i = b.tips[e];
    if (i < 0) continue;
    s += endValue(b, e)! * (b.order[i].double ? 2 : 1);
  }
  return s;
}

function place(b: Board, p: Play, game: Game): Board {
  const n = cloneBoard(b);
  const [x, y] = TILES[p.tile];
  if (!n.order.length) {
    n.order.push({ tile: p.tile, end: 'O', inner: x, outer: y, double: x === y });
    n.tips.L = n.tips.R = 0;
    return n;
  }
  const end = p.end as End;
  const v = endValue(n, end)!;
  n.order.push({ tile: p.tile, end, inner: v, outer: x === v ? y : x, double: x === y });
  const prevTip = n.tips[end];
  n.tips[end] = n.order.length - 1;
  // Sağı-solu ilk tutulan qoşa "telefon" olur
  if (game === 'telefon' && n.phone < 0 && (end === 'L' || end === 'R')) {
    const c = n.order[prevTip];
    if (c.double && !(c.end === 'O' && (n.tips.L === prevTip || n.tips.R === prevTip))) n.phone = prevTip;
  }
  return n;
}

const fits = (t: number, v: number) => TILES[t][0] === v || TILES[t][1] === v;
const five = (sum: number) => (sum > 0 && sum % 5 === 0 ? sum : 0);

/* ---------- Mümkün gedişlər ---------- */

export interface HandView { rules: Rules; board: Board; mustOpen: number | null }

export function singlePlays(v: HandView, hand: readonly number[]): Play[] {
  if (!v.board.order.length) {
    const ts = v.mustOpen !== null ? hand.filter((t) => t === v.mustOpen) : hand;
    return ts.map((tile) => ({ tile, end: 'O' as const }));
  }
  const r: Play[] = [];
  for (const { end, value } of openEnds(v.board))
    for (const tile of hand) if (fits(tile, value)) r.push({ tile, end });
  return r;
}

export function applyPlays(b: Board, plays: Play[], game: Game): Board {
  return plays.reduce((x, p) => place(x, p, game), b);
}

export function moveScore(v: HandView, plays: Play[]): number {
  return v.rules.game === 'telefon' && v.board.order.length
    ? five(endsSum(applyPlays(v.board, plays, 'telefon'))) : 0;
}

/** Bir gedişdə bir neçə qoşa: hamısı müxtəlif uclara və yalnız xal yazırsa */
export function multiPlays(v: HandView, hand: readonly number[]): Play[][] {
  if (v.rules.game !== 'telefon' || !v.rules.multiDoubles || !v.board.order.length) return [];
  const singles = singlePlays(v, hand).filter((p) => isDouble(p.tile));
  const out: Play[][] = [];
  const rec = (i: number, cur: Play[]) => {
    if (cur.length > 1 && moveScore(v, cur) > 0) out.push(cur);
    for (let j = i; j < singles.length; j++)
      if (!cur.some((c) => c.tile === singles[j].tile || c.end === singles[j].end)) rec(j + 1, [...cur, singles[j]]);
  };
  rec(0, []);
  return out;
}

export function legalMoves(v: HandView, hand: readonly number[]): Play[][] {
  return [...singlePlays(v, hand).map((p) => [p]), ...multiPlays(v, hand)];
}

/** Bazarın dibində toxunulmayan daş sayı */
export const reserve = (r: Rules) => (r.draw === 2 ? 2 : 1);
export const drawable = (r: Rules, bazar: number) => Math.max(0, bazar - reserve(r));

export function canDraw(r: Rules, bazarLeft: number, hasMove: boolean, boardEmpty: boolean): boolean {
  if (boardEmpty || drawable(r, bazarLeft) <= 0) return false;
  return !hasMove || (r.game === 'd101' && r.drawAnytime);
}

/* ---------- Oyunun gedişatı ---------- */

export function shuffle<T>(a: T[], rng: Rng): T[] {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

export function newGame(rules: Rules, rng: Rng): { state: State; events: Ev[] } {
  const teams = teamsOf(rules.mode);
  const state: State = {
    rules, phase: 'play', hand: 0, hands: [], bazar: [], board: emptyBoard(), turn: 0, opener: -1,
    mustOpen: null, scores: Array(teams).fill(0), pending: Array(teams).fill(0), opened: Array(teams).fill(false),
    bank: 0, lastPlayer: -1, passes: 0, result: null, winner: -1, dominantWin: false,
  };
  return { state, events: deal(state, rng) };
}

function deal(s: State, rng: Rng, redeal = false): Ev[] {
  const n = seatsOf(s.rules.mode);
  const pack = shuffle([...TILES.keys()], rng);
  s.hands = Array.from({ length: n }, () => pack.splice(0, 7));
  s.bazar = pack;
  s.board = emptyBoard();
  s.phase = 'play'; s.result = null; s.passes = 0; s.mustOpen = null;
  if (!redeal) s.hand++;
  if (s.opener < 0) firstOpener(s);
  s.turn = s.opener;
  return [{ t: 'deal', hand: s.hand, opener: s.opener, ...(redeal ? { redeal } : {}) }];
}

/** İlk əl. Telefon: 3-2, sonra 1-1…6-6, 0-0, ən kiçik daş. 101: ən kiçik qoşa, yoxdursa açılış çəkimi. */
function firstOpener(s: State) {
  const doubles = [1, 2, 3, 4, 5, 6, 0].map((d) => tileId(d, d));
  const order = s.rules.game === 'telefon' ? [tileId(3, 2), ...doubles] : doubles;
  for (;;) {
    for (const t of order) {
      const seat = s.hands.findIndex((h) => h.includes(t));
      if (seat >= 0) { s.opener = seat; s.mustOpen = t; return; }
    }
    if (s.rules.game === 'd101' && s.bazar.length > reserve(s.rules)) {
      for (const h of s.hands) if (s.bazar.length > reserve(s.rules)) h.push(s.bazar.pop()!);
      continue;
    }
    const all = s.hands.flatMap((h, seat) => h.map((t) => ({ t, seat })));
    all.sort((a, b) => pips(a.t) - pips(b.t) || a.t - b.t);
    s.opener = all[0].seat; s.mustOpen = all[0].t; return;
  }
}

export const view = (s: State): HandView => ({ rules: s.rules, board: s.board, mustOpen: s.mustOpen });
export const movesFor = (s: State, seat: number) => legalMoves(view(s), s.hands[seat]);

export type Action = { a: 'play'; plays: Play[] } | { a: 'draw' } | { a: 'pass' };
export class IllegalMove extends Error {}

/** Vəziyyəti yerində dəyişir. Qaydaya zidd gediş IllegalMove atır və heç nəyi dəyişmir. */
export function act(s: State, seat: number, action: Action, rng: Rng): Ev[] {
  if (s.phase !== 'play') throw new IllegalMove('Əl bitib');
  if (seat !== s.turn) throw new IllegalMove('Növbə sizdə deyil');
  const moves = movesFor(s, seat);
  const empty = !s.board.order.length;

  if (action.a === 'draw') {
    if (!canDraw(s.rules, s.bazar.length, moves.length > 0, empty)) throw new IllegalMove('Bazardan çəkmək olmaz');
    const n = Math.min(s.rules.draw, drawable(s.rules, s.bazar.length));
    const tiles = Array.from({ length: n }, () => s.bazar.pop()!);
    s.hands[seat].push(...tiles);
    return [{ t: 'draw', seat, n, tiles }];
  }

  if (action.a === 'pass') {
    if (moves.length) throw new IllegalMove('Gedişiniz var');
    if (drawable(s.rules, s.bazar.length) > 0) throw new IllegalMove('Əvvəlcə bazardan çəkin');
    s.passes++;
    s.turn = (s.turn + 1) % s.hands.length;
    return [{ t: 'pass', seat }];
  }

  const key = (ps: Play[]) => ps.map((p) => `${p.tile}${p.end}`).sort().join();
  const want = key(action.plays);
  const plays = moves.find((m) => key(m) === want);
  if (!plays) throw new IllegalMove('Bu daş ora uyğun gəlmir');

  s.board = applyPlays(s.board, plays, s.rules.game);
  s.hands[seat] = s.hands[seat].filter((t) => !plays.some((p) => p.tile === t));
  s.mustOpen = null; s.lastPlayer = seat; s.passes = 0;
  const team = teamOf(s.rules.mode, seat);
  const sum = endsSum(s.board);
  let score = 0;
  if (s.rules.game === 'telefon') {
    if (!empty) score = five(sum);
    // Açılış: yalnız ikinci əldən sonra 5-5 on xal yazır
    else if (s.hand > 1 && plays[0].tile === tileId(5, 5) && !over300(s, team)) score = 10;
  }
  s.scores[team] += score;
  const ev: Ev[] = [{ t: 'play', seat, plays, sum, score }];

  if (score === 35 && s.rules.knockout35) {
    s.result = { kind: 'knockout', team, bonus: 0, hands: s.hands.map((h) => h.slice()) };
    ev.push({ t: 'handEnd', result: s.result });
    return ev.concat(finish(s, team));
  }
  if (!s.hands[seat].length) return ev.concat(endHand(s, 'out', team));

  // Parada açılışa rəqiblərin cavabı yoxdursa, əl eyni açıcı ilə yenidən paylanır
  if (empty && s.rules.mode === '2x2' && s.rules.game === 'telefon'
    && [1, 3].every((d) => !singlePlays(view(s), s.hands[(seat + d) % 4]).length)) {
    s.scores[team] -= score;
    s.opener = seat;
    // İlk əlin açılış daşı yeni paylamada başqasına düşə bilər, ona görə açıcı istədiyi daşla açır
    return ev.concat(deal(s, rng, true));
  }

  s.turn = (seat + 1) % s.hands.length;
  if (blocked(s)) return ev.concat(endHand(s, 'blocked', -1));
  return ev;
}

const over300 = (s: State, team: number) => s.rules.noBonusAfter300 && s.scores[team] >= 300;

function blocked(s: State): boolean {
  const vals = openEnds(s.board).map((e) => e.value);
  const alive = (t: number) => vals.some((v) => fits(t, v));
  if (s.hands.some((h) => h.some(alive))) return false;
  // Bazarın çəkilə bilən hissəsində uyğun daş varsa, oyun davam edir
  return !s.bazar.slice(reserve(s.rules)).some(alive);
}

/** Əldə qalan xal. 101-də tək 0-0 on xal sayılır. */
function handValue(s: State, h: number[]): number {
  return s.rules.game === 'd101' && h.length === 1 && h[0] === tileId(0, 0) ? 10 : handPips(h);
}

function endHand(s: State, kind: 'out' | 'blocked', outTeam: number): Ev[] {
  const teams = teamsOf(s.rules.mode);
  const left = Array(teams).fill(0) as number[];
  s.hands.forEach((h, i) => { left[teamOf(s.rules.mode, i)] += handValue(s, h); });
  const total = left.reduce((a, b) => a + b, 0);
  let team = outTeam;
  let tie = false;
  if (kind === 'blocked') {
    const min = Math.min(...left);
    tie = left.filter((x) => x === min).length > 1;
    team = tie ? -1 : left.indexOf(min);
    if (tie && s.rules.game === 'd101') s.bank += total - min;
  }
  const r: HandResult = { kind: tie ? 'tie' : kind, team, bonus: 0, hands: s.hands.map((h) => h.slice()) };
  if (!tie) {
    let gain = total - left[team];
    if (s.rules.game === 'telefon') {
      gain = Math.ceil(gain / 5) * 5;
      if (over300(s, team)) r.note = 'over300';
      else { r.bonus = gain; s.scores[team] += gain; }
    } else {
      r.bonus = gain;
      for (let t = 0; t < teams; t++) if (t !== team && gain > 0) s.pending[t] = 0;
      if (s.opened[team]) s.scores[team] += gain;
      else {
        s.pending[team] += gain;
        if (s.pending[team] >= 13) {
          s.opened[team] = true; s.scores[team] += s.pending[team]; s.pending[team] = 0; r.note = 'opened';
        } else r.note = 'pending';
      }
      // Bank yalnız hesabı açıq olan qalibə yazılır, yoxsa gözləyir
      if (s.opened[team] && s.bank) { r.bonus += s.bank; s.scores[team] += s.bank; s.bank = 0; r.note ??= 'bank'; }
    }
  }
  s.result = r;
  s.opener = kind === 'blocked' ? s.lastPlayer : s.hands.findIndex((h) => !h.length);
  const ev: Ev[] = [{ t: 'handEnd', result: r }];
  const max = Math.max(...s.scores);
  if (max >= target(s.rules)) {
    // Hədəf keçiləndə əl sona çatır, xalı çox olan qalibdir; bərabərlikdə bir əl də oynanılır
    const top = s.scores.flatMap((x, i) => (x === max ? [i] : []));
    if (top.length === 1) return ev.concat(finish(s, top[0]));
  }
  s.phase = 'handEnd';
  return ev;
}

function finish(s: State, team: number): Ev[] {
  s.phase = 'gameEnd'; s.winner = team;
  const others = s.scores.filter((_, i) => i !== team);
  s.dominantWin = s.rules.game === 'telefon'
    ? others.every((x) => x < s.rules.dominant) : others.every((x) => x === 0);
  return [{ t: 'gameEnd', team, dominant: s.dominantWin }];
}

export function nextHand(s: State, rng: Rng): Ev[] {
  if (s.phase !== 'handEnd') throw new IllegalMove('Əl hələ bitməyib');
  return deal(s, rng);
}
