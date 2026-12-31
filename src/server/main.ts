import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, normalize, resolve, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Config } from '../shared/proto.ts';
import { dayOf, Db, sha, type UserRow } from './db.ts';
import { Err, Hub, IllegalMove, type Client, type HubOpts } from './hub.ts';

const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export interface ServerOpts { port: number; db: string; webDir?: string; adminPassword?: string; origins?: string[]; trustProxy?: boolean; hub?: Partial<HubOpts>; /** Bir bağlantıdan saniyədə mesaj */ msgRate?: number }

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon' };
/** Capacitor tətbiqinin öz mənşələri */
const APP_ORIGINS = ['https://localhost', 'http://localhost', 'capacitor://localhost'];

/** Son 30 günün qeydiyyatı, aktivliyi, oyunları və həftəlik qrupların geri qayıtması */
export function growth(db: Db, today = dayOf()) {
  const from = today - 29, at = from * 864e5 - 144e5;
  const m = (sql: string, p: number) => new Map(db.all<{ d: number; n: number }>(sql, p).map((r) => [r.d, r.n]));
  const reg = m('SELECT (created+14400000)/86400000 d,count(*) n FROM users WHERE created>=? GROUP BY d', at);
  const act = m('SELECT day d,count(*) n FROM activity WHERE day>=? GROUP BY d', from);
  const mat = m('SELECT (at+14400000)/86400000 d,count(*) n FROM matches WHERE at>=? GROUP BY d', at);
  const days = Array.from({ length: 30 }, (_, i) => ({ d: from + i, users: reg.get(from + i) ?? 0, active: act.get(from + i) ?? 0, matches: mat.get(from + i) ?? 0 }));
  // Qrup: eyni gün qeydiyyatdan keçənlər. Yalnız həmin günü artıq bitmiş qruplar sayılır
  const keep = [1, 3, 7, 14].map((k) => {
    const r = db.get<{ n: number; b: number }>('SELECT count(*) n,coalesce(sum(EXISTS(SELECT 1 FROM activity a WHERE a.uid=u.id AND a.day=(u.created+14400000)/86400000+?)),0) b FROM users u WHERE (u.created+14400000)/86400000 BETWEEN ? AND ?', k, today - 60, today - k - 1)!;
    return { k, of: r.n, back: r.b };
  });
  return { days, keep };
}

export function startServer(o: ServerOpts) {
  const env = process.env;
  const config: Config = {
    googleClientId: env.GOOGLE_CLIENT_ID || null, appleClientId: env.APPLE_CLIENT_ID || null,
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...(env.TURN_URL ? [{ urls: list(env.TURN_URL), username: env.TURN_USER, credential: env.TURN_PASSWORD }] : [])],
    demoPurchases: env.DEMO_PURCHASES === '1', version: '0.1.0',
  };
  const db = new Db(o.db);
  const hub = new Hub(db, { config, googleAud: [...list(env.GOOGLE_CLIENT_ID), ...list(env.GOOGLE_NATIVE_IDS)], appleAud: [...list(env.APPLE_CLIENT_ID), ...list(env.APPLE_NATIVE_IDS)], ...o.hub });
  const web = resolve(o.webDir ?? 'dist/web');
  // Eyni kompüterdəki tunel (cloudflared) 127.0.0.1-dən gəlir: orada da başlığa inanmaq olar. Şəbəkədən birbaşa gələn başlığı saxtalaşdıra bilər, ona inanmırıq.
  const loop = (a?: string) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  const ipOf = (r: IncomingMessage) => (o.trustProxy || loop(r.socket.remoteAddress) ? String(r.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim().slice(0, 45) : '') || r.socket.remoteAddress || '?';

  const headers = (res: ServerResponse, page: boolean) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    if (page) res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self' data:; connect-src 'self' ws: wss: https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  };

  const file = (res: ServerResponse, path: string, req: IncomingMessage) => {
    const st = statSync(path), ext = extname(path);
    headers(res, ext === '.html');
    if (String(req.headers['x-forwarded-proto'] ?? '') === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Type', MIME[ext] ?? 'application/octet-stream');
    res.setHeader('Content-Length', st.size);
    res.setHeader('Cache-Control', path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (req.method === 'HEAD') return void res.end();
    createReadStream(path).on('error', () => res.destroy()).pipe(res);
  };

  /* ---------- Admin ---------- */
  const salt = randomBytes(16);
  // Qısa parolla panel ümumiyyətlə açılmır
  if (o.adminPassword && o.adminPassword.length < 10) { console.error('ADMIN_PASSWORD ən azı 10 simvol olmalıdır. Admin panel söndürüldü'); o.adminPassword = undefined; }
  const hash = o.adminPassword ? scryptSync(o.adminPassword, salt, 32) : null;
  const admins = new Map<string, number>();
  const tries = new Map<string, number[]>();
  const body = (req: IncomingMessage) => new Promise<Record<string, unknown>>((ok, no) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 10000) { no(new Err('Sorğu böyükdür')); req.destroy(); } });
    req.on('end', () => { try { const v = JSON.parse(s || '{}'); ok(v && typeof v === 'object' ? v : {}); } catch { no(new Err('JSON səhvdir')); } });
    req.on('error', no);
  });
  const audit = (ip: string, action: string, target: string | null, detail = '') => db.run('INSERT INTO audit(action,target,detail,ip,at) VALUES(?,?,?,?,?)', action, target, detail, ip, Date.now());

  async function admin(req: IncomingMessage, path: string, q: URLSearchParams): Promise<unknown> {
    const ip = ipOf(req);
    if (!hash) throw new Err('Admin panel söndürülüb: ADMIN_PASSWORD qurulmayıb');
    if (req.method === 'POST' && path === 'login') {
      const now = Date.now(), l = (tries.get(ip) ?? []).filter((t) => now - t < 900e3);
      // Çox şəbəkədən gələn cəhdlər scrypt ilə serveri yormasın
      const all = (tries.get('*') ?? []).filter((t) => now - t < 60e3);
      if (all.length >= 30) throw new Err('Çox cəhd. Bir dəqiqə sonra yoxlayın');
      all.push(now); tries.set('*', all);
      if (l.length >= 5) throw new Err('Çox cəhd. 15 dəqiqə sonra yoxlayın');
      l.push(now); tries.set(ip, l);
      const p = (await body(req)).password;
      if (typeof p !== 'string' || p.length > 200 || !timingSafeEqual(scryptSync(p, salt, 32), hash)) { audit(ip, 'login-fail', null); throw new Err('Parol səhvdir'); }
      tries.delete(ip);
      const token = randomBytes(32).toString('base64url');
      admins.set(sha(token), now + 8 * 3600e3); audit(ip, 'login', null);
      return { token };
    }
    const key = sha((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if ((admins.get(key) ?? 0) < Date.now()) { admins.delete(key); const e = new Err('Giriş tələb olunur'); (e as Err & { code?: number }).code = 401; throw e; }
    const day = Date.now() - 864e5;
    const n = (sql: string, ...p: number[]) => db.get<{ n: number }>(sql, ...p)!.n;
    if (req.method === 'GET') switch (path) {
      case 'stats': return {
        ...hub.stats(), users: n('SELECT count(*) n FROM users'), new24: n('SELECT count(*) n FROM users WHERE created>?', day), active24: n('SELECT count(*) n FROM users WHERE seen>?', day),
        matches: n('SELECT count(*) n FROM matches'), matches24: n('SELECT count(*) n FROM matches WHERE at>?', day), reports: n('SELECT count(*) n FROM reports WHERE done=0'),
        ...growth(db),
      };
      case 'users': {
        const s = (q.get('q') ?? '').slice(0, 40);
        return db.all("SELECT id,name,code,silver,gold,xp,league,cups,created,seen,banned FROM users WHERE ?='' OR name LIKE '%'||?||'%' OR code=upper(?) OR id=? ORDER BY seen DESC LIMIT 100", s, s, s, s).map((u) => ({ ...(u as UserRow), online: hub.clients.has((u as UserRow).id) }));
      }
      case 'reports': return db.all('SELECT r.id,r.reason,r.at,r.done,r.dst,u.name dstName,s.name srcName FROM reports r JOIN users u ON u.id=r.dst LEFT JOIN users s ON s.id=r.src ORDER BY r.done,r.id DESC LIMIT 100');
      case 'tables': return [...hub.live.values()].map((l) => ({ id: l.table.id, game: l.table.rules.game, mode: l.table.rules.mode, hand: l.table.state.hand, scores: l.table.state.scores, players: l.table.seats.map((s) => s.name), private: l.private, tour: !!l.tour }));
      case 'matches': return db.all('SELECT * FROM matches ORDER BY at DESC LIMIT 100');
      case 'ledger': return db.all('SELECT l.*,u.name FROM ledger l JOIN users u ON u.id=l.uid ORDER BY l.id DESC LIMIT 200');
      case 'news': return db.all('SELECT * FROM news ORDER BY id DESC LIMIT 30');
      case 'audit': return db.all('SELECT * FROM audit ORDER BY id DESC LIMIT 200');
    }
    if (req.method === 'POST') {
      const b = await body(req), id = String(b.id ?? '');
      if (path === 'logout') { admins.delete(key); audit(ip, 'logout', null); return true; }
      if (path === 'announce') { const n = hub.announce(b.text, b.hours); audit(ip, 'announce', null, String(b.text).slice(0, 160)); return { online: n }; }
      if (path === 'announce-end') { hub.endNews(); audit(ip, 'announce-end', null); return true; }
      if (path === 'ban') {
        if (!db.user(id)) throw new Err('Oyunçu tapılmadı');
        db.run('UPDATE users SET banned=? WHERE id=?', b.on === true ? 1 : 0, id);
        if (b.on === true) hub.kick(id);
        audit(ip, b.on === true ? 'ban' : 'unban', id); return true;
      }
      if (path === 'balance') {
        const cur = b.cur === 'gold' ? 'gold' : 'silver', d = b.delta;
        if (!Number.isInteger(d) || Math.abs(d as number) > 1e7) throw new Err('Məbləğ səhvdir');
        if (!db.user(id) || !db.pay(id, cur, d as number, 'admin')) throw new Err('Balans dəyişmədi');
        audit(ip, 'balance', id, `${cur} ${d}`); hub.pushMe(id); return true;
      }
      if (path === 'report-done') { db.run('UPDATE reports SET done=1 WHERE id=?', Number(b.id) || 0); audit(ip, 'report-done', id); return true; }
    }
    throw new Err('Tapılmadı');
  }

  /** «//» kimi ünvan new URL-i partladır, sorğu isə cavabsız asılı qalır */
  const urlOf = (r: IncomingMessage) => { try { return new URL(r.url ?? '/', 'http://x'); } catch { return null; } };
  const http = createServer((req, res) => {
    const url = urlOf(req);
    if (!url) { res.statusCode = 400; return void res.end(); }
    if (url.pathname === '/health') { res.setHeader('Content-Type', 'application/json'); return void res.end('{"ok":true}'); }
    if (url.pathname.startsWith('/admin/api/')) {
      headers(res, false); res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
      admin(req, url.pathname.slice(11), url.searchParams).then((r) => res.end(JSON.stringify(r)), (e) => {
        res.statusCode = (e as { code?: number }).code ?? (e instanceof Err ? 400 : 500);
        if (!(e instanceof Err)) console.error(e);
        res.end(JSON.stringify({ error: e instanceof Err ? e.message : 'Server xətası' }));
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return void res.end(); }
    let p: string;
    try { p = normalize(decodeURIComponent(url.pathname)); } catch { res.statusCode = 400; return void res.end(); }
    if (p.includes('\0')) { res.statusCode = 400; return void res.end(); }
    const pages: Record<string, string> = { '/': 'index.html', '/admin': 'admin.html', '/sayt': 'sayt.html', '/mexfilik': 'mexfilik.html' };
    const f = resolve(web, '.' + sep + (pages[p.replace(/\/$/, '') || '/'] ?? p));
    if (f.startsWith(web + sep) && existsSync(f) && statSync(f).isFile()) return file(res, f, req);
    res.statusCode = 404; res.end('Tapılmadı');
  });

  /* ---------- WebSocket ---------- */
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
  const perIp = new Map<string, number>();
  http.on('upgrade', (req, sock, head) => {
    sock.on('error', () => sock.destroy());
    const no = (c: string) => { sock.write(`HTTP/1.1 ${c}\r\nConnection: close\r\n\r\n`); sock.destroy(); };
    if (urlOf(req)?.pathname !== '/ws') return no('404 Not Found');
    const or = req.headers.origin;
    if (or) {
      let same = false;
      try { same = new URL(or).host === req.headers.host; } catch { /* yad mənşə */ }
      if (!same && !APP_ORIGINS.includes(or) && !(o.origins ?? []).includes(or)) return no('403 Forbidden');
    }
    if ((perIp.get(ipOf(req)) ?? 0) >= 40) return no('429 Too Many Requests');
    wss.handleUpgrade(req, sock, head, (ws) => connect(ws, req));
  });

  const alive = new WeakMap<WebSocket, boolean>();
  function connect(ws: WebSocket, req: IncomingMessage) {
    const ip = ipOf(req);
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    const c: Client = { uid: null, ip, send: (p) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ p })); }, close: (code) => ws.close(code) };
    const rate = o.msgRate ?? 15, burst = Math.max(40, rate);
    let tokens = burst, last = Date.now();
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    ws.on('error', () => ws.terminate());
    ws.on('message', async (raw, bin) => {
      const now = Date.now();
      tokens = Math.min(burst, tokens + ((now - last) / 1000) * rate); last = now;
      if (--tokens < 0) return ws.close(4008);
      let i: unknown;
      try {
        if (bin) throw new Err('Format səhvdir');
        const m = JSON.parse(String(raw)) as { i?: unknown; m?: unknown; p?: unknown } | null;
        i = m?.i;
        if (!m || typeof i !== 'number' || typeof m.m !== 'string' || (m.p != null && typeof m.p !== 'object')) throw new Err('Format səhvdir');
        const r = await hub.call(c, m.m, m.p);
        ws.send(JSON.stringify({ i, r }));
      } catch (e) {
        const known = e instanceof Err || e instanceof IllegalMove;
        if (!known && !(e instanceof SyntaxError)) console.error(e);
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ i: typeof i === 'number' ? i : null, e: known ? (e as Error).message : 'Server xətası' }));
      }
    });
    ws.on('close', () => {
      const n = (perIp.get(ip) ?? 1) - 1;
      if (n > 0) perIp.set(ip, n); else perIp.delete(ip);
      hub.disconnect(c);
    });
  }
  const beat = setInterval(() => { for (const ws of wss.clients) { if (!alive.get(ws)) { ws.terminate(); continue; } alive.set(ws, false); ws.ping(); } }, 10e3);

  const ready = new Promise<number>((ok) => http.listen(o.port, '0.0.0.0', () => ok((http.address() as { port: number }).port)));
  const stop = () => new Promise<void>((ok) => {
    clearInterval(beat); hub.stop();
    for (const ws of wss.clients) ws.terminate();
    http.closeAllConnections();
    http.close(() => { setTimeout(() => { db.close(); ok(); }, 50); });
  });
  return { ready, stop, hub, db };
}

if (process.argv[1] && /(main\.ts|server\.mjs)$/.test(process.argv[1])) {
  if (existsSync('.env')) for (const l of readFileSync('.env', 'utf8').split('\n')) { const m = /^([A-Z_]+)=(.*)$/.exec(l.trim()); if (m) process.env[m[1]] ??= m[2]; }
  const env = process.env;
  const s = startServer({ port: Number(env.PORT ?? 3000), db: env.DB_PATH ?? 'data/qosa.db', adminPassword: env.ADMIN_PASSWORD, origins: list(env.ALLOWED_ORIGINS), trustProxy: env.TRUST_PROXY === '1' });
  s.ready.then((port) => {
    console.log(`Qoşa serveri işləyir:\n  Bu kompüterdə:  http://localhost:${port}`);
    for (const a of Object.values(networkInterfaces()).flat()) if (a?.family === 'IPv4' && !a.internal) console.log(`  Eyni Wi-Fi-da:   http://${a.address}:${port}`);
    if (!env.ADMIN_PASSWORD) console.log('  Admin panel söndürülüb (ADMIN_PASSWORD qurulmayıb)');
  });
  // Bir masadakı gözlənilməz səhv bütün oyunları dayandırmasın
  process.on('uncaughtException', (e) => console.error('Gözlənilməz səhv', e));
  process.on('unhandledRejection', (e) => console.error('Gözlənilməz səhv', e));
  for (const g of ['SIGINT', 'SIGTERM'] as const) process.on(g, () => { s.stop().then(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
}
