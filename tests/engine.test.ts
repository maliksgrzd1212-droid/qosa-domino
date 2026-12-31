import { describe, expect, it } from 'vitest';
import { act, applyPlays, DEFAULT_RULES, endsSum, IllegalMove, legalMoves, moveScore, newGame, openEnds, tileId, type Board, type Game, type Play, type Rng, type Rules, type State } from '../src/shared/engine.ts';

const rngOf = (seed: number): Rng => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const T = (s: string) => tileId(+s[0], +s[1]);
const empty: Board = { order: [], tips: { L: -1, R: -1, U: -1, D: -1 }, phone: -1 };
const lay = (game: Game, ...m: string[]) => applyPlays(empty, m.map((x) => ({ tile: T(x), end: (x[2] ?? 'O') as Play['end'] })), game);
/** Hazır vəziyyət: istənilən əl və lövhə */
const setup = (o: Partial<Rules>, board: Board, hands: string[], extra: Partial<State> = {}): State => {
  const { state } = newGame({ ...DEFAULT_RULES, ...o }, rngOf(1));
  return Object.assign(state, { board, hands: hands.map((h) => h.split(' ').filter(Boolean).map(T)), bazar: [], mustOpen: null, turn: 0, hand: 2 }, extra);
};
const play = (x: string): { a: 'play'; plays: Play[] } => ({ a: 'play', plays: x.split(' ').map((y) => ({ tile: T(y), end: (y[2] ?? 'O') as Play['end'] })) });
const r = rngOf(7);

describe('Telefon: ucların cəmi', () => {
  it('6-6 və 6-3 = 12 + 3 = 15 (rəsmi nümunə)', () => expect(endsSum(lay('telefon', '66', '63R'))).toBe(15));
  it('tək 5-5 = 10', () => expect(endsSum(lay('telefon', '55'))).toBe(10));
  it('sağı-solu tutulan ilk qoşa telefondur, boş qollar cəmə girmir', () => {
    const b = lay('telefon', '32', '22L', '25L');
    expect(b.phone).toBe(1);
    expect(endsSum(b)).toBe(8);
    expect(openEnds(b).map((e) => e.end)).toEqual(['L', 'R', 'U', 'D']);
    expect(endsSum(applyPlays(b, [{ tile: T('26'), end: 'U' }], 'telefon'))).toBe(14);
  });
  it('bir tərəfi açıq qoşa hələ telefon deyil', () => expect(lay('telefon', '44', '42R').phone).toBe(-1));
  it('ikinci qoşa telefon olmur', () => {
    const b = lay('telefon', '44', '42R', '43L', '22R', '21R');
    expect(b.phone).toBe(0);
  });
  it('101-də telefon yoxdur', () => expect(openEnds(lay('d101', '44', '42R', '43L')).length).toBe(2));
});

describe('Telefon: gediş və xal', () => {
  it('ilk əldə açılış xal yazmır, sonrakı əldə yalnız 5-5', () => {
    const s = setup({}, empty, ['55 12', '35 11']);
    act(s, 0, play('55'), r); expect(s.scores).toEqual([10, 0]);
    const f = setup({}, empty, ['55 12', '51 11'], { hand: 1 });
    act(f, 0, play('55'), r); expect(f.scores).toEqual([0, 0]);
    const g = setup({}, empty, ['64 12', '64 61'], {});
    act(g, 0, play('64'), r); expect(g.scores).toEqual([0, 0]);
  });
  it('35 xal nokautdur, qayda söndürülübsə oyun davam edir', () => {
    // 12 + 8 + 5 + 10: 6-6, 4-4, 3-5, 5-5 → telefon 0-0
    const q = lay('telefon', '00', '06L', '04R', '66L', '44R', '03U', '35U', '05D');
    expect(endsSum(q)).toBe(30);
    const s35 = setup({}, q, ['55 11', '12 01']);
    act(s35, 0, play('55D'), r);
    expect(s35.phase).toBe('gameEnd'); expect(s35.winner).toBe(0); expect(s35.result?.kind).toBe('knockout');
    const off = setup({ knockout35: false }, q, ['55 11', '52 01']);
    act(off, 0, play('55D'), r);
    expect(off.phase).toBe('play'); expect(off.scores[0]).toBe(35);
  });
  it('bir neçə qoşa yalnız xal yazanda birlikdə atılır', () => {
    const b = lay('telefon', '64'); // uclar 4 və 6
    const v = { rules: DEFAULT_RULES, board: b, mustOpen: null };
    const m = legalMoves(v, [T('66'), T('44')]).filter((x) => x.length > 1);
    expect(m.length).toBe(1); expect(moveScore(v, m[0])).toBe(20);
    expect(legalMoves({ ...v, rules: { ...DEFAULT_RULES, multiDoubles: false } }, [T('66'), T('44')]).some((x) => x.length > 1)).toBe(false);
    expect(legalMoves({ ...v, board: lay('telefon', '63') }, [T('66'), T('33')]).some((x) => x.length > 1)).toBe(false);
  });
  it('əl bonusu yuxarı 5-ə yuvarlanır, 300-dən sonra yazılmır', () => {
    const s = setup({}, lay('telefon', '61'), ['12', '34 04']);
    act(s, 0, play('12L'), r);
    expect(s.result).toMatchObject({ kind: 'out', team: 0, bonus: 15 });
    const o = setup({}, lay('telefon', '61'), ['12', '34 04'], { scores: [300, 100] });
    act(o, 0, play('12L'), r);
    expect(o.scores[0]).toBe(300); expect(o.result?.note).toBe('over300'); expect(o.phase).toBe('handEnd');
  });
  it('365-i keçən əl sonunda qalibdir; həddi keçməyən ikiqat uduzur', () => {
    const s = setup({ noBonusAfter300: false }, lay('telefon', '61'), ['12', '34 04'], { scores: [355, 200] });
    act(s, 0, play('12L'), r);
    expect(s).toMatchObject({ phase: 'gameEnd', winner: 0, dominantWin: true });
    const n = setup({ noBonusAfter300: false }, lay('telefon', '61'), ['12', '34 04'], { scores: [355, 225] });
    act(n, 0, play('12L'), r); expect(n.dominantWin).toBe(false);
  });
  it('2×2: rəqiblərin cavabı yoxdursa əl yenidən paylanır', () => {
    const s = setup({ mode: '2x2' }, empty, ['55 12', '34 11', '66 60', '22 33'], { scores: [0, 0] });
    const ev = act(s, 0, play('55'), r);
    expect(ev.at(-1)).toMatchObject({ t: 'deal', redeal: true }); expect(s.turn).toBe(0); expect(s.scores).toEqual([0, 0]);
    expect(s.hands.every((h) => h.length === 7)).toBe(true);
  });
});

describe('Bazar və pas', () => {
  it('gediş varkən çəkmək və pas olmaz; son daşa toxunulmur', () => {
    const s = setup({}, lay('telefon', '61'), ['12', '34'], { bazar: [T('33'), T('44')] });
    expect(() => act(s, 0, { a: 'draw' }, r)).toThrow(IllegalMove);
    expect(() => act(s, 0, { a: 'pass' }, r)).toThrow(IllegalMove);
    expect(() => act(s, 1, { a: 'pass' }, r)).toThrow(IllegalMove);
    const p = setup({}, lay('telefon', '61'), ['34', '12'], { bazar: [T('33'), T('44')] });
    expect(() => act(p, 0, { a: 'pass' }, r)).toThrow(IllegalMove);
    act(p, 0, { a: 'draw' }, r); expect(p.bazar.length).toBe(1);
    expect(() => act(p, 0, { a: 'draw' }, r)).toThrow(IllegalMove);
    act(p, 0, { a: 'pass' }, r); expect(p.turn).toBe(1);
  });
});

describe('101', () => {
  const o = { game: 'd101' as const };
  it('13-dən az qazanc yığılır, rəqib xal alanda yanır, 13-də hesab açılır', () => {
    const s = setup(o, lay('d101', '61'), ['12', '34']);
    act(s, 0, play('12L'), r);
    expect(s.pending).toEqual([7, 0]); expect(s.scores).toEqual([0, 0]);
    Object.assign(s, { phase: 'play', board: lay('d101', '61'), hands: [[T('34')], [T('12')]], turn: 1 });
    act(s, 1, play('12L'), r);
    expect(s.pending).toEqual([0, 7]);
    Object.assign(s, { phase: 'play', board: lay('d101', '61'), hands: [[T('34')], [T('12')]], turn: 1 });
    act(s, 1, play('12L'), r);
    expect(s.opened[1]).toBe(true); expect(s.scores).toEqual([0, 14]);
  });
  it('tək 0-0 on xaldır', () => {
    const s = setup(o, lay('d101', '61'), ['12', '00'], { opened: [true, true] });
    act(s, 0, play('12L'), r); expect(s.scores[0]).toBe(10);
  });
  it('bərabər bağlı əl banka gedir və növbəti qalibə yazılır', () => {
    const s = setup(o, empty, ['', ''], { opened: [true, true] });
    s.board = lay('d101', '21', '13L', '33L'); // sol 3, sağ 2
    s.hands = [[T('22'), T('45')], [T('54')]];
    act(s, 0, play('22R'), r);
    expect(s.result?.kind).toBe('tie'); expect(s.bank).toBe(9);
    expect(s.phase).toBe('handEnd');
  });
  it('uduzan 0-dadırsa Dominant', () => {
    const s = setup(o, lay('d101', '61'), ['12', '66 65'], { opened: [true, false], scores: [90, 0] });
    act(s, 0, play('12L'), r); expect(s).toMatchObject({ phase: 'gameEnd', winner: 0, dominantWin: true });
  });
});
