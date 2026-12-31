import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fold } from '../shared/az.ts';
import { DatabaseSync } from 'node:sqlite';
import type { Game } from '../shared/engine.ts';
import { START_GOLD, START_SILVER, type Me } from '../shared/proto.ts';

export interface UserRow { id: string; name: string; avatar: number; code: string; google_sub: string | null; apple_sub: string | null; silver: number; gold: number; xp: number; league: number; cups: number; created: number; seen: number; banned: number }
type P = string | number | null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL,avatar INTEGER NOT NULL DEFAULT 0,code TEXT NOT NULL UNIQUE,
 google_sub TEXT UNIQUE,apple_sub TEXT UNIQUE,silver INTEGER NOT NULL CHECK(silver>=0),gold INTEGER NOT NULL CHECK(gold>=0),xp INTEGER NOT NULL DEFAULT 0,
 league INTEGER NOT NULL DEFAULT 0,cups INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,seen INTEGER NOT NULL,banned INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,created INTEGER NOT NULL,seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ratings(uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,game TEXT NOT NULL,rating INTEGER NOT NULL DEFAULT 1000,games INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,dominants INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(uid,game));
CREATE TABLE IF NOT EXISTS matches(id TEXT PRIMARY KEY,game TEXT NOT NULL,mode TEXT NOT NULL,at INTEGER NOT NULL,ms INTEGER NOT NULL,winner INTEGER NOT NULL,dominant INTEGER NOT NULL,scores TEXT NOT NULL,players TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS match_players(match TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,game TEXT NOT NULL,team INTEGER NOT NULL,won INTEGER NOT NULL,delta INTEGER NOT NULL,points INTEGER NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(match,uid));
CREATE INDEX IF NOT EXISTS mp_uid ON match_players(uid,at DESC);
CREATE INDEX IF NOT EXISTS mp_at ON match_players(at);
CREATE TABLE IF NOT EXISTS friends(a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,status TEXT NOT NULL,PRIMARY KEY(a,b));
CREATE INDEX IF NOT EXISTS friends_b ON friends(b);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,src TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,dst TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,text TEXT NOT NULL,at INTEGER NOT NULL,read INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS msg_pair ON messages(src,dst,id);
CREATE INDEX IF NOT EXISTS msg_dst ON messages(dst,read);
CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,cur TEXT NOT NULL,delta INTEGER NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ledger_uid ON ledger(uid,at);
CREATE TABLE IF NOT EXISTS achievements(uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,key TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(uid,key));
CREATE TABLE IF NOT EXISTS counters(uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,key TEXT NOT NULL,n INTEGER NOT NULL,PRIMARY KEY(uid,key));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT,src TEXT NOT NULL,dst TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,reason TEXT NOT NULL,at INTEGER NOT NULL,done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,action TEXT NOT NULL,target TEXT,detail TEXT,ip TEXT,at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS activity(uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,day INTEGER NOT NULL,PRIMARY KEY(day,uid)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS news(id INTEGER PRIMARY KEY AUTOINCREMENT,text TEXT NOT NULL,at INTEGER NOT NULL,until INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL);
`;
const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Bakı vaxtı ilə günün nömrəsi */
export const dayOf = (t = Date.now()) => Math.floor((t + 4 * 3600e3) / 864e5);
export const newId = () => randomBytes(9).toString('base64url');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const randCode = (n: number) => Array.from({ length: n }, () => CODE[randomInt(CODE.length)]).join('');

export class Db {
  private d: DatabaseSync;
  private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.d = new DatabaseSync(path);
    this.d.exec('PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA synchronous=NORMAL;PRAGMA busy_timeout=3000;');
    this.d.exec(SCHEMA);
    // Ada görə axtarış açarı: əvvəlki versiyanın bazasına da əlavə olunur
    if (!this.all<{ name: string }>('PRAGMA table_info(users)').some((c) => c.name === 'find')) this.d.exec("ALTER TABLE users ADD COLUMN find TEXT NOT NULL DEFAULT ''");
    this.tx(() => { for (const u of this.all<{ id: string; name: string }>("SELECT id,name FROM users WHERE find=''")) this.run('UPDATE users SET find=? WHERE id=?', fold(u.name) || '?', u.id); });
    this.d.exec('CREATE INDEX IF NOT EXISTS users_find ON users(find)');
  }
  private st(sql: string) { let s = this.cache.get(sql); if (!s) this.cache.set(sql, (s = this.d.prepare(sql))); return s; }
  all<T>(sql: string, ...p: P[]) { return this.st(sql).all(...p) as T[]; }
  get<T>(sql: string, ...p: P[]) { return this.st(sql).get(...p) as T | undefined; }
  run(sql: string, ...p: P[]) { return this.st(sql).run(...p); }
  private depth = 0;
  tx<T>(f: () => T): T {
    if (this.depth) return f();
    this.d.exec('BEGIN IMMEDIATE'); this.depth++;
    try { const r = f(); this.d.exec('COMMIT'); return r; } catch (e) { this.d.exec('ROLLBACK'); throw e; } finally { this.depth--; }
  }
  close() { this.d.close(); }

  user(id: string) { return this.get<UserRow>('SELECT * FROM users WHERE id=?', id); }
  createUser(name: string, avatar: number, link: { google?: string; apple?: string } = {}): UserRow {
    const id = newId(), now = Date.now();
    let code = randCode(6);
    while (this.get('SELECT 1 FROM users WHERE code=?', code)) code = randCode(6);
    this.run('INSERT INTO users(id,name,find,avatar,code,google_sub,apple_sub,silver,gold,created,seen) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, name, fold(name) || '?', avatar, code, link.google ?? null, link.apple ?? null, START_SILVER, START_GOLD, now, now);
    return this.user(id)!;
  }
  newSession(uid: string) {
    const token = randomBytes(32).toString('base64url'), now = Date.now();
    this.run('INSERT INTO sessions VALUES(?,?,?,?)', sha(token), uid, now, now);
    return token;
  }
  bySession(token: string) {
    const h = sha(token);
    const u = this.get<UserRow>('SELECT u.* FROM sessions s JOIN users u ON u.id=s.uid WHERE s.hash=? AND s.seen>?', h, Date.now() - 180 * 864e5);
    if (u) this.run('UPDATE sessions SET seen=? WHERE hash=?', Date.now(), h);
    return u;
  }
  rating(uid: string, game: Game) {
    return this.get<{ rating: number; games: number; wins: number; dominants: number }>('SELECT rating,games,wins,dominants FROM ratings WHERE uid=? AND game=?', uid, game) ?? { rating: 1000, games: 0, wins: 0, dominants: 0 };
  }
  ratings(uid: string): Me['ratings'] { return { telefon: { ...this.rating(uid, 'telefon') }, d101: { ...this.rating(uid, 'd101') } }; }
  me(uid: string): Me {
    const u = this.user(uid)!;
    return { id: u.id, name: u.name, avatar: u.avatar, code: u.code, silver: u.silver, gold: u.gold, xp: u.xp, league: u.league, cups: u.cups, guest: !u.google_sub && !u.apple_sub, ratings: this.ratings(uid) };
  }
  /** Balans dəyişikliyi həmişə jurnala yazılır. Çatmırsa false. */
  pay(uid: string, cur: 'silver' | 'gold', delta: number, reason: string): boolean {
    return this.tx(() => {
      const r = this.run(`UPDATE users SET ${cur}=${cur}+? WHERE id=? AND ${cur}+?>=0`, delta, uid, delta);
      if (!r.changes) return false;
      this.run('INSERT INTO ledger(uid,cur,delta,reason,at) VALUES(?,?,?,?,?)', uid, cur, delta, reason, Date.now());
      return true;
    });
  }
 /** Hər gün bir sətir: geri qayıdan oyunçular buradan hesablanır */
  active(uid: string) { this.run('INSERT OR IGNORE INTO activity VALUES(?,?)', uid, dayOf()); }
  news(now = Date.now()) { return this.get<{ id: number; text: string; at: number }>('SELECT id,text,at FROM news WHERE until>? ORDER BY id DESC LIMIT 1', now) ?? null; }
  bump(uid: string, key: string, n = 1) {
    this.run('INSERT INTO counters VALUES(?,?,?) ON CONFLICT(uid,key) DO UPDATE SET n=n+excluded.n', uid, key, n);
  }
  counter(uid: string, key: string) { return this.get<{ n: number }>('SELECT n FROM counters WHERE uid=? AND key=?', uid, key)?.n ?? 0; }
  meta(k: string, v?: string) {
    if (v !== undefined) this.run('INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v);
    return this.get<{ v: string }>('SELECT v FROM meta WHERE k=?', k)?.v;
  }
}
