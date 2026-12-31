import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { growth, startServer } from '../src/server/main.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dayOf, Db } from '../src/server/db.ts';
import { Hub, PAIR_DAILY, weekStart } from '../src/server/hub.ts';
import { legalMoves, canDraw, DEFAULT_RULES, type Rules } from '../src/shared/engine.ts';
import type { Snap } from '../src/shared/table.ts';
import type { Api, Me, Push } from '../src/shared/proto.ts';

let s: ReturnType<typeof startServer>, port = 0;
const fast = { turnMs: 400, handPauseMs: 30, graceMs: 60, botMs: [1, 3] as [number, number], dealMs: 1, passMs: 1 };
beforeAll(async () => {
  process.env.DEMO_PURCHASES = '1';
  s = startServer({ port: 0, db: ':memory:', adminPassword: 'cox-gizli-parol', msgRate: 3000, hub: { table: fast, tourWaitMs: 60, tourGapMs: 10 } });
  port = await s.ready;
});
afterAll(() => s.stop());

class Bot {
  ws!: WebSocket; n = 0; wait = new Map<number, [(v: unknown) => void, (e: Error) => void]>();
  got: Push[] = []; snap: Snap | null = null; me!: Me; token = ''; auto = true; raw: string[] = [];
  async open(token?: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      if (m.p) { this.raw.push(String(d)); this.got.push(m.p); if (m.p.t === 'table') { this.snap = m.p.snap; if (this.auto) this.move(); } return; }
      const w = this.wait.get(m.i); this.wait.delete(m.i);
      if (m.e) w?.[1](new Error(m.e)); else w?.[0](m.r);
    });
    await new Promise((ok, no) => { this.ws.on('open', ok); this.ws.on('error', no); });
    return this.call('hello', { token });
  }
  call<K extends keyof Api>(m: K, p: Api[K][0]): Promise<Api[K][1]> {
    const i = ++this.n;
    return new Promise((ok, no) => { this.wait.set(i, [ok as (v: unknown) => void, no]); this.ws.send(JSON.stringify({ i, m, p })); });
  }
  async guest(name: string) { await this.open(); const r = await this.call('guest', { name, avatar: 1 }); this.me = r.me; this.token = r.token; return this; }
  move() {
    const x = this.snap!;
    if (x.phase === 'handEnd') return void this.call('ready', {}).catch(() => {});
    if (x.phase !== 'play' || x.turn !== x.me) return;
    const m = legalMoves({ rules: x.rules, board: x.board, mustOpen: x.mustOpen }, x.my);
    const a = m.length ? { a: 'play' as const, plays: m.at(-1)! } : canDraw(x.rules, x.bazar, false, !x.board.order.length) ? { a: 'draw' as const } : null;
    if (a) this.call('act', a).catch(() => {});
  }
  async until<T>(f: () => T | undefined | false | null, ms = 15000): Promise<T> {
    const t = Date.now();
    for (;;) { const v = f(); if (v) return v as T; if (Date.now() - t > ms) throw new Error('gözləmə vaxtı bitdi: ' + f); await new Promise((r) => setTimeout(r, 5)); }
  }
  push<T extends Push['t']>(t: T) { return this.got.findLast((p) => p.t === t) as Extract<Push, { t: T }> | undefined; }
}
const rules = (o: Partial<Rules> = {}): Rules => ({ ...DEFAULT_RULES, ...o });
let k = 0;
const two = async () => Promise.all([new Bot().guest('Aysel' + ++k), new Bot().guest('Rəşad' + k)]);

describe('Onlayn oyun', () => {
  it('iki oyunçu parollu masada oyunu sona qədər oynayır', async () => {
    const [a, b] = await two();
    await a.call('create', { rules: rules(), password: true });
    const code = (await a.until(() => a.push('wait')?.room)).code;
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect((await b.call('lobby', { game: 'telefon' })).some((r) => 'code' in r)).toBe(false);
    await b.call('join', { code: code.toLowerCase() });
    const over = await a.until(() => a.push('over')); await b.until(() => b.push('over'));
    expect(a.snap!.phase).toBe('gameEnd');
    // Giriş 500, sona qədər oynayan hər ikisinə 250 qayıdır
    for (const x of [a, b]) expect(x.push('me')!.me.silver).toBe(10000 - 500 + 250);
    expect(over.reward.delta + b.push('over')!.reward.delta).toBe(0);
    const h = await a.call('history', {});
    expect(h[0].scores).toEqual(a.snap!.scores);
    expect((await a.call('leaders', { game: 'telefon', period: 'week', kind: 'active' })).length).toBeGreaterThan(1);
    // Rəqibin daşları heç bir mesajda görünməməlidir (əl bitənə qədər)
    for (const r of a.raw) {
      const p = JSON.parse(r).p;
      if (p.t !== 'table') continue;
      if (p.snap.phase === 'play') { expect(p.snap.result).toBeNull(); expect(p.snap).not.toHaveProperty('hands'); }
      for (const e of p.evs) if (e.t === 'draw' && e.seat !== p.snap.me) expect(e.tiles).toBeUndefined();
      if (p.snap.mustOpen !== null) expect(p.snap.turn).toBe(p.snap.me);
    }
  }, 30000);

  it('sürətli oyun rəqibi tapır, qaydasız gediş rədd olunur', async () => {
    const [a, b] = await two(); a.auto = b.auto = false;
    await a.call('quick', { game: 'd101', mode: '2' }); await b.call('quick', { game: 'd101', mode: '2' });
    await a.until(() => a.snap); await b.until(() => b.snap);
    const cur = a.snap!.turn === a.snap!.me ? a : b, oth = cur === a ? b : a;
    await expect(oth.call('act', { a: 'play', plays: [{ tile: oth.snap!.my[0], end: 'O' }] })).rejects.toThrow('Növbə');
    const wrong = Array.from({ length: 28 }, (_, i) => i).find((t) => !cur.snap!.my.includes(t))!;
    await expect(cur.call('act', { a: 'play', plays: [{ tile: wrong, end: 'O' }] })).rejects.toThrow();
    await expect(cur.call('act', { a: 'play', plays: [{ tile: 99, end: 'O' }] })).rejects.toThrow('Daş');
    await expect(cur.call('act', { a: 'pass' })).rejects.toThrow();
    await a.call('leaveTable', {}); await b.call('leaveTable', {});
  });

  it('qırılan oyunçu qayıdıb eyni masada davam edir', async () => {
    const [a, b] = await two();
    await a.call('create', { rules: rules({ game: 'd101' }), password: true });
    await b.call('join', { code: a.push('wait')!.room!.code });
    await b.until(() => b.snap);
    b.ws.terminate();
    await a.until(() => a.snap?.seats.some((x) => x.away));
    const b2 = new Bot(); const r = await b2.open(b.token);
    expect(r.table).toBe(true); await b2.call('sync', {});
    await a.until(() => a.push('over')); await b2.until(() => b2.push('over'));
    expect(b2.push('me')!.me.silver).toBe(9750);
  }, 30000);

  it('masadan çıxan geri ödəniş almır, oyun botla bitir', async () => {
    const [a, b] = await two();
    await a.call('create', { rules: rules(), password: true });
    await b.call('join', { code: a.push('wait')!.room!.code });
    await b.until(() => b.snap); await b.call('leaveTable', {});
    await a.until(() => a.push('over'));
    expect((await b.call('profile', {})).silver).toBe(9500);
    expect((await b.call('history', {}))[0].won).toBe(false);
  }, 30000);

  it('2×2: bir oyunçu və üç bot; reytinq yazılmır', async () => {
    const a = await new Bot().guest('Tək');
    await a.call('create', { rules: rules({ mode: '2x2' }), password: false });
    await a.call('fillBots', {});
    const o = await a.until(() => a.push('over'));
    expect(o.reward.delta).toBe(0); expect(a.snap!.seats.length).toBe(4);
  }, 30000);

  it('səs siqnalı yalnız parollu masada və yalnız masadakılara gedir', async () => {
    const [a, b] = await two(); a.auto = b.auto = false;
    await a.call('create', { rules: rules(), password: true }); await b.call('join', { code: a.push('wait')!.room!.code });
    await b.until(() => b.snap);
    await a.call('voiceState', { on: true }); await a.call('voice', { to: b.snap!.me, data: { sdp: 'x' } });
    expect((await b.until(() => b.push('voice'))).data).toEqual({ sdp: 'x' });
    await a.call('say', { phrase: 0 }); await b.until(() => b.push('say'));
    await a.call('leaveTable', {}); await b.call('leaveTable', {});
    const [c, d] = await two(); c.auto = d.auto = false;
    await c.call('quick', { game: 'telefon', mode: '2' }); await d.call('quick', { game: 'telefon', mode: '2' });
    await d.until(() => d.snap);
    await expect(c.call('voice', { to: 1, data: {} })).rejects.toThrow('parollu');
    await c.call('leaveTable', {}); await d.call('leaveTable', {});
  });

  it('turnir: 8 yer botla dolur, çempion müəyyən olunur', async () => {
    const a = await new Bot().guest('Turnirçi');
    const t = (await a.call('tours', { game: 'd101' })).find((x) => x.status === 'open')!;
    await a.call('tourJoin', { id: t.id });
    await expect(a.call('quick', { game: 'telefon', mode: '2' })).rejects.toThrow('Turnir');
    const v = await a.until(() => { const x = a.push('tour'); return x?.tour.status === 'done' && x.tour; }, 30000);
    expect(v.rounds.map((r) => r.length)).toEqual([4, 2, 1]); expect(v.champion).toBeTruthy();
    expect(v.rounds.flat().every((m) => m.winner >= 0)).toBe(true);
    expect((await a.call('tours', { game: 'd101' })).some((x) => x.status === 'open')).toBe(true);
  }, 40000);
});

describe('Dostlar, mesaj, mağaza', () => {
  it('dostluq, şəxsi mesaj, blok', async () => {
    const [a, b] = await two();
    await expect(a.call('dm', { id: b.me.id, text: 'salam' })).rejects.toThrow('dostlara');
    expect(await a.call('friendAdd', { code: b.me.code })).toBe('sent');
    expect((await b.call('friends', {})).incoming[0].id).toBe(a.me.id);
    await b.call('friendAnswer', { id: a.me.id, ok: true });
    await a.call('dm', { id: b.me.id, text: '  <b>salam</b>\u202e ' });
    expect((await b.until(() => b.push('dm'))).msg.text).toBe('<b>salam</b>');
    expect((await b.call('friends', {})).friends[0]).toMatchObject({ unread: 1, online: true });
    await b.call('dms', { id: a.me.id }); expect((await b.call('friends', {})).friends[0].unread).toBe(0);
    await b.call('block', { id: a.me.id });
    await expect(a.call('dm', { id: b.me.id, text: 'yenə' })).rejects.toThrow();
    await expect(a.call('friendAdd', { code: b.me.code })).rejects.toThrow('tapılmadı');
  });
  it('dost axtarışı: ad (hərf fərqi olmadan) və kod, blok və özü görünmür', async () => {
    const [a, b, c] = await Promise.all([new Bot().guest('Axtaran'), new Bot().guest('Şəhriyar'), new Bot().guest('Şəhla')]);
    const find = async (q: string) => (await a.call('friendSearch', { q })).map((x) => x.name).sort();
    expect(await find('ŞƏH')).toEqual(['Şəhla', 'Şəhriyar'].sort()); expect(await find('sehri')).toEqual(['Şəhriyar']);
    const [hit] = await a.call('friendSearch', { q: b.me.code.toLowerCase() }); expect(hit).toMatchObject({ id: b.me.id, friend: 'none', online: true }); expect(JSON.stringify(hit)).not.toContain(b.me.code);
    expect(await find('axtaran')).toEqual([]); expect(await find('%%')).toEqual([]); expect(await find('__')).toEqual([]);
    await expect(a.call('friendSearch', { q: 'ş' })).rejects.toThrow('2 hərf');
    await a.call('friendAdd', { id: b.me.id }); expect((await a.call('friendSearch', { q: 'sehriyar' }))[0].friend).toBe('sent');
    await c.call('profile', { name: 'Yeniad' }); expect(await find('sehla')).toEqual([]); expect(await find('yeni')).toEqual(['Yeniad']);
    await c.call('block', { id: a.me.id }); expect(await find('yeni')).toEqual([]);
  });
  it('gümüş alışı, qızıl çatmayanda rədd, reklam vaxtından əvvəl alınmır', async () => {
    const a = await new Bot().guest('Alıcı');
    expect((await a.call('buySilver', { id: 's1' }))).toMatchObject({ gold: 10, silver: 15000 });
    await expect(a.call('buySilver', { id: 's3' })).rejects.toThrow('çatmır');
    const n = await a.call('adStart', {});
    await expect(a.call('adClaim', { nonce: n })).rejects.toThrow('izlənməyib');
    expect(await a.call('buyGold', { id: 'g1' })).toMatchObject({ gold: 60 });
  });
  it('hesab silinəndə sessiya və ad yox olur', async () => {
    const a = await new Bot().guest('Silinən');
    await a.call('deleteAccount', {});
    await expect(a.call('history', {})).rejects.toThrow('daxil olun');
    expect((await new Bot().open(a.token)).me).toBeNull();
  });
  it('həftəlik liqa: birinci yuxarı qalxır', async () => {
    const [a] = await two();
    const last = weekStart() - 7 * 864e5;
    s.db.run("INSERT INTO matches VALUES('lg','telefon','2',?,1,0,0,'[]','[]')", last + 1);
    s.db.run("INSERT INTO match_players VALUES('lg',?,'telefon',0,1,5,3,?)", a.me.id, last + 1);
    s.db.meta('week', String(last)); s.hub.rollWeek();
    expect(s.db.user(a.me.id)!.league).toBe(1);
    s.hub.rollWeek(); expect(s.db.user(a.me.id)!.league).toBe(1);
  });
});

describe('Təhlükəsizlik', () => {
  const url = (p: string) => `http://127.0.0.1:${port}${p}`;
  it('yad mənşədən WebSocket açılmır', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: 'https://evil.example' });
    await expect(new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); })).rejects.toThrow('403');
  });
  it('girişsiz sorğu, prototip adı və pozuq mesaj rədd olunur', async () => {
    const a = new Bot(); await a.open();
    await expect(a.call('history', {})).rejects.toThrow('daxil olun');
    for (const m of ['constructor', '__proto__', 'toString']) await expect(a.call(m as 'hello', {})).rejects.toThrow('Naməlum');
    a.ws.send('{{{'); a.ws.send('null'); a.ws.send('[1]');
    await expect(a.call('guest', { name: 'x', avatar: 0 })).rejects.toThrow('2 simvol');
    await expect(a.call('guest', { name: 5 as never, avatar: 0 })).rejects.toThrow();
    await expect(a.call('oauth', { provider: 'google', idToken: 'a.b.c', nonce: '' })).rejects.toThrow('qurulmayıb');
  });
  it('mesaj seli bağlantını kəsir', async () => {
    const a = await new Bot().guest('Sel');
    const closed = new Promise<number>((r) => a.ws.on('close', r));
    for (let i = 0; i < 4000; i++) a.ws.send(JSON.stringify({ i: 1000 + i, m: 'achievements', p: {} }));
    expect(await closed).toBe(4008);
  });
  it('qovluqdan kənar fayl verilmir', async () => {
    for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/assets/..%2f..%2f..%2fetc%2fpasswd']) expect((await fetch(url(p))).status).toBe(404);
  });
  it('admin: tokensiz 401, səhv parol limiti, ban işləyir', async () => {
    expect((await fetch(url('/admin/api/stats'))).status).toBe(401);
    const login = (password: string) => fetch(url('/admin/api/login'), { method: 'POST', body: JSON.stringify({ password }) });
    const { token } = await (await login('cox-gizli-parol')).json() as { token: string };
    const h = { authorization: 'Bearer ' + token };
    const a = await new Bot().guest('Qadağan');
    const closed = new Promise<number>((r) => a.ws.on('close', r));
    expect((await fetch(url('/admin/api/ban'), { method: 'POST', headers: h, body: JSON.stringify({ id: a.me.id, on: true }) })).status).toBe(200);
    expect(await closed).toBe(4003);
    await expect(new Bot().open(a.token)).rejects.toThrow('bloklanıb');
    for (const p of ['stats', 'users?q=Qada', 'reports', 'tables', 'matches', 'ledger', 'audit']) expect((await fetch(url('/admin/api/' + p), { headers: h })).status).toBe(200);
    for (let i = 0; i < 5; i++) await login('səhv');
    expect((await (await login('cox-gizli-parol')).json() as { error: string }).error).toContain('Çox cəhd');
  });
});

describe('Revanş, dəvət, elan', () => {
  const play = async (a: Bot, b: Bot) => {
    await a.call('create', { rules: { ...DEFAULT_RULES, game: 'd101', mode: '2' } as Rules, password: true });
    const w = await a.until(() => a.push('wait')?.room); await b.call('join', { code: w.code });
    return (await Promise.all([a, b].map((x) => x.until(() => x.push('over')))))[0];
  };
  it('hər iki tərəf razı olanda eyni rəqiblə yeni masa açılır və giriş bir dəfə tutulur', async () => {
    const [a, b] = await Promise.all([new Bot().guest('Revan'), new Bot().guest('Şahin')]);
    const o = await play(a, b); expect(o.rematch).toBe(2);
    a.got = []; b.got = []; a.auto = b.auto = false;
    await a.call('rematch', { id: o.id, ok: true });
    const r = await b.until(() => b.push('rematch')); expect(r.want).toEqual([a.me.id]);
    await expect(new Bot().guest('Yad').then((c) => c.call('rematch', { id: o.id, ok: true }))).rejects.toThrow('vaxtı bitib');
    await b.call('rematch', { id: o.id, ok: true });
    const t = await a.until(() => a.push('table'));
    expect(t.snap.id).not.toBe(o.id); expect(t.snap.seats.map((x) => x.uid).sort()).toEqual([a.me.id, b.me.id].sort()); expect(t.snap.voice).toBe(true);
    expect(s.db.user(a.me.id)!.silver).toBe(10000 - 500 + 250 - 500);
    await expect(a.call('rematch', { id: o.id, ok: true })).rejects.toThrow('vaxtı bitib');
  });
  it('rəqib getsə revanş ləğv olunur, pul tutulmur', async () => {
    const [a, b] = await Promise.all([new Bot().guest('Qalan'), new Bot().guest('Gedən')]);
    const o = await play(a, b); a.got = [];
    await a.call('rematch', { id: o.id, ok: true }); b.ws.close();
    const r = await a.until(() => { const x = a.push('rematch'); return x?.off ? x : null; }); expect(r.off).toBe('Gedən');
    expect(s.db.user(a.me.id)!.silver).toBe(9750);
  });
  it('eyni bağlantıda ikinci hesab açılanda birincisi onlayn qalmır', async () => {
    const a = await new Bot().guest('Birinci'), first = a.me.id;
    await a.call('guest', { name: 'İkinci', avatar: 0 });
    expect(s.hub.clients.has(first)).toBe(false);
  });
  it('elan onlayn olana dərhal, sonra girənə giriş cavabında çatır; statistika hesablanır', async () => {
    const a = await new Bot().guest('Dinləyən');
    s.hub.announce('Bu axşam turnir var', 2);
    expect((await a.until(() => a.push('news'))).news!.text).toBe('Bu axşam turnir var');
    const h = await new Bot().open() as Api['hello'][1]; expect(h.news!.text).toBe('Bu axşam turnir var');
    s.hub.endNews(); expect(s.db.news()).toBeNull();
    expect(() => s.hub.announce('', 2)).toThrow(); expect(() => s.hub.announce('x', 9999)).toThrow();
    const g = growth(s.db); expect(g.days).toHaveLength(30); expect(g.days[29].users).toBeGreaterThan(5); expect(g.days[29].active).toBeGreaterThan(5);
    // Dünən qeydiyyatdan keçib bu gün qayıdan oyunçu
    const day = dayOf(); s.db.run('UPDATE users SET created=created-2*86400000 WHERE id=?', a.me.id); s.db.run('INSERT OR IGNORE INTO activity VALUES(?,?)', a.me.id, day - 1);
    expect(growth(s.db).keep[0]).toEqual({ k: 1, of: 1, back: 1 });
  });
});

describe('Fırıldağa qarşı', () => {
  it('eyni iki hesab arasında gündəlik həddən sonra oyun reytinqə sayılmır', async () => {
    const [a, b] = await two();
    const now = Date.now(), add = (n: number) => { for (let i = 0; i < n; i++) { const id = `f${now}${Math.random()}`; s.db.run('INSERT INTO matches VALUES(?,?,?,?,?,?,?,?,?)', id, 'telefon', '2', now, 1, 0, 0, '[]', '[]'); for (const x of [a, b]) s.db.run('INSERT INTO match_players VALUES(?,?,?,?,?,?,?,?)', id, x.me.id, 'telefon', 0, 1, 0, 1, now); } };
    const ranked = async () => {
      for (const x of [a, b]) x.got = [];
      await a.call('create', { rules: rules({ game: 'd101' }), password: true });
      await b.call('join', { code: (await a.until(() => a.push('wait')?.room)).code });
      await Promise.all([a, b].map((x) => x.until(() => x.push('over'))));
      return a.snap!.ranked;
    };
    add(PAIR_DAILY - 1); expect(await ranked()).toBe(true);
    expect(await ranked()).toBe(false);
  });
  it('server qəfil dayananda giriş gümüşü bir dəfə qaytarılır', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qosa-t-')), db = new Db(join(dir, 'x.db')), u = db.createUser('Qalıq', 0);
    db.pay(u.id, 'silver', -500, 'entry:itən'); db.pay(u.id, 'silver', -500, 'entry:bitən');
    db.run('INSERT INTO matches VALUES(?,?,?,?,?,?,?,?,?)', 'bitən', 'telefon', '2', Date.now(), 1, 0, 0, '[]', '[]');
    const cfg = s.hub['o'];
    new Hub(db, cfg).stop(); expect(db.user(u.id)!.silver).toBe(9500);
    new Hub(db, cfg).stop(); expect(db.user(u.id)!.silver).toBe(9500);
    db.close(); rmSync(dir, { recursive: true });
  });
  it('gizli parolu çox hesabla təxmin etmək şəbəkə üzrə dayandırılır', async () => {
    const x = startServer({ port: 0, db: ':memory:', trustProxy: false, msgRate: 3000 }), p = await x.ready;
    const c = { uid: null as string | null, ip: '9.9.9.9', send() {}, close() {} };
    let no = '';
    for (let i = 0; i < 8 && !no.includes('tez-tez'); i++) { await x.hub.call(c, 'guest', { name: 'Yoxla' + i, avatar: 0 }); for (let k = 0; k < 9; k++) await x.hub.call(c, 'join', { code: 'AAAAA' }).catch((e: Error) => { no = e.message; }); }
    expect(no).toContain('tez-tez'); expect(p).toBeGreaterThan(0); await x.stop();
  });
  it('qısa admin parolu paneli söndürür', async () => {
    const x = startServer({ port: 0, db: ':memory:', adminPassword: '1234' }), p = await x.ready;
    const r = await fetch(`http://127.0.0.1:${p}/admin/api/login`, { method: 'POST', body: '{"password":"1234"}' });
    expect(r.status).toBe(400); expect((await r.json() as { error: string }).error).toContain('söndürülüb'); await x.stop();
  });
});
