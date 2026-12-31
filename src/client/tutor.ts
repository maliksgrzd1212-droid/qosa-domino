import { act, DEFAULT_RULES, emptyBoard, movesFor, tileId, type Action, type Ev, type State } from '../shared/engine.ts';
import { LIVE, Table, type SeatInfo, type Snap } from '../shared/table.ts';

/** Oynaya-oynaya dərs: əsl mühərrik, amma daşlar və rəqibin gedişləri əvvəlcədən bilinir. */
export interface Coach { i: number; n: number; text: string; tile: number | null; /** Birlikdə atılacaq qoşalar */ combo: number[] | null; draw: boolean; wait: boolean; done: boolean }
type T = [number, number];
interface Step { say: string; tile?: T; combo?: T[]; /** Addımdan əvvəl masa bu vəziyyətlə əvəz olunur */ scene?: () => State; draw?: true; after?: string; rival?: { tile: T; say: string } }

export const STEPS: Step[] = [
  { say: 'Masada 3-2 var. 2-6 daşının 2 üzü 2-yə uyğundur. Daşa toxunun və ya masaya sürüşdürün.', tile: [2, 6], rival: { tile: [1, 3], say: 'Uclar 3 və 6 idi. Rəqib 3-ün yanına 3-1 qoydu.' } },
  { say: 'İndi uclar 1 və 6-dır. 1-4 qoysanız, 4 + 6 = 10 olur. Cəm 5-ə bölünəndə o qədər xal yazılır.', tile: [1, 4], after: '+10! Əsas xal belə yığılır.', rival: { tile: [5, 6], say: 'Rəqib 6-5 qoydu: 4 + 5 = 9. 5-ə bölünmür, xal yoxdur.' } },
  { say: '5-5 qoşadır, eninə qoyulur və iki üzü ilə sayılır. Onu 5-in yanına qoyun.', tile: [5, 5], rival: { tile: [0, 5], say: 'Rəqib qoşanın o biri tərəfini də tutdu.' } },
  { say: 'İki tərəfi tutulan ilk qoşa telefondur: yanlarında iki yeni uc açılır. 1-5 ilə birini tutun, 4 + 0 + 1 = 5 xal.', tile: [1, 5], after: '+5! Telefonun qolları da cəmə girir.', rival: { tile: [2, 4], say: 'Rəqib 4-2 qoydu.' } },
  { say: 'Əlinizdəki 3-3 heç bir uca uyğun deyil. Belə olanda bazardan çəkilir. Bazara toxunun.', draw: true, after: '4-6 da uyğun gəlmir.' },
  { say: 'Uyğun daş çıxana qədər çəkilir. Bir də çəkin.', draw: true, after: '2-2 çıxdı, bu uyğundur.' },
  { say: '2-2 qoyun. Qoşa iki üzü ilə sayılır: 4 + 0 + 1 = 5 xal.', tile: [2, 2], rival: { tile: [0, 3], say: 'Rəqib 0-3 qoydu. Uclarda indi 3 var.' } },
  { say: '3-3 üçün yer açıldı. Qoyun.', tile: [3, 3], rival: { tile: [1, 6], say: 'Rəqib 1-6 qoydu.' } },
  { say: 'Son daşınız 4-6-dır. Daşlarını birinci bitirən rəqibin əlində qalan xalı da alır.', tile: [4, 6], after: 'Əl sizindir! Qaldı bir fənd.' },
  { say: 'Uclar 4 və 6-dır, sizdə isə 4-4 və 6-6 var. Ayrıca atsanız, xal olmur. Birlikdə: 8 + 12 = 20. Qızıl düyməyə toxunun.', combo: [[4, 4], [6, 6]], scene: () => comboState() },
];
const id = ([a, b]: T) => tileId(a, b);

export function lessonState(): State {
  const rules = { ...DEFAULT_RULES, game: 'telefon' as const, mode: '2' as const };
  const s: State = {
    rules, phase: 'play', hand: 1, bazar: ([[0, 0], [1, 1], [4, 5], [6, 6], [2, 2], [4, 6]] as T[]).map(id), board: emptyBoard(), turn: 1, opener: 1, mustOpen: null,
    hands: [([[2, 6], [3, 3], [1, 4], [5, 5], [1, 5]] as T[]).map(id), ([[2, 3], [1, 3], [5, 6], [0, 5], [2, 4], [0, 3], [1, 6], [3, 5], [0, 1]] as T[]).map(id)],
    scores: [0, 0], pending: [0, 0], opened: [false, false], bank: 0, lastPlayer: -1, passes: 0, result: null, winner: -1, dominantWin: false,
  };
  act(s, 1, { a: 'play', plays: [{ tile: id([2, 3]), end: 'O' }] }, () => 0);
  return s;
}
/** 4-2, 2-3, 3-3, 3-6 düzülüb: 4-4 və 6-6 yalnız birlikdə xal yazır */
export function comboState(): State {
  const s = lessonState();
  s.hand = 2; s.board = emptyBoard(); s.bazar = ([[0, 0], [1, 1], [5, 5], [0, 1]] as T[]).map(id); s.scores = [30, 0];
  s.hands = [([[3, 3], [4, 4], [6, 6]] as T[]).map(id), ([[2, 3], [2, 4], [3, 6], [0, 5], [1, 5]] as T[]).map(id)];
  s.turn = s.opener = 1; s.lastPlayer = -1; s.passes = 0;
  const go = (seat: number, t: T, end: 'O' | 'L' | 'R') => { act(s, seat, { a: 'play', plays: [{ tile: id(t), end }] }, () => 0); };
  go(1, [2, 3], 'O'); go(0, [3, 3], 'R'); go(1, [3, 6], 'R'); s.turn = 1; go(1, [2, 4], 'L'); s.turn = 0; s.scores = [30, 0];
  return s;
}
/** Rəqibin gedişi. Hər daşın yalnız bir yeri var, amma qolun yuxarı və ya aşağı olması sizin seçiminizdən asılıdır. */
export function rivalMove(s: State, t: T): Action {
  const m = movesFor(s, 1).filter((x) => x.length === 1 && x[0].tile === id(t));
  return { a: 'play', plays: m[0] };
}

export class Tutor {
  s = lessonState();
  private i = 0;
  private busy = false;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private seats: SeatInfo[];
  constructor(me: { name: string; avatar: number }, private out: (evs: Ev[], snap: Snap, coach: Coach) => void) {
    this.seats = [{ uid: 'me', ...me, rating: 1000, bot: null }, { uid: null, name: 'Usta Rəsul', avatar: 4, rating: 1000, bot: 'easy' }];
    this.emit([]);
  }
  private snap(): Snap {
    const o = { ...LIVE, turnMs: 9e8, ranked: false };
    return (Table.prototype.snap as (this: unknown, seat: number) => Snap).call({ id: 'ders', state: this.s, rules: this.s.rules, seats: this.seats, away: [false, false], connected: [true, true], deadline: Date.now() + 9e8, opts: o }, 0);
  }
  private emit(evs: Ev[], text?: string, done = false) {
    const st = STEPS[Math.min(this.i, STEPS.length - 1)], ask = text === undefined;
    this.out(evs, this.snap(), { i: this.i, n: STEPS.length, text: text ?? st.say, tile: ask && st.tile ? id(st.tile) : null, combo: ask && st.combo ? st.combo.map(id) : null, draw: ask && !!st.draw, wait: !ask, done });
  }
  private later(ms: number, f: () => void) { this.timers.push(setTimeout(f, ms)); }

  /** Səhv daş seçiləndə səbəbini qaytarır */
  play(a: Action): string | null {
    if (this.busy) return null;
    const st = STEPS[this.i];
    if (!st) return null;
    if (st.combo) { const w = st.combo.map(id); if (a.a !== 'play' || a.plays.length !== w.length || !a.plays.every((p) => w.includes(p.tile))) return 'Qoşaları birlikdə atın: aşağıdakı qızıl düymə'; }
    else if (st.draw ? a.a !== 'draw' : a.a !== 'play' || a.plays.length !== 1 || a.plays[0].tile !== id(st.tile!)) return st.draw ? 'İndi bazardan çəkin' : `Bu gediş də olar, amma dərs üçün ${st.tile!.join('-')} qoyun`;
    const evs = act(this.s, 0, a, () => 0);
    this.busy = true; this.i++;
    if (this.i >= STEPS.length) { this.emit(evs, 'Əl sizindir!', true); return null; }
    this.emit(evs, st.after ?? 'Yaxşı gedişdir.');
    const next = () => { const sc = STEPS[this.i].scene; if (sc) this.s = sc(); this.busy = false; this.emit([]); };
    if (!st.rival) this.later(STEPS[this.i].scene ? 2600 : 1500, next);
    else { const r = st.rival; this.later(st.after ? 2100 : 1300, () => { this.emit(act(this.s, 1, rivalMove(this.s, r.tile), () => 0), r.say); this.later(2700, next); }); }
    return null;
  }
  stop() { this.timers.forEach(clearTimeout); }
}
