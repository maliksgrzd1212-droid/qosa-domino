// İki telefon ekranı real serverdə bir-biri ilə oynayır.  npm run build && npm run e2e
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const PORT = 3987, URL = `http://localhost:${PORT}/`, dir = mkdtempSync(join(tmpdir(), 'qosa-')), out = process.env.SHOTS, MAX = Number(process.env.PLAY_MS ?? 45000);
if (out) mkdirSync(out, { recursive: true });
const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'dist/server.mjs'], { env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'e2e.db') }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => srv.stdout.once('data', ok));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const ok = (s) => console.log('  ✓ ' + s);
async function phone(name, wait = false) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: Number(process.env.DPR ?? 1), permissions: ['microphone'] });
  // Bağlantını testdə yoxlaya bilmək üçün brauzerin öz sinfi izlənir, tətbiqin kodu dəyişmir
  await ctx.addInitScript(() => { window.pcs = []; const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.pcs.push(this); } }; });
  const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  if (!wait) await enter(p, URL, name, '.home');
  return p;
}
async function enter(p, url, name, sel) { await p.goto(url); await p.fill('#nm', name); await p.click('.enter .btn.tile'); await p.waitForSelector(sel); }
const shot = (p, n) => (out ? p.screenshot({ path: join(out, n + '.png') }) : null);
const scores = (p) => p.locator('.score .pt').evaluateAll((l) => l.map((x) => x.dataset.score));
const stat = { tap: 0, place: 0, draw: 0, miss: 0 };
async function turn(p) {
  if (!(await p.locator('.turn.go').count())) return false;
  if (await p.locator('.bazar.hot').count() && !(await p.locator('.dom.ok').count())) { const n = await p.locator('.dom').count(); // düymə yırğalanır, ona görə barmaq kimi birbaşa nöqtəyə toxunuruq
    const r = await p.locator('.bazar.hot').boundingBox({ timeout: 800 }).catch(() => null); if (!r) return false;
    await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    const done = await p.waitForFunction((k) => document.querySelectorAll('.dom').length > k || !document.querySelector('.bazar.hot'), n, { timeout: 2500 }).then(() => true, () => false);
    if (done) stat.draw++; else stat.miss++;
    return true;
  }
  const d = p.locator('.dom.ok').first(); if (!(await d.count())) return false;
  await d.tap({ timeout: 1500 }).catch(() => {}); stat.tap++;
  if (await p.locator('.dom.sel').count()) {
    await p.waitForFunction(() => document.querySelector('.table > canvas')?.dataset.choices, null, { timeout: 2500 }).catch(() => {});
    const c = JSON.parse(await p.evaluate(() => document.querySelector('.table > canvas')?.dataset.choices ?? '[]'));
    if (c.length) { await p.touchscreen.tap(c[0].x, c[0].y); stat.place++; } else await d.tap({ timeout: 1000 }).catch(() => {});
  }
  return true;
}
try {
  const [a, b] = await Promise.all([phone('Rəşad'), phone('Aysel', true)]);
  await a.click('.tabs .mid'); await a.click('text=Oyun yarat'); await a.click('.foot .btn.tile'); await a.waitForSelector('.pw strong');
  const code = (await a.locator('.pw strong span').allInnerTexts()).join(''); assert.match(code, /^[A-Z0-9]{5}$/);
  await shot(a, '1-gozleme');
  // Dost linkə toxunur: hələ hesabı yoxdur, adını yazıb birbaşa masaya düşməlidir
  await b.goto(`${URL}?m=${code}`); await b.waitForSelector('.called'); await shot(b, '1-link'); assert.ok(!b.url().includes('m='), 'parol ünvanda qaldı');
  await b.fill('#nm', 'Aysel'); await b.click('.enter .btn.tile');
  await Promise.all([a.waitForSelector('.table'), b.waitForSelector('.table')]);
  ok(`dost ${code} linki ilə birbaşa masaya oturdu`);
  assert.equal(await a.locator('.plate .who b').innerText(), 'Aysel'); assert.equal(await b.locator('.plate .who b').innerText(), 'Rəşad');

  await a.click('[aria-label="Səsli danışığa qoşul"]'); await b.click('[aria-label="Səsli danışığa qoşul"]');
  await Promise.all([a, b].map((p) => p.waitForFunction(() => window.pcs.some((c) => c.connectionState === 'connected'))));
  await a.waitForTimeout(1200);
  const got = await Promise.all([a, b].map((p) => p.evaluate(async () => { let n = 0; for (const c of window.pcs) (await c.getStats()).forEach((r) => { if (r.type === 'inbound-rtp') n += r.bytesReceived; }); return n; })));
  assert.ok(got[0] > 500 && got[1] > 500, 'səs baytları: ' + got); ok(`səs iki tərəfə gedir (${got.join(' və ')} bayt)`);

  await a.click('[aria-label="İfadə göndər"]'); await a.locator('.phr button').first().click(); await b.waitForSelector('.plate .bub'); ok('masada ifadə qarşı tərəfə çatdı');

  let moves = 0, re = false, hands = 0; const t0 = Date.now();
  while (Date.now() - t0 < MAX && !(await a.locator('.result.end').count())) {
    const r = await Promise.all([a, b].map((p) => p.locator('.result:not(.end) .btn.tile:not([disabled])').count()));
    if (r[0] && r[1]) {
      hands++; const [x, y] = [await scores(a), await scores(b)]; assert.deepEqual(x, y.slice().reverse(), 'hesab iki telefonda fərqlidir');
      if (hands === 1) { await shot(a, '4-el-sonu'); ok(`əl bitdi, hesab iki telefonda eynidir: ${x.join(' : ')}`); }
      await Promise.all([a, b].map((p) => p.locator('.result .btn.tile').tap().catch(() => {}))); await a.waitForTimeout(400); continue;
    }
    if (await turn(a) || await turn(b)) moves++;
    if (moves === 7) { await shot(a, '2-masa'); await shot(b, '3-masa-reqib'); }
    if (moves >= 9 && !re) {
      re = true; const n = await b.locator('.dom').count(); await b.reload(); await b.waitForSelector('.table .dom'); await b.waitForTimeout(500);
      assert.ok(Math.abs(await b.locator('.dom').count() - n) <= 1); ok('səhifə bağlanıb-açıldı, oyunçu öz masasına qayıtdı');
    }
    await a.waitForTimeout(120);
  }
  assert.ok(re && hands >= 1, `gediş ${moves}, əl ${hands}`);
  ok(`${moves} gediş, ${hands} əl oynanıldı (daşa toxunma ${stat.tap}, masada yer seçmə ${stat.place}, bazar ${stat.draw}, cavabsız ${stat.miss})`);
  if (await a.locator('.result.end').count()) { await a.waitForTimeout(400); await shot(a, '5-oyun-sonu'); ok('oyun sona qədər oynanıldı');
    await b.waitForSelector('.result.end'); await a.click('.result .btn.tile.wide'); await b.waitForSelector('text=revanş istəyir'); await b.waitForTimeout(300); await shot(b, '6-revans');
    await b.click('.result .btn.tile.wide'); await Promise.all([a, b].map((p) => p.waitForSelector('.result', { state: 'detached' }))); await a.waitForSelector('.dom');
    assert.deepEqual(await scores(a), ['0', '0']); assert.equal(await a.locator('.plate .who b').innerText(), 'Aysel'); ok('revanş: eyni rəqiblə yeni oyun başladı');
  }
  assert.equal(stat.miss, 0, 'bazar düyməsi cavab vermədi'); assert.deepEqual(errors, []); ok('brauzer xətası yoxdur');
} catch (e) { console.error(e, errors); process.exitCode = 1; for (const [i, c] of browser.contexts().entries()) await shot(c.pages()[0], 'xeta-' + i)?.catch(() => {}); }
finally { await browser.close(); srv.kill(); rmSync(dir, { recursive: true, force: true }); }
