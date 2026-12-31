/** Canlı masa: vaxt, botlar, qoşulma-ayrılma. Serverdə və oflayn oyunda eyni kod işləyir. */
import { act, canDraw, IllegalMove, movesFor, newGame, nextHand, seatsOf, teamOf, type Action, type Ev, type HandResult, type Board, type Rng, type Rules, type State } from './engine.ts';
import { botAction, type Level } from './bot.ts';

export interface SeatInfo { uid: string | null; name: string; avatar: number; rating: number; bot: Level | null }
export interface SeatView extends Omit<SeatInfo, 'bot'> { bot: boolean; away: boolean }
export interface Snap {
  id: string; rules: Rules; phase: State['phase']; hand: number; me: number;
  my: number[]; counts: number[]; bazar: number; board: Board; turn: number; mustOpen: number | null;
  scores: number[]; pending: number[]; opened: boolean[]; bank: number;
  result: HandResult | null; winner: number; dominantWin: boolean;
  seats: SeatView[]; left: number; turnMs: number; voice: boolean; ranked: boolean; tournament: string | null;
}
export interface TableOpts {
  turnMs: number; handPauseMs: number; graceMs: number; botMs: [number, number]; dealMs: number; passMs: number;
  voice: boolean; ranked: boolean; tournament: string | null;
}
export const LIVE: TableOpts = { turnMs: 25000, handPauseMs: 9000, graceMs: 12000, botMs: [900, 2100], dealMs: 1200, passMs: 1300, voice: false, ranked: true, tournament: null };

export interface TableHooks {
  send(seat: number, evs: Ev[], snap: Snap): void;
  end(t: Table): void;
  rng: Rng;
}

export class Table {
  state: State;
  opts: TableOpts;
  /** Oyunçu yerində deyil: gedişlərini bot edir */
  away: boolean[];
  connected: boolean[];
  left: boolean[];
  log: { hand: number; ev: Ev }[] = [];
  startedAt = Date.now();
  private strikes: number[];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deadline = 0;
  private closed = false;

  constructor(public id: string, public rules: Rules, public seats: SeatInfo[], private hooks: TableHooks, opts: Partial<TableOpts> = {}) {
    if (seats.length !== seatsOf(rules.mode)) throw new Error('Yer sayı düz deyil');
    this.opts = { ...LIVE, ...opts };
    this.away = seats.map((s) => !!s.bot);
    this.connected = seats.map(() => true);
    this.left = seats.map(() => false);
    this.strikes = seats.map(() => 0);
    const g = newGame(rules, hooks.rng);
    this.state = g.state;
    this.record(g.events);
    // Birinci paylanma animasiyasına vaxt
    setTimeout(() => { if (!this.closed) { this.broadcast(g.events); this.arm(this.opts.dealMs); } }, 0);
  }

  snap(seat: number): Snap {
    const s = this.state;
    const show = s.phase !== 'play';
    return {
      id: this.id, rules: s.rules, phase: s.phase, hand: s.hand, me: seat,
      my: s.hands[seat]?.slice() ?? [], counts: s.hands.map((h) => h.length), bazar: s.bazar.length, board: s.board,
      turn: s.turn, mustOpen: seat === s.turn ? s.mustOpen : null,
      scores: s.scores.slice(), pending: s.pending.slice(), opened: s.opened.slice(), bank: s.bank,
      result: show ? s.result : null, winner: s.winner, dominantWin: s.dominantWin,
      seats: this.seats.map((x, i) => ({ uid: x.uid, name: x.name, avatar: x.avatar, rating: x.rating, bot: !!x.bot, away: !x.bot && (this.away[i] || !this.connected[i]) })),
      left: Math.max(0, this.deadline - Date.now()), turnMs: this.opts.turnMs,
      voice: this.opts.voice, ranked: this.opts.ranked, tournament: this.opts.tournament,
    };
  }

  /** Rəqibin bazardan çəkdiyi daşlar gizlədilir */
  private hide(evs: Ev[], seat: number): Ev[] {
    return evs.map((e) => (e.t === 'draw' && e.seat !== seat ? { t: 'draw', seat: e.seat, n: e.n } : e));
  }
  private record(evs: Ev[]) { for (const ev of evs) this.log.push({ hand: this.state.hand, ev }); }
  private broadcast(evs: Ev[]) {
    this.seats.forEach((s, i) => { if (s.uid && !this.left[i]) this.hooks.send(i, this.hide(evs, i), this.snap(i)); });
  }
  sync(seat: number) { this.hooks.send(seat, [], this.snap(seat)); }

  seatOf(uid: string) { return this.seats.findIndex((s, i) => s.uid === uid && !this.left[i]); }

  play(seat: number, a: Action) {
    if (this.left[seat]) throw new IllegalMove('Masanı tərk etmisiniz');
    this.strikes[seat] = 0;
    this.away[seat] = false;
    this.run(seat, a);
  }

  private run(seat: number, a: Action) {
    const evs = act(this.state, seat, a, this.hooks.rng);
    this.record(evs);
    this.arm(evs.some((e) => e.t === 'deal') ? this.opts.dealMs : 0);
    this.broadcast(evs);
    if (this.state.phase === 'gameEnd') this.finish();
  }

  /** Əl nəticəsini hamı görübsə gözləmədən növbəti ələ keç */
  private readySet = new Set<number>();
  ready(seat: number) {
    if (this.state.phase !== 'handEnd') return;
    this.readySet.add(seat);
    if (this.seats.every((s, i) => s.bot || this.left[i] || !this.connected[i] || this.readySet.has(i))) this.deal();
  }
  private deal() {
    this.readySet.clear();
    const evs = nextHand(this.state, this.hooks.rng);
    this.record(evs);
    this.arm(this.opts.dealMs);
    this.broadcast(evs);
  }

  setConnected(seat: number, on: boolean) {
    if (this.connected[seat] === on) return;
    this.connected[seat] = on;
    if (on) { this.away[seat] = false; this.strikes[seat] = 0; }
    if (this.state.phase === 'play' && this.state.turn === seat) this.arm(0);
    this.broadcast([]);
  }
  leave(seat: number) {
    this.left[seat] = true; this.away[seat] = true;
    if (this.humans() === 0) { this.playOutFast(); return; }
    if (this.state.phase === 'play' && this.state.turn === seat) this.arm(0);
    this.broadcast([]);
  }
  humans() { return this.seats.filter((s, i) => s.uid && !this.left[i]).length; }

  private playOutFast() {
    const s = this.state;
    for (let i = 0; i < 50000 && s.phase !== 'gameEnd'; i++)
      s.phase === 'handEnd' ? nextHand(s, this.hooks.rng) : act(s, s.turn, botAction(s, s.turn, 'medium', this.hooks.rng), this.hooks.rng);
    this.finish();
  }

  /** Növbəti avtomatik hadisəni qurur */
  private arm(extra: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const s = this.state;
    if (this.closed || s.phase === 'gameEnd') return;
    const at = (ms: number, f: () => void) => { this.deadline = Date.now() + ms; this.timer = setTimeout(f, ms); };
    if (s.phase === 'handEnd') return at(this.opts.handPauseMs, () => this.deal());
    const seat = s.turn;
    const rnd = () => this.opts.botMs[0] + this.hooks.rng() * (this.opts.botMs[1] - this.opts.botMs[0]);
    const level = this.seats[seat].bot ?? 'medium';
    const auto = () => this.run(seat, botAction(s, seat, level, this.hooks.rng));
    if (this.away[seat]) return at(extra + rnd(), auto);
    // Seçim yoxdursa pas avtomatikdir
    if (!movesFor(s, seat).length && !canDraw(s.rules, s.bazar.length, false, !s.board.order.length))
      return at(extra + this.opts.passMs, () => this.run(seat, { a: 'pass' }));
    at(extra + (this.connected[seat] ? this.opts.turnMs : this.opts.graceMs), () => {
      // İki dəfə vaxtı bitən oyunçunun yerinə bot oynayır, qayıdanda yer ona qalır
      if (!this.connected[seat] || ++this.strikes[seat] >= 2) this.away[seat] = true;
      auto();
    });
  }

  private finish() {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.hooks.end(this);
  }
  destroy() { this.closed = true; if (this.timer) clearTimeout(this.timer); }
  won(seat: number) { return teamOf(this.rules.mode, seat) === this.state.winner; }
}
