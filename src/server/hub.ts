import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DEFAULT_RULES, IllegalMove, newGame, nextHand, seatsOf, teamOf, type Action, type Game, type Mode, type Rng, type Rules } from '../shared/engine.ts';
import { fold } from '../shared/az.ts';
import { playOut, type Level } from '../shared/bot.ts';
import { Table, type SeatInfo, type TableOpts } from '../shared/table.ts';
import * as P from '../shared/proto.ts';
import type { Api, Config, Push } from '../shared/proto.ts';
import { Db, newId, randCode, sha, type UserRow } from './db.ts';
import { verifyIdToken } from './oauth.ts';

export class Err extends Error {}
/** Eyni iki hesab arasında gündə neçə oyun reytinqə sayılır (öz ikinci hesabını udmağa qarşı) */
export const PAIR_DAILY = 6;
export const rng: Rng = () => randomBytes(6).readUIntBE(0, 6) / 2 ** 48;

export interface Client { send(p: Push): void; close(code?: number): void; uid: string | null; ip: string; tokenHash?: string; nonce?: string }
interface Waiting { id: string; rules: Rules; host: string; uids: string[]; code: string | null; voice: boolean; quick: boolean; at: number }
interface Live { table: Table; private: boolean; tour?: { id: string; round: number; idx: number }; voiceOn: boolean[]; bots: boolean; paid: string[] }
interface TourPlayer { uid: string | null; name: string; avatar: number }
interface Tour { id: string; game: Game; size: number; fee: number; status: 'open' | 'live' | 'done'; players: TourPlayer[]; rounds: { a: number | null; b: number | null; winner: 0 | 1 | -1; live: boolean }[][]; startAt: number | null; champion: number | null; timer?: ReturnType<typeof setTimeout> }

interface After { rules: Rules; seats: SeatInfo[]; uids: string[]; want: Set<string>; private: boolean; voice: boolean; timer: ReturnType<typeof setTimeout> }

export interface HubOpts { rematchMs?: number; table?: Partial<TableOpts>; tourWaitMs?: number; tourGapMs?: number; guestsPerHour?: number; config: Config; googleAud: string[]; appleAud: string[] }

const BOT_NAMES = ['Usta Rəsul', 'Balaxan', 'Ağadadaş', 'Mirzə', 'Sənəm', 'Kəblə Nəcəf', 'Gülağa', 'Xanım', 'Dadaş', 'Zivər', 'Əlövsət', 'Məşədi'];
const ACH: { key: string; title: string; text: string; goal: number; have: (d: Db, u: UserRow) => number }[] = [
  { key: 'first', title: 'İlk daş', text: 'Bir oyunu sona qədər oyna', goal: 1, have: (d, u) => d.counter(u.id, 'games') },
  { key: 'win10', title: 'Həyət ustası', text: '10 qələbə', goal: 10, have: (d, u) => d.counter(u.id, 'wins') },
  { key: 'win100', title: 'Ağsaqqal', text: '100 qələbə', goal: 100, have: (d, u) => d.counter(u.id, 'wins') },
  { key: 'dom5', title: 'Dominant', text: '5 dəfə rəqibi həddən aşağı saxla', goal: 5, have: (d, u) => d.counter(u.id, 'dominants') },
  { key: 'ko', title: 'Otuz beş', text: 'Bir gedişdə düz 35 xal yaz', goal: 1, have: (d, u) => d.counter(u.id, 'ko') },
  { key: 'five500', title: 'Beşlik ovçusu', text: 'Gedişlərlə 5 000 xal yığ', goal: 5000, have: (d, u) => d.counter(u.id, 'points') },
  { key: 'multi', title: 'Qoşa zərbə', text: 'Bir gedişdə iki və ya daha çox qoşa at', goal: 1, have: (d, u) => d.counter(u.id, 'multi') },
  { key: 'thirteen', title: 'On üç', text: '101-də hesabını 10 dəfə aç', goal: 10, have: (d, u) => d.counter(u.id, 'opened') },
  { key: 'cup', title: 'Kubok', text: 'Turnir qazan', goal: 1, have: (_, u) => u.cups },
  { key: 'pals', title: 'Məclis', text: '5 dostun olsun', goal: 5, have: (d, u) => d.get<{ n: number }>("SELECT count(*) n FROM friends WHERE a=? AND status='friends'", u.id)!.n },
];

/** Bakı vaxtı ilə (UTC+4) bazar ertəsi 00:00 */
const BAKU = 4 * 3600e3, DAY = 864e5, WEEK = 7 * DAY;
export const weekStart = (t = Date.now()) => { const d = Math.floor((t + BAKU) / DAY); return (d - ((d + 3) % 7)) * DAY - BAKU; };
const monthStart = (t = Date.now()) => { const d = new Date(t + BAKU); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - BAKU; };

/* ---------- Giriş yoxlaması ---------- */
const str = (v: unknown, max: number, what: string): string => {
  if (typeof v !== 'string') throw new Err(`${what} yazılmayıb`);
  // İdarəedici və görünməz simvolları at, boşluqları yığ
  const s = v.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > max) throw new Err(`${what} 1–${max} simvol olmalıdır`);
  return s;
};
const nameOf = (v: unknown) => { const s = str(v, 16, 'Ad'); if (s.length < 2) throw new Err('Ad ən azı 2 simvol olmalıdır'); return s; };
const oneOf = <T,>(v: unknown, a: readonly T[], what: string): T => { if (!a.includes(v as T)) throw new Err(`${what} səhvdir`); return v as T; };
const int = (v: unknown, lo: number, hi: number, what: string) => { if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw new Err(`${what} səhvdir`); return v as number; };
const GAMES = ['telefon', 'd101'] as const, MODES = ['2', '3', '4', '2x2'] as const;
export function parseRules(x: unknown): Rules {
  const r = (x ?? {}) as Record<string, unknown>;
  const b = (k: keyof Rules) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_RULES[k] as boolean));
  return {
    game: oneOf(r.game, GAMES, 'Oyun'), mode: oneOf(r.mode, MODES, 'Rejim'), draw: oneOf(r.draw ?? 1, [1, 2] as const, 'Çəkim'),
    dominant: oneOf(r.dominant ?? 225, [205, 225, 265] as const, 'Hədd'), knockout35: b('knockout35'), noBonusAfter300: b('noBonusAfter300'),
    multiDoubles: b('multiDoubles'), drawAnytime: b('drawAnytime'), hints: b('hints'),
  };
}
function parseAction(x: unknown): Action {
  const a = (x ?? {}) as Record<string, unknown>;
  if (a.a === 'draw' || a.a === 'pass') return { a: a.a };
  if (a.a !== 'play' || !Array.isArray(a.plays) || !a.plays.length || a.plays.length > 4) throw new Err('Gediş səhvdir');
  return { a: 'play', plays: a.plays.map((p: Record<string, unknown>) => ({ tile: int(p?.tile, 0, 27, 'Daş'), end: oneOf(p?.end, ['L', 'R', 'U', 'D', 'O'] as const, 'Uc') })) };
}

export class Hub {
  clients = new Map<string, Client>();
  waiting = new Map<string, Waiting>();
  live = new Map<string, Live>();
  where = new Map<string, string>();
  tours = new Map<string, Tour>();
  /** Bitmiş masalar: revanş üçün qısa müddət yadda qalır */
  after = new Map<string, After>();
  private ads = new Map<string, { uid: string; at: number }>();
  private guestBy = new Map<string, number[]>();
  private weekTimer: ReturnType<typeof setInterval>;

  constructor(public db: Db, private o: HubOpts) {
    this.recover();
    this.rollWeek();
    this.weekTimer = setInterval(() => { this.rollWeek(); this.sweep(); }, 60e3);
    this.weekTimer.unref?.();
    for (const g of GAMES) this.openTour(g);
  }
  /** Server gözlənilmədən dayanıbsa: girişi tutulmuş, amma yekunu yazılmamış oyunların gümüşü qaytarılır */
  private recover() {
    const rows = this.db.all<{ uid: string; id: string; n: number }>("SELECT l.uid,substr(l.reason,7) id,-l.delta n FROM ledger l WHERE l.reason LIKE 'entry:%' AND l.at>? AND NOT EXISTS(SELECT 1 FROM matches m WHERE m.id=substr(l.reason,7)) AND NOT EXISTS(SELECT 1 FROM ledger r WHERE r.uid=l.uid AND r.reason='restart:'||substr(l.reason,7))", Date.now() - 7 * DAY);
    this.db.tx(() => { for (const r of rows) this.db.pay(r.uid, 'silver', r.n, `restart:${r.id}`); });
  }
  /** Son 24 saatda bu masadakı canlı oyunçulardan hər hansı ikisi artıq çox oynayıbmı */
  private farmed(uids: string[]) {
    return uids.some((a, i) => uids.slice(i + 1).some((b) => this.db.get<{ n: number }>('SELECT count(*) n FROM match_players x JOIN match_players y ON y.match=x.match AND y.uid=? WHERE x.uid=? AND x.at>? AND x.points>0', b, a, Date.now() - DAY)!.n >= PAIR_DAILY));
  }
  stop() {
    clearInterval(this.weekTimer);
    for (const a of this.after.values()) clearTimeout(a.timer);
    // Server planlı dayananda yarımçıq oyunların girişi geri qaytarılır
    for (const l of this.live.values()) { l.table.destroy(); l.table.seats.forEach((s, i) => { if (s.uid && !l.table.left[i] && l.paid.includes(s.uid)) this.db.pay(s.uid, 'silver', P.ENTRY, `restart:${l.table.id}`); }); }
    for (const t of this.tours.values()) { clearTimeout(t.timer); t.players.forEach((p, i) => { if (p.uid && this.aliveIn(t, i)) this.db.pay(p.uid, 'silver', t.fee, 'restart:tour'); }); }
  }

  push(uid: string, p: Push) { this.clients.get(uid)?.send(p); }
  pushMe(uid: string) { if (this.clients.has(uid)) this.push(uid, { t: 'me', me: this.db.me(uid) }); }

  private attach(c: Client, uid: string) {
    // Eyni bağlantıda başqa hesaba keçid: əvvəlki hesab onlayn görünüb qalmasın
    if (c.uid && c.uid !== uid) this.disconnect(c);
    const old = this.clients.get(uid);
    if (old && old !== c) { old.uid = null; old.send({ t: 'replaced' }); old.close(4001); }
    c.uid = uid;
    this.clients.set(uid, c); this.db.active(uid);
    this.db.run('UPDATE users SET seen=? WHERE id=?', Date.now(), uid);
    const l = this.liveOf(uid);
    if (l) l.table.setConnected(l.table.seatOf(uid), true);
    this.notifyFriends(uid);
  }
  disconnect(c: Client) {
    const uid = c.uid;
    if (!uid || this.clients.get(uid) !== c) return;
    this.clients.delete(uid);
    for (const [id, a] of this.after) if (a.uids.includes(uid)) this.noRematch(id, uid);
    this.db.run('UPDATE users SET seen=? WHERE id=?', Date.now(), uid);
    const l = this.liveOf(uid);
    if (l) { const s = l.table.seatOf(uid); if (s >= 0) { l.table.setConnected(s, false); this.setVoice(l, s, false); } }
    const w = this.waitOf(uid);
    // Qısa qırılmada gözləmə otağı itməsin
    if (w) setTimeout(() => { if (!this.clients.has(uid)) this.unwait(uid); }, 20e3).unref?.();
    this.notifyFriends(uid);
  }
  private notifyFriends(uid: string) {
    for (const f of this.db.all<{ b: string }>("SELECT b FROM friends WHERE a=? AND status='friends'", uid)) this.push(f.b, { t: 'friends' });
  }

  liveOf(uid: string) { const id = this.where.get(uid); return id ? this.live.get(id) : undefined; }
  waitOf(uid: string) { const id = this.where.get(uid); return id ? this.waiting.get(id) : undefined; }

  /* ---------- Sorğular ---------- */
  async call(c: Client, method: string, p: unknown): Promise<unknown> {
    if (Object.hasOwn(this.pub, method))
      return (this.pub[method as keyof typeof this.pub] as (c: Client, p: unknown) => unknown).call(this, c, p ?? {});
    if (!Object.hasOwn(this.auth, method)) throw new Err('Naməlum sorğu');
    if (!c.uid) throw new Err('Əvvəlcə daxil olun');
    const u = this.db.user(c.uid);
    if (!u || u.banned) throw new Err('Hesab bloklanıb');
    return (this.auth[method as keyof typeof this.auth] as (u: UserRow, p: unknown, c: Client) => unknown).call(this, u, p ?? {}, c);
  }

  private login(c: Client, u: UserRow) {
    const token = this.db.newSession(u.id);
    c.tokenHash = sha(token);
    this.attach(c, u.id);
    return { token, me: this.db.me(u.id) };
  }

  private pub = {
    hello: (c: Client, p: { token?: unknown }): Api['hello'][1] => {
      const u = typeof p.token === 'string' && p.token.length < 100 ? this.db.bySession(p.token) : undefined;
      if (u?.banned) throw new Err('Hesab bloklanıb');
      if (u) { c.tokenHash = sha(p.token as string); this.attach(c, u.id); }
      return { me: u ? this.db.me(u.id) : null, config: this.o.config, table: !!(u && this.liveOf(u.id)), news: this.db.news() };
    },
    guest: (c: Client, p: { name?: unknown; avatar?: unknown }): Api['guest'][1] => {
      const now = Date.now();
      const l = (this.guestBy.get(c.ip) ?? []).filter((t) => now - t < 3600e3);
      if (l.length >= (this.o.guestsPerHour ?? 120)) throw new Err('Bu şəbəkədən çox hesab açılıb. Bir saat sonra yoxlayın');
      const name = nameOf(p.name), avatar = int(p.avatar ?? 0, 0, P.AVATARS - 1, 'Avatar');
      l.push(now); this.guestBy.set(c.ip, l);
      return this.login(c, this.db.createUser(name, avatar));
    },
    nonce: (c: Client) => (c.nonce = randomBytes(16).toString('base64url')),
    oauth: async (c: Client, p: { provider?: unknown; idToken?: unknown; nonce?: unknown; name?: unknown }): Promise<Api['oauth'][1]> => {
      const provider = oneOf(p.provider, ['google', 'apple'] as const, 'Giriş üsulu');
      const aud = provider === 'google' ? this.o.googleAud : this.o.appleAud;
      if (!aud.length) throw new Err('Bu giriş üsulu hələ qurulmayıb');
      if (!c.nonce || typeof p.idToken !== 'string' || p.idToken.length > 8000) throw new Err('Giriş sorğusu köhnəlib');
      const nonce = c.nonce; c.nonce = undefined;
      let id: { sub: string; name?: string };
      try { id = await verifyIdToken(provider, p.idToken, aud, nonce); } catch { throw new Err('Giriş təsdiqlənmədi'); }
      const col = provider === 'google' ? 'google_sub' : 'apple_sub';
      const known = this.db.get<UserRow>(`SELECT * FROM users WHERE ${col}=?`, id.sub);
      if (known) { if (known.banned) throw new Err('Hesab bloklanıb'); return this.login(c, known); }
      // Oğurlanmış sessiya ilə hesabı başqa Google/Apple-a köçürmək olmaz
      if (c.uid && this.db.user(c.uid)?.[col]) throw new Err('Bu hesab artıq başqa girişə bağlıdır. Əvvəlcə çıxın');
      if (c.uid) { this.db.run(`UPDATE users SET ${col}=? WHERE id=?`, id.sub, c.uid); return this.login(c, this.db.user(c.uid)!); }
      let name = 'Oyunçu';
      try { name = nameOf(String(p.name ?? id.name ?? '').slice(0, 16)); } catch { /* standart ad qalır */ }
      return this.login(c, this.db.createUser(name, randomInt(P.AVATARS), { [provider]: id.sub }));
    },
  };

  private publicUser(id: string, viewer?: string): P.PublicUser {
    const u = this.db.user(id);
    if (!u) throw new Err('Oyunçu tapılmadı');
    let friend: P.PublicUser['friend'];
    if (viewer && viewer !== id) {
      const s = this.db.get<{ status: string }>('SELECT status FROM friends WHERE a=? AND b=?', viewer, id)?.status;
      friend = s === 'friends' ? 'friends' : s === 'sent' ? 'sent' : this.db.get("SELECT 1 FROM friends WHERE a=? AND b=? AND status='sent'", id, viewer) ? 'incoming' : 'none';
    }
    return { id: u.id, name: u.name, avatar: u.avatar, xp: u.xp, league: u.league, cups: u.cups, online: this.clients.has(id), ratings: this.db.ratings(id), friend };
  }
  private areFriends(a: string, b: string) { return !!this.db.get("SELECT 1 FROM friends WHERE a=? AND b=? AND status='friends'", a, b); }
  private blocked(a: string, b: string) { return !!this.db.get("SELECT 1 FROM friends WHERE status='blocked' AND ((a=? AND b=?) OR (a=? AND b=?))", a, b, b, a); }
  private free(u: UserRow) {
    if (this.where.has(u.id)) throw new Err('Siz artıq masadasınız');
    if (this.inTour(u.id)) throw new Err('Turnirdəsiniz. Əvvəlcə turniri bitirin');
    if (this.db.user(u.id)!.silver < P.ENTRY) throw new Err(`Masaya giriş ${P.ENTRY} gümüşdür. Gümüşünüz çatmır`);
  }
  private inTour(uid: string) { return [...this.tours.values()].some((t) => t.players.some((p, i) => p.uid === uid && this.aliveIn(t, i))); }

  private auth = {
    profile: (u: UserRow, p: { name?: unknown; avatar?: unknown }) => {
      if (p.name !== undefined) { const n = nameOf(p.name); this.db.run('UPDATE users SET name=?,find=? WHERE id=?', n, fold(n) || '?', u.id); }
      if (p.avatar !== undefined) this.db.run('UPDATE users SET avatar=? WHERE id=?', int(p.avatar, 0, P.AVATARS - 1, 'Avatar'), u.id);
      return this.db.me(u.id);
    },
    logout: (_u: UserRow, _p: unknown, c: Client) => {
      if (c.tokenHash) this.db.run('DELETE FROM sessions WHERE hash=?', c.tokenHash);
      this.disconnect(c); c.uid = null; return true;
    },
    deleteAccount: (u: UserRow, _p: unknown, c: Client) => {
      if (this.liveOf(u.id)) throw new Err('Əvvəlcə masadan çıxın');
      this.unwait(u.id); this.disconnect(c); c.uid = null;
      for (const t of this.tours.values()) for (const x of t.players) if (x.uid === u.id) { x.uid = null; x.name = 'Bot'; }
      this.db.tx(() => {
        // Digər oyunçuların tarixçəsində ad qalmasın
        for (const m of this.db.all<{ id: string; players: string }>('SELECT m.id,m.players FROM matches m JOIN match_players p ON p.match=m.id WHERE p.uid=?', u.id)) {
          const pl = (JSON.parse(m.players) as { uid: string | null; name: string }[]).map((x) => (x.uid === u.id ? { ...x, uid: null, name: 'Silinmiş hesab' } : x));
          this.db.run('UPDATE matches SET players=? WHERE id=?', JSON.stringify(pl), m.id);
        }
        this.db.run('DELETE FROM reports WHERE src=?', u.id);
        this.db.run('DELETE FROM users WHERE id=?', u.id);
      });
      return true;
    },

    /* Masalar */
    lobby: (u: UserRow, p: { game?: unknown }) => {
      const g = oneOf(p.game, GAMES, 'Oyun');
      return [...this.waiting.values()].filter((w) => w.rules.game === g && !w.uids.some((x) => this.blocked(u.id, x))).slice(0, 60).map((w) => this.row(w, u.id));
    },
    quick: (u: UserRow, p: { game?: unknown; mode?: unknown }) => {
      this.free(u);
      const game = oneOf(p.game, GAMES, 'Oyun'), mode = oneOf(p.mode, MODES, 'Rejim');
      const mine = this.db.rating(u.id, game).rating;
      const c = [...this.waiting.values()].filter((w) => w.quick && w.rules.game === game && w.rules.mode === mode && !w.uids.some((x) => this.blocked(u.id, x)));
      const gap = (w: Waiting) => Math.abs(this.db.rating(w.host, game).rating - mine);
      c.sort((a, b) => gap(a) - gap(b));
      if (c[0]) this.enter(c[0], u.id); else this.host(u.id, { ...DEFAULT_RULES, game, mode }, null, true);
      return true;
    },
    create: (u: UserRow, p: { rules?: unknown; password?: unknown }) => {
      this.free(u);
      let code: string | null = null;
      if (p.password === true) do code = randCode(5); while ([...this.waiting.values()].some((w) => w.code === code));
      this.host(u.id, parseRules(p.rules), code, false);
      return true;
    },
    join: (u: UserRow, p: { id?: unknown; code?: unknown }, c: Client) => {
      let w: Waiting | undefined;
      if (p.code !== undefined) {
        const code = str(p.code, 10, 'Parol').toUpperCase();
        // Yeni qonaq hesabları açıb parol təxmin etməyin qarşısı şəbəkə üzrə limitlə alınır
        this.throttle(`join:${u.id}`, 10, 60e3); this.throttle(`joinip:${c.ip}`, 60, 60e3);
        w = [...this.waiting.values()].find((x) => x.code && x.code.length === code.length && timingSafeEqual(Buffer.from(sha(x.code)), Buffer.from(sha(code))));
        if (!w) throw new Err('Bu parolla masa tapılmadı');
      } else {
        w = this.waiting.get(str(p.id, 20, 'Masa'));
        if (!w) throw new Err('Masa artıq başlayıb və ya bağlanıb');
        if (w.code) throw new Err('Bu masa parolludur');
      }
      if (w.uids.includes(u.id)) return true;
      if (w.uids.some((x) => this.blocked(u.id, x))) throw new Err('Bu masaya qoşulmaq olmaz');
      if (this.waitOf(u.id)) this.unwait(u.id);
      this.free(u);
      this.enter(w, u.id);
      return true;
    },
    leaveWait: (u: UserRow) => { this.unwait(u.id); return true; },
    fillBots: (u: UserRow) => {
      const w = this.waitOf(u.id);
      if (!w) throw new Err('Gözləmə otağında deyilsiniz');
      if (w.host !== u.id) throw new Err('Yalnız masanı quran botla doldura bilər');
      this.start(w); return true;
    },
    invite: (u: UserRow, p: { id?: unknown }) => {
      const id = str(p.id, 20, 'Dost'), w = this.waitOf(u.id);
      if (!w) throw new Err('Əvvəlcə masa qurun');
      if (!this.areFriends(u.id, id)) throw new Err('Yalnız dostları dəvət etmək olar');
      if (!this.clients.has(id)) throw new Err('Dostunuz oyunda deyil');
      this.throttle(`inv:${u.id}:${id}`, 3, 60e3);
      this.push(id, { t: 'invite', from: { id: u.id, name: u.name, avatar: u.avatar }, table: w.id, code: w.code ?? '', rules: w.rules });
      return true;
    },
    act: (u: UserRow, p: unknown) => {
      const { l, s } = this.seat(u.id);
      l.table.play(s, parseAction(p)); return true;
    },
    ready: (u: UserRow) => { const { l, s } = this.seat(u.id); l.table.ready(s); return true; },
    sync: (u: UserRow) => {
      const l = this.liveOf(u.id);
      if (l) { l.table.sync(l.table.seatOf(u.id)); this.push(u.id, { t: 'voiceState', on: l.voiceOn }); return true; }
      const w = this.waitOf(u.id);
      this.push(u.id, { t: 'wait', room: w ? this.room(w, u.id) : null });
      return !!w;
    },
    rematch: (u: UserRow, p: { id?: unknown; ok?: unknown }) => {
      const id = str(p.id, 20, 'Masa'), a = this.after.get(id);
      if (!a || !a.uids.includes(u.id)) { if (p.ok === true) throw new Err('Revanş vaxtı bitib'); return true; }
      if (p.ok !== true) { this.noRematch(id, u.id); return true; }
      this.free(u);
      a.want.add(u.id);
      if (a.want.size < a.uids.length) { for (const x of a.uids) this.push(x, { t: 'rematch', id, want: [...a.want], need: a.uids.length }); return true; }
      // Hamı razıdır: hər kəsi yenidən yoxla, sonra eyni yerlərlə yeni masa
      const bad = a.uids.find((x) => { const r = this.db.user(x); return !r || r.banned || this.where.has(x) || this.inTour(x) || r.silver < P.ENTRY || a.uids.some((y) => y !== x && this.blocked(x, y)); });
      if (bad) { this.noRematch(id, bad); return true; }
      clearTimeout(a.timer); this.after.delete(id);
      const nid = newId();
      this.db.tx(() => { for (const x of a.uids) if (!this.db.pay(x, 'silver', -P.ENTRY, `entry:${nid}`)) throw new Err('Gümüş çatmır'); });
      this.open(nid, a.rules, a.seats.map((s) => (s.uid ? this.info(s.uid, a.rules.game) : s)), { voice: a.voice }, { private: a.private, paid: a.uids });
      for (const x of a.uids) this.pushMe(x);
      return true;
    },
    leaveTable: (u: UserRow) => {
      const { l, s } = this.seat(u.id);
      this.where.delete(u.id); this.setVoice(l, s, false);
      l.table.leave(s); return true;
    },
    say: (u: UserRow, p: { phrase?: unknown; emoji?: unknown }) => {
      const { l, s } = this.seat(u.id);
      this.throttle(`say:${u.id}`, 5, 10e3);
      const m: Push = p.phrase !== undefined ? { t: 'say', seat: s, phrase: int(p.phrase, 0, P.PHRASES.length - 1, 'İfadə') } : { t: 'say', seat: s, emoji: int(p.emoji, 0, P.EMOJI.length - 1, 'Emoji') };
      this.toTable(l, m); return true;
    },
    voice: (u: UserRow, p: { to?: unknown; data?: unknown }) => {
      const { l, s } = this.seat(u.id);
      if (!l.table.opts.voice) throw new Err('Səsli danışıq yalnız parollu masadadır');
      const to = l.table.seats[int(p.to, 0, l.table.seats.length - 1, 'Yer')];
      if (JSON.stringify(p.data ?? null).length > 12000) throw new Err('Səs məlumatı çox böyükdür');
      if (to.uid && this.liveOf(to.uid) === l) this.push(to.uid, { t: 'voice', from: s, data: p.data });
      return true;
    },
    voiceState: (u: UserRow, p: { on?: unknown }) => {
      const { l, s } = this.seat(u.id);
      if (!l.table.opts.voice) throw new Err('Səsli danışıq yalnız parollu masadadır');
      this.setVoice(l, s, p.on === true); return true;
    },

    /* Dostlar */
    friends: (u: UserRow): Api['friends'][1] => {
      const ids = (q: string) => this.db.all<{ id: string }>(q, u.id).map((r) => r.id);
      return {
        friends: ids("SELECT b id FROM friends WHERE a=? AND status='friends'").map((id) => ({
          ...this.publicUser(id), friend: 'friends' as const,
          unread: this.db.get<{ n: number }>('SELECT count(*) n FROM messages WHERE dst=? AND src=? AND read=0', u.id, id)!.n,
          last: this.db.get<{ text: string }>('SELECT text FROM messages WHERE (src=? AND dst=?) OR (src=? AND dst=?) ORDER BY id DESC LIMIT 1', u.id, id, id, u.id)?.text,
        })).sort((a, b) => +b.online - +a.online || b.unread - a.unread || a.name.localeCompare(b.name, 'az')),
        incoming: ids("SELECT a id FROM friends WHERE b=? AND status='sent'").map((id) => this.publicUser(id)),
        sent: ids("SELECT b id FROM friends WHERE a=? AND status='sent'").map((id) => this.publicUser(id)),
      };
    },
    friendAdd: (u: UserRow, p: { code?: unknown; id?: unknown }): 'sent' | 'friends' => {
      this.throttle(`fr:${u.id}`, 15, 60e3);
      const t = p.code !== undefined
        ? this.db.get<UserRow>('SELECT * FROM users WHERE code=?', str(p.code, 10, 'Kod').toUpperCase())
        : this.db.user(str(p.id, 20, 'Oyunçu'));
      if (!t || this.blocked(u.id, t.id)) throw new Err('Bu kodla oyunçu tapılmadı');
      if (t.id === u.id) throw new Err('Bu sizin öz kodunuzdur');
      if (this.areFriends(u.id, t.id)) return 'friends';
      if (this.db.get("SELECT 1 FROM friends WHERE a=? AND b=? AND status='sent'", t.id, u.id)) { this.befriend(u.id, t.id); return 'friends'; }
      this.db.run("INSERT OR IGNORE INTO friends VALUES(?,?,'sent')", u.id, t.id);
      this.push(t.id, { t: 'friends' });
      return 'sent';
    },
    /** Adın əvvəlinə və ya tam dost koduna görə. Bloklananlar və qadağalılar görünmür, kod cavabda qayıtmır. */
    friendSearch: (u: UserRow, p: { q?: unknown }): P.PublicUser[] => {
      this.throttle(`find:${u.id}`, 30, 60e3);
      const raw = str(p.q, 16, 'Axtarış'), q = fold(raw);
      if (q.length < 2) throw new Err('Ən azı 2 hərf yazın');
      const code = this.db.get<{ id: string }>('SELECT id FROM users WHERE code=? AND banned=0', raw.toUpperCase());
      const rows = this.db.all<{ id: string }>('SELECT id FROM users WHERE find>=? AND find<? AND banned=0 ORDER BY find,seen DESC LIMIT 40', q, q + '\uffff');
      return [...new Set([...(code ? [code.id] : []), ...rows.map((r) => r.id)])].filter((id) => id !== u.id && !this.blocked(u.id, id)).slice(0, 20).map((id) => this.publicUser(id, u.id));
    },
    friendAnswer: (u: UserRow, p: { id?: unknown; ok?: unknown }) => {
      const id = str(p.id, 20, 'Oyunçu');
      if (!this.db.get("SELECT 1 FROM friends WHERE a=? AND b=? AND status='sent'", id, u.id)) throw new Err('Sorğu tapılmadı');
      if (p.ok === true) this.befriend(u.id, id); else this.db.run('DELETE FROM friends WHERE a=? AND b=?', id, u.id);
      return true;
    },
    friendRemove: (u: UserRow, p: { id?: unknown }) => {
      const id = str(p.id, 20, 'Oyunçu');
      this.db.run("DELETE FROM friends WHERE status!='blocked' AND ((a=? AND b=?) OR (a=? AND b=?))", u.id, id, id, u.id);
      this.push(id, { t: 'friends' }); return true;
    },
    block: (u: UserRow, p: { id?: unknown }) => {
      const id = str(p.id, 20, 'Oyunçu');
      if (id === u.id || !this.db.user(id)) throw new Err('Oyunçu tapılmadı');
      this.db.tx(() => {
        this.db.run("DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=? AND status!='blocked')", u.id, id, id, u.id);
        this.db.run("INSERT INTO friends VALUES(?,?,'blocked')", u.id, id);
      });
      this.push(id, { t: 'friends' }); return true;
    },
    report: (u: UserRow, p: { id?: unknown; reason?: unknown }) => {
      const id = str(p.id, 20, 'Oyunçu');
      if (id === u.id || !this.db.user(id)) throw new Err('Oyunçu tapılmadı');
      this.throttle(`rep:${u.id}`, 5, 3600e3);
      this.db.run('INSERT INTO reports(src,dst,reason,at) VALUES(?,?,?,?)', u.id, id, str(p.reason, 300, 'Səbəb'), Date.now());
      return true;
    },
    user: (u: UserRow, p: { id?: unknown }) => this.publicUser(str(p.id, 20, 'Oyunçu'), u.id),
    dms: (u: UserRow, p: { id?: unknown; before?: unknown }): P.Msg[] => {
      const id = str(p.id, 20, 'Oyunçu'), before = p.before === undefined ? Number.MAX_SAFE_INTEGER : int(p.before, 0, Number.MAX_SAFE_INTEGER, 'Mesaj');
      this.db.run('UPDATE messages SET read=1 WHERE dst=? AND src=? AND read=0', u.id, id);
      return this.db.all<P.Msg>('SELECT id,src "from",dst "to",text,at FROM messages WHERE ((src=? AND dst=?) OR (src=? AND dst=?)) AND id<? ORDER BY id DESC LIMIT 50', u.id, id, id, u.id, before).reverse();
    },
    dm: (u: UserRow, p: { id?: unknown; text?: unknown }): P.Msg => {
      const id = str(p.id, 20, 'Oyunçu');
      if (!this.areFriends(u.id, id)) throw new Err('Mesajı yalnız dostlara yazmaq olar');
      this.throttle(`dm:${u.id}`, 20, 30e3);
      const text = str(p.text, 500, 'Mesaj'), at = Date.now();
      const r = this.db.run('INSERT INTO messages(src,dst,text,at) VALUES(?,?,?,?)', u.id, id, text, at);
      const msg = { id: Number(r.lastInsertRowid), from: u.id, to: id, text, at };
      this.push(id, { t: 'dm', msg, name: u.name });
      return msg;
    },

    /* Cədvəllər */
    leaders: (u: UserRow, p: { game?: unknown; period?: unknown; kind?: unknown }): P.LeaderRow[] => {
      const g = oneOf(p.game, GAMES, 'Oyun'), per = oneOf(p.period, ['week', 'month', 'all'] as const, 'Müddət'), kind = oneOf(p.kind, ['rating', 'active'] as const, 'Cədvəl');
      const ck = `${g}:${per}:${kind}`, hit = this.tables.get(ck);
      if (hit && Date.now() - hit.at < 10e3) return hit.rows.map((r) => ({ ...r, me: r.id === u.id }));
      const since = per === 'week' ? weekStart() : per === 'month' ? monthStart() : 0;
      const rows = kind === 'rating' && per === 'all'
        ? this.db.all<P.LeaderRow>('SELECT u.id,u.name,u.avatar,r.rating value FROM ratings r JOIN users u ON u.id=r.uid WHERE r.game=? AND r.games>0 AND u.banned=0 ORDER BY r.rating DESC,r.wins DESC LIMIT 100', g)
        : this.db.all<P.LeaderRow>(`SELECT u.id,u.name,u.avatar,${kind === 'rating' ? 'sum(m.delta)' : 'count(*)'} value FROM match_players m JOIN users u ON u.id=m.uid WHERE m.game=? AND m.at>=? AND u.banned=0 GROUP BY m.uid ORDER BY value DESC LIMIT 100`, g, since);
      const out = rows.map((r, i) => ({ ...r, rank: i + 1, me: r.id === u.id }));
      this.tables.set(ck, { at: Date.now(), rows: out });
      return out;
    },
    league: (u: UserRow): Api['league'][1] => {
      const rows = this.leagueRows(u.league, weekStart());
      if (!rows.some((r) => r.id === u.id)) rows.push({ rank: rows.length + 1, id: u.id, name: u.name, avatar: u.avatar, value: 0, me: true });
      const { up, down } = this.moves(rows.length, u.league);
      return { tier: u.league, endsAt: weekStart() + WEEK, rows: rows.map((r) => ({ ...r, me: r.id === u.id })), up, down };
    },
    history: (u: UserRow): P.HistoryRow[] => this.db.all<{ id: string; game: Game; mode: Mode; at: number; ms: number; dominant: number; scores: string; players: string; won: number; delta: number; team: number }>(
      'SELECT m.id,m.game,m.mode,m.at,m.ms,m.dominant,m.scores,m.players,p.won,p.delta,p.team FROM match_players p JOIN matches m ON m.id=p.match WHERE p.uid=? ORDER BY p.at DESC LIMIT 50', u.id)
      .map((r) => ({ ...r, won: !!r.won, dominant: !!r.dominant, scores: JSON.parse(r.scores), players: (JSON.parse(r.players) as { name: string; team: number }[]).map(({ name, team }) => ({ name, team })) })),
    achievements: (u: UserRow): P.Achievement[] => ACH.map((a) => ({ key: a.key, title: a.title, text: a.text, goal: a.goal, have: Math.min(a.goal, a.have(this.db, u)) })),

    /* Turnir */
    tours: (u: UserRow, p: { game?: unknown }) => {
      const g = oneOf(p.game, GAMES, 'Oyun');
      return [...this.tours.values()].filter((t) => t.game === g).reverse().slice(0, 12).map((t) => this.tourView(t, u.id));
    },
    tourJoin: (u: UserRow, p: { id?: unknown }) => {
      const t = this.tours.get(str(p.id, 20, 'Turnir'));
      if (!t || t.status !== 'open') throw new Err('Bu turnir artıq başlayıb');
      if (t.players.some((x) => x.uid === u.id)) return true;
      if (this.where.has(u.id)) throw new Err('Əvvəlcə masadan çıxın');
      if ([...this.tours.values()].some((x) => x.status !== 'done' && x.players.some((q, i) => q.uid === u.id && (x.status === 'open' || this.aliveIn(x, i))))) throw new Err('Siz artıq bir turnirdəsiniz');
      if (!this.db.pay(u.id, 'silver', -t.fee, 'tour')) throw new Err('Gümüşünüz çatmır');
      t.players.push({ uid: u.id, name: u.name, avatar: u.avatar });
      if (t.players.length === t.size) this.startTour(t);
      else if (!t.startAt) {
        const ms = this.o.tourWaitMs ?? 60e3;
        t.startAt = Date.now() + ms;
        t.timer = setTimeout(() => this.startTour(t), ms);
      }
      this.pushMe(u.id); this.pushTour(t); return true;
    },
    tourLeave: (u: UserRow, p: { id?: unknown }) => {
      const t = this.tours.get(str(p.id, 20, 'Turnir'));
      const i = t?.players.findIndex((x) => x.uid === u.id) ?? -1;
      if (!t || i < 0) throw new Err('Bu turnirdə deyilsiniz');
      if (t.status !== 'open') throw new Err('Turnir başlayıb, çıxmaq olmaz');
      t.players.splice(i, 1);
      this.db.pay(u.id, 'silver', t.fee, 'tour-refund');
      if (!t.players.length) { clearTimeout(t.timer); t.startAt = null; }
      this.pushMe(u.id); this.pushTour(t); this.push(u.id, { t: 'tour', tour: this.tourView(t, u.id) }); return true;
    },

    /* Mağaza */
    adStart: (u: UserRow) => {
      if (u.silver >= P.AD_BELOW) throw new Err(`Reklam gümüşü balans ${P.AD_BELOW}-dən az olanda verilir`);
      if (this.db.counter(u.id, `ad:${Math.floor((Date.now() + BAKU) / DAY)}`) >= P.AD_DAILY) throw new Err('Bu günlük reklam limiti bitib');
      for (const [k, a] of this.ads) if (a.uid === u.id || Date.now() - a.at > 600e3) this.ads.delete(k);
      const n = newId(); this.ads.set(n, { uid: u.id, at: Date.now() }); return n;
    },
    adClaim: (u: UserRow, p: { nonce?: unknown }) => {
      const n = str(p.nonce, 20, 'Reklam'), a = this.ads.get(n);
      if (!a || a.uid !== u.id) throw new Err('Reklam tapılmadı');
      if (Date.now() - a.at < P.AD_SECONDS * 1000 - 300) throw new Err('Reklam sona qədər izlənməyib');
      this.ads.delete(n);
      this.db.bump(u.id, `ad:${Math.floor((Date.now() + BAKU) / DAY)}`);
      this.db.pay(u.id, 'silver', P.AD_SILVER, 'ad');
      return this.db.me(u.id);
    },
    buySilver: (u: UserRow, p: { id?: unknown }) => {
      const k = P.SILVER_PACKS.find((x) => x.id === p.id);
      if (!k) throw new Err('Paket tapılmadı');
      this.db.tx(() => {
        if (!this.db.pay(u.id, 'gold', -k.gold, `buy:${k.id}`)) throw new Err('Qızılınız çatmır');
        this.db.pay(u.id, 'silver', k.silver, `buy:${k.id}`);
      });
      return this.db.me(u.id);
    },
    buyGold: (u: UserRow, p: { id?: unknown }) => {
      const k = P.GOLD_PACKS.find((x) => x.id === p.id);
      if (!k) throw new Err('Paket tapılmadı');
      // Real alış mağaza qəbzi serverdə yoxlanandan sonra yazılacaq
      if (!this.o.config.demoPurchases) throw new Err('Qızıl alışı mağaza buraxılışında açılacaq');
      this.db.pay(u.id, 'gold', k.gold, `demo:${k.id}`);
      return this.db.me(u.id);
    },
  };

  /* ---------- Limit ---------- */
  /** Ağır cədvəl sorğuları 10 saniyə yaddaşdan verilir */
  private tables = new Map<string, { at: number; rows: P.LeaderRow[] }>();
  private hits = new Map<string, number[]>();
  private throttle(key: string, n: number, ms: number) {
    const now = Date.now(), l = (this.hits.get(key) ?? []).filter((t) => now - t < ms);
    if (l.length >= n) throw new Err('Çox tez-tez. Bir az gözləyin');
    l.push(now); this.hits.set(key, l);
  }
  private sweep() {
    const now = Date.now();
    for (const [k, l] of this.hits) if (now - l[l.length - 1] > 3600e3) this.hits.delete(k);
    for (const [k, l] of this.guestBy) if (now - l[l.length - 1] > 3600e3) this.guestBy.delete(k);
    for (const [id, w] of this.waiting) if (now - w.at > 1800e3) { for (const u of w.uids) { this.where.delete(u); this.push(u, { t: 'wait', room: null, reason: 'Masa çox gözlədi və bağlandı' }); } this.waiting.delete(id); }
    const done = [...this.tours.values()].filter((t) => t.status === 'done');
    for (const t of done.slice(0, -10)) this.tours.delete(t.id);
  }

  /* ---------- Gözləmə otağı ---------- */
  private row(w: Waiting, uid: string): P.LobbyRow {
    const players = w.uids.map((id) => { const u = this.db.user(id)!; return { uid: id, name: u.name, avatar: u.avatar, rating: this.db.rating(id, w.rules.game).rating }; });
    return { id: w.id, rules: w.rules, host: players[0]?.name ?? '', players, size: seatsOf(w.rules.mode), private: !!w.code, mine: w.uids.includes(uid) };
  }
  private room(w: Waiting, uid: string): P.WaitRoom { return { ...this.row(w, uid), code: w.code ?? '', isHost: w.host === uid }; }
  private host(uid: string, rules: Rules, code: string | null, quick: boolean) {
    const w: Waiting = { id: newId(), rules, host: uid, uids: [], code, voice: !!code, quick, at: Date.now() };
    this.waiting.set(w.id, w); this.enter(w, uid);
  }
  private enter(w: Waiting, uid: string) {
    if (w.uids.length >= seatsOf(w.rules.mode)) throw new Err('Masa doludur');
    w.uids.push(uid); this.where.set(uid, w.id);
    if (w.uids.length === seatsOf(w.rules.mode)) this.start(w); else this.pushWait(w);
  }
  private pushWait(w: Waiting) { for (const u of w.uids) this.push(u, { t: 'wait', room: this.room(w, u) }); }
  private unwait(uid: string) {
    const w = this.waitOf(uid);
    if (!w) return;
    this.where.delete(uid);
    w.uids = w.uids.filter((x) => x !== uid);
    this.push(uid, { t: 'wait', room: null });
    if (!w.uids.length) this.waiting.delete(w.id); else { if (w.host === uid) w.host = w.uids[0]; this.pushWait(w); }
  }

  private noRematch(id: string, who: string | null) {
    const a = this.after.get(id); if (!a) return;
    clearTimeout(a.timer); this.after.delete(id);
    const off = who ? this.db.user(who)?.name ?? 'Rəqib' : 'Vaxt bitdi';
    for (const x of a.uids) if (x !== who) this.push(x, { t: 'rematch', id, want: [], need: 0, off });
  }

  /* ---------- Canlı masa ---------- */
  private seat(uid: string) {
    const l = this.liveOf(uid), s = l?.table.seatOf(uid) ?? -1;
    if (!l || s < 0) throw new Err('Masada deyilsiniz');
    return { l, s };
  }
  private toTable(l: Live, p: Push) { l.table.seats.forEach((s, i) => { if (s.uid && !l.table.left[i]) this.push(s.uid, p); }); }
  private setVoice(l: Live, s: number, on: boolean) {
    if (l.voiceOn[s] === on) return;
    l.voiceOn[s] = on; this.toTable(l, { t: 'voiceState', on: l.voiceOn });
  }
  private info(uid: string, game: Game): SeatInfo { const u = this.db.user(uid)!; return { uid, name: u.name, avatar: u.avatar, rating: this.db.rating(uid, game).rating, bot: null }; }
  private bot(i: number, level: Level = 'hard'): SeatInfo { const n = randomInt(BOT_NAMES.length); return { uid: null, name: BOT_NAMES[(n + i) % BOT_NAMES.length], avatar: (n + i) % P.AVATARS, rating: 1000, bot: level }; }

  private start(w: Waiting) {
    this.waiting.delete(w.id);
    const paid: string[] = [];
    for (const u of w.uids) {
      if (this.db.pay(u, 'silver', -P.ENTRY, `entry:${w.id}`)) paid.push(u);
      else { this.where.delete(u); this.push(u, { t: 'wait', room: null, reason: 'Gümüşünüz çatmır' }); }
    }
    if (!paid.length) return;
    const seats = paid.map((u) => this.info(u, w.rules.game));
    while (seats.length < seatsOf(w.rules.mode)) seats.push(this.bot(seats.length));
    this.open(w.id, w.rules, seats, { voice: w.voice }, { private: !!w.code, paid });
    for (const u of paid) this.pushMe(u);
  }

  private open(id: string, rules: Rules, seats: SeatInfo[], opts: Partial<TableOpts>, x: { private: boolean; paid: string[]; tour?: Live['tour'] }) {
    // Reytinq yalnız canlı rəqib olanda hesablanır
    const teams = new Set(seats.flatMap((s, i) => (s.uid ? [teamOf(rules.mode, i)] : [])));
    const table = new Table(id, rules, seats, {
      rng,
      send: (seat, evs, snap) => { const u = seats[seat].uid; if (u) this.push(u, { t: 'table', evs, snap }); },
      end: (t) => { try { this.ended(t); } catch (e) { console.error('Oyunun yekunu yazılmadı', e); } },
    }, { ...this.o.table, ...opts, ranked: teams.size > 1 && (!!x.tour || !this.farmed(seats.flatMap((s) => (s.uid ? [s.uid] : [])))) });
    this.live.set(id, { table, private: x.private, tour: x.tour, voiceOn: seats.map(() => false), bots: seats.some((s) => s.bot), paid: x.paid });
    seats.forEach((s, i) => { if (s.uid) { this.where.set(s.uid, id); if (!this.clients.has(s.uid)) table.setConnected(i, false); } });
    return table;
  }

  private ended(t: Table) {
    const l = this.live.get(t.id);
    if (!l) return;
    this.live.delete(t.id);
    const { rules, state } = t, now = Date.now();
    const alive = (i: number) => !!t.seats[i].uid && !!this.db.user(t.seats[i].uid!);
    const humans = t.seats.map((_, i) => i).filter(alive);
    const avg = (f: (i: number) => boolean) => { const r = humans.filter(f).map((i) => t.seats[i].rating); return r.length ? r.reduce((a, b) => a + b, 0) / r.length : null; };
    const before = new Map<number, Set<string>>();
    const deltas = new Map<number, number>();
    this.db.tx(() => {
      this.db.run('INSERT INTO matches VALUES(?,?,?,?,?,?,?,?,?)', t.id, rules.game, rules.mode, now, now - t.startedAt, state.winner, +state.dominantWin, JSON.stringify(state.scores),
        JSON.stringify(t.seats.map((s, i) => ({ uid: s.uid, name: s.name, team: teamOf(rules.mode, i) }))));
      for (const i of humans) {
        const uid = t.seats[i].uid!, team = teamOf(rules.mode, i), won = t.won(i) && !t.left[i];
        const has = new Set(this.db.all<{ key: string }>('SELECT key FROM achievements WHERE uid=?', uid).map((r) => r.key));
        before.set(i, has);
        let delta = 0;
        if (t.opts.ranked) {
          const me = avg((j) => teamOf(rules.mode, j) === team)!, opp = avg((j) => teamOf(rules.mode, j) !== team);
          if (opp !== null) {
            const exp = 1 / (1 + 10 ** ((opp - me) / 400));
            delta = Math.round(24 * (t.won(i) ? 1 - exp : -exp / (Math.max(1, state.scores.length - 1)) ) * (state.dominantWin ? 2 : 1));
            if (t.left[i]) delta = Math.min(delta, 0) - 5;
          }
          delta = Math.max(delta, 100 - t.seats[i].rating);
          this.db.run('INSERT INTO ratings(uid,game,rating,games,wins,dominants) VALUES(?,?,?,1,?,?) ON CONFLICT(uid,game) DO UPDATE SET rating=max(100,rating+?),games=games+1,wins=wins+excluded.wins,dominants=dominants+excluded.dominants',
            uid, rules.game, 1000 + delta, +won, +(won && state.dominantWin), delta);
        }
        deltas.set(i, delta);
        const points = t.opts.ranked && !t.left[i] ? (won ? 3 : 1) : 0;
        this.db.run('INSERT INTO match_players VALUES(?,?,?,?,?,?,?,?)', t.id, uid, rules.game, team, +won, delta, points, now);
        if (!t.left[i]) {
          // Nəticədən asılı olmayaraq oyunu bitirən hər kəsə eyni məbləğ qayıdır
          if (l.paid.includes(uid)) this.db.pay(uid, 'silver', P.REFUND, `finish:${t.id}`);
          this.db.run('UPDATE users SET xp=xp+? WHERE id=?', won ? 50 : 20, uid);
          this.db.bump(uid, 'games'); if (won) this.db.bump(uid, 'wins'); if (won && state.dominantWin) this.db.bump(uid, 'dominants');
        }
        const mine = t.log.flatMap(({ ev }) => (ev.t === 'play' && ev.seat === i ? [ev] : []));
        const pts = mine.reduce((a, e) => a + e.score, 0);
        if (pts) this.db.bump(uid, 'points', pts);
        if (mine.some((e) => e.score === 35)) this.db.bump(uid, 'ko');
        if (mine.some((e) => e.plays.length > 1)) this.db.bump(uid, 'multi');
        if (t.log.some(({ ev }) => ev.t === 'handEnd' && ev.result.note === 'opened' && ev.result.team === team)) this.db.bump(uid, 'opened');
      }
    });
    if (l.tour) {
      // Masanı tərk edən turnirdə irəli keçmir
      const w = state.winner as 0 | 1, o = (1 - w) as 0 | 1;
      this.tourResult(l.tour, t.left[w] && !t.left[o] ? o : w);
    }
    // Revanş yalnız heç kim masanı tərk etməyibsə və hamı bağlantıdadırsa
    const again = !l.tour && t.left.every((x) => !x) && humans.length > 0 && t.seats.every((s) => !s.uid || this.clients.has(s.uid));
    if (again) {
      const uids = humans.map((i) => t.seats[i].uid!);
      this.after.set(t.id, { rules, seats: t.seats, uids, want: new Set(), private: l.private, voice: t.opts.voice, timer: setTimeout(() => this.noRematch(t.id, null), this.o.rematchMs ?? 90e3) });
    }
    for (const i of humans) {
      const uid = t.seats[i].uid!;
      if (this.where.get(uid) === t.id) this.where.delete(uid);
      const u = this.db.user(uid)!;
      const fresh = ACH.filter((a) => !before.get(i)!.has(a.key) && a.have(this.db, u) >= a.goal);
      for (const a of fresh) this.db.run('INSERT OR IGNORE INTO achievements VALUES(?,?,?)', uid, a.key, now);
      if (t.left[i]) continue;
      t.sync(i);
      this.push(uid, { t: 'over', id: t.id, reward: { xp: t.won(i) ? 50 : 20, silver: l.paid.includes(uid) ? P.REFUND : 0, delta: deltas.get(i) ?? 0, achievements: fresh.map((a) => a.title) }, rematch: again ? humans.length : 0 });
      this.pushMe(uid);
    }
  }

  private befriend(a: string, b: string) {
    this.db.tx(() => {
      this.db.run('DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)', a, b, b, a);
      this.db.run("INSERT INTO friends VALUES(?,?,'friends'),(?,?,'friends')", a, b, b, a);
    });
    this.push(a, { t: 'friends' }); this.push(b, { t: 'friends' });
  }

  /* ---------- Həftəlik liqa ---------- */
  private leagueRows(tier: number, from: number): P.LeaderRow[] {
    return this.db.all<P.LeaderRow>('SELECT u.id,u.name,u.avatar,sum(m.points) value FROM match_players m JOIN users u ON u.id=m.uid WHERE m.at>=? AND m.at<? AND u.league=? AND u.banned=0 GROUP BY u.id HAVING value>0 ORDER BY value DESC,max(m.at) LIMIT 200', from, from + WEEK, tier)
      .map((r, i) => ({ ...r, rank: i + 1, me: false }));
  }
  private moves(n: number, tier: number) {
    const k = Math.max(1, Math.floor(n / 5));
    return { up: tier < P.LEAGUES.length - 1 ? k : 0, down: tier > 0 && n >= 5 ? k : 0 };
  }
  rollWeek(now = Date.now()) {
    const cur = weekStart(now), last = Number(this.db.meta('week') ?? 0);
    if (last === cur) return;
    if (last) this.db.tx(() => {
      const plan: [string, number][] = [];
      for (let t = 0; t < P.LEAGUES.length; t++) {
        const rows = this.leagueRows(t, last), { up, down } = this.moves(rows.length, t);
        rows.forEach((r, i) => { if (i < up) plan.push([r.id, 1]); else if (i >= rows.length - down) plan.push([r.id, -1]); });
      }
      for (const [id, d] of plan) this.db.run('UPDATE users SET league=league+? WHERE id=?', d, id);
    });
    this.db.run('DELETE FROM sessions WHERE seen<?', now - 180 * DAY);
    this.db.meta('week', String(cur));
  }

  /* ---------- Turnir ---------- */
  private openTour(game: Game) {
    const t: Tour = { id: newId(), game, size: 8, fee: P.ENTRY, status: 'open', players: [], rounds: [], startAt: null, champion: null };
    this.tours.set(t.id, t);
  }
  private aliveIn(t: Tour, i: number) {
    if (t.status === 'done') return false;
    return !t.rounds.some((r) => r.some((m) => m.winner >= 0 && (m.winner === 0 ? m.b : m.a) === i));
  }
  private tourView(t: Tour, uid: string): P.TourView {
    const n = (i: number | null) => (i === null ? null : t.players[i].name);
    const me = t.players.findIndex((p) => p.uid === uid);
    return {
      id: t.id, game: t.game, size: t.size, fee: t.fee, status: t.status, joined: me >= 0, out: me >= 0 && t.status !== 'open' && !this.aliveIn(t, me),
      players: t.players.map((p) => ({ name: p.name, avatar: p.avatar, bot: !p.uid, me: p.uid === uid })),
      rounds: t.rounds.map((r) => r.map((m) => ({ a: n(m.a), b: n(m.b), winner: m.winner, live: m.live }))),
      champion: n(t.champion), startsIn: t.startAt && t.status === 'open' ? Math.max(0, t.startAt - Date.now()) : null,
    };
  }
  private pushTour(t: Tour) { for (const p of t.players) if (p.uid) this.push(p.uid, { t: 'tour', tour: this.tourView(t, p.uid) }); }
  private startTour(t: Tour) {
    if (t.status !== 'open' || !t.players.length) return;
    clearTimeout(t.timer);
    t.status = 'live';
    const names = BOT_NAMES.slice();
    while (t.players.length < t.size) t.players.push({ uid: null, name: names.splice(randomInt(names.length), 1)[0], avatar: randomInt(P.AVATARS) });
    for (let i = t.players.length - 1; i > 0; i--) { const j = randomInt(i + 1); [t.players[i], t.players[j]] = [t.players[j], t.players[i]]; }
    for (let n = t.size / 2, r = 0; n >= 1; n /= 2, r++)
      t.rounds.push(Array.from({ length: n }, (_, i) => ({ a: r ? null : i * 2, b: r ? null : i * 2 + 1, winner: -1 as const, live: false })));
    this.openTour(t.game);
    this.pushTour(t);
    t.timer = setTimeout(() => t.rounds[0].forEach((_, i) => this.startMatch(t, 0, i)), this.o.tourGapMs ?? 5000);
  }
  private startMatch(t: Tour, round: number, idx: number) {
    const m = t.rounds[round][idx];
    const [a, b] = [t.players[m.a!], t.players[m.b!]];
    m.live = true;
    const rules: Rules = { ...DEFAULT_RULES, game: t.game, mode: '2' };
    if (!a.uid && !b.uid) {
      setTimeout(() => {
        const s = playOut(newGame(rules, rng).state, rng, nextHand);
        this.tourResult({ id: t.id, round, idx }, s.winner as 0 | 1);
      }, (this.o.tourGapMs ?? 5000) * (1 + rng() * 3));
      return;
    }
    const seat = (p: TourPlayer, i: number): SeatInfo => {
      if (!p.uid || !this.db.user(p.uid)) return { ...this.bot(i), name: p.name, avatar: p.avatar };
      if (this.waitOf(p.uid)) this.unwait(p.uid);
      return this.info(p.uid, t.game);
    };
    this.open(newId(), rules, [seat(a, 0), seat(b, 1)], { tournament: t.id }, { private: false, paid: [], tour: { id: t.id, round, idx } });
    this.pushTour(t);
  }
  private tourResult(x: { id: string; round: number; idx: number }, w: 0 | 1) {
    const t = this.tours.get(x.id);
    if (!t) return;
    const m = t.rounds[x.round][x.idx];
    if (m.winner >= 0) return;
    m.winner = w; m.live = false;
    const p = w === 0 ? m.a! : m.b!;
    const next = t.rounds[x.round + 1]?.[x.idx >> 1];
    if (!next) {
      t.status = 'done'; t.champion = p;
      const uid = t.players[p].uid;
      if (uid && this.db.user(uid)) { this.db.run('UPDATE users SET cups=cups+1 WHERE id=?', uid); this.pushMe(uid); }
    } else {
      if (x.idx % 2) next.b = p; else next.a = p;
      // Növbəti görüşdən əvvəl nəfəs dərməyə vaxt
      if (next.a !== null && next.b !== null) t.timer = setTimeout(() => this.startMatch(t, x.round + 1, x.idx >> 1), (this.o.tourGapMs ?? 5000) * 2);
    }
    this.pushTour(t);
  }

  /** Elan: onlayn olanlara dərhal, qalanlarına giriş edəndə çatır */
  announce(text: unknown, hours: unknown) {
    const t = str(text, 160, 'Elan'), h = int(hours, 1, 24 * 14, 'Müddət'), now = Date.now();
    this.db.run('UPDATE news SET until=? WHERE until>?', now, now);
    this.db.run('INSERT INTO news(text,at,until) VALUES(?,?,?)', t, now, now + h * 3600e3);
    for (const c of this.clients.values()) c.send({ t: 'news', news: this.db.news() });
    return this.clients.size;
  }
  endNews() { const now = Date.now(); this.db.run('UPDATE news SET until=? WHERE until>?', now, now); for (const c of this.clients.values()) c.send({ t: 'news', news: null }); }

  stats() {
    return { online: this.clients.size, tables: this.live.size, waiting: this.waiting.size, tours: [...this.tours.values()].filter((t) => t.status === 'live').length };
  }
  kick(uid: string) { const c = this.clients.get(uid); if (c) { this.disconnect(c); c.uid = null; c.close(4003); } }
}
export { IllegalMove };
