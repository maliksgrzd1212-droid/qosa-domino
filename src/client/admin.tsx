import '@fontsource-variable/kufam';
import '@fontsource-variable/onest';
import './admin.css';
import React, { useEffect, useState, type ReactNode } from 'react';
import { nth } from '../shared/az.ts';
import { createRoot } from 'react-dom/client';

type R = Record<string, any>;
let token = sessionStorage.getItem('qosa.admin') ?? '', out = () => {};
async function call(path: string, body?: object): Promise<any> {
  const r = await fetch('./admin/api/' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) });
  const j = await r.json(); if (r.status === 401) out(); if (!r.ok) throw new Error(j.error); return j;
}
const p2 = (n: number) => String(n).padStart(2, '0');
const t = (n: number) => { const d = new Date(n); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const TABS = { stats: 'İcmal', users: 'Oyunçular', reports: 'Şikayətlər', tables: 'Canlı masalar', news: 'Elanlar', matches: 'Oyunlar', ledger: 'Balans jurnalı', audit: 'Admin jurnalı' };
type Tab = keyof typeof TABS;
const T = ({ h, rows, r }: { h: string[]; rows: R[]; r: (x: R) => ReactNode }) => rows.length ? <div className="wrap"><table><thead><tr>{h.map((x) => <th key={x}>{x}</th>)}</tr></thead><tbody>{rows.map((x, i) => <tr key={x.id ?? i}>{r(x)}</tr>)}</tbody></table></div> : <p>Hələ qeyd yoxdur.</p>;

function Panel({ tab }: { tab: Tab }) {
  const [d, setD] = useState<any>(null), [err, setErr] = useState(''), [q, setQ] = useState('');
  const load = () => call(tab + (tab === 'users' && q ? '?q=' + encodeURIComponent(q) : '')).then((x) => { setD(x); setErr(''); }, (e: Error) => setErr(e.message));
  useEffect(() => { void load(); if (tab !== 'stats' && tab !== 'tables') return; const h = setInterval(load, 5000); return () => clearInterval(h); }, []);
  const go = async (p: string, b: object) => { try { await call(p, b); await load(); } catch (e) { setErr((e as Error).message); } };
  const pay = (u: R) => { const s = prompt(`${u.name}: gümüş dəyişikliyi (məsələn 5000 və ya -200)`); if (s && Number.isInteger(+s) && +s) void go('balance', { id: u.id, cur: 'silver', delta: +s }); };
  const ban = (u: R) => { if (confirm(u.banned ? `${u.name} üçün blok götürülsün?` : `${u.name} oyundan bloklansın?`)) void go('ban', { id: u.id, on: !u.banned }); };
  let b: ReactNode = <p>Yüklənir</p>;
  if (d) switch (tab) {
    case 'stats':
      b = <><dl className="st">{[['İndi oyunda', d.online], ['Canlı masa', d.tables], ['Oyunçu', d.users], ['Yeni, 24 saat', d.new24], ['Aktiv, 24 saat', d.active24], ['Oyun', d.matches], ['Oyun, 24 saat', d.matches24], ['Açıq şikayət', d.reports]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{num(v ?? 0)}</dd></div>)}</dl><Growth days={d.days} keep={d.keep} /></>; break;
    case 'users': b = <><form onSubmit={(e) => { e.preventDefault(); void load(); }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ad və ya kod" aria-label="Axtarış" /><button className="p">Axtar</button></form><T h={['Ad', 'Kod', 'Gümüş', 'Qızıl', 'Səviyyə xalı', 'Son giriş', '']} rows={d} r={(u) => <><td>{u.name}{u.banned ? ' (bloklanıb)' : ''}</td><td>{u.code}</td><td className="n">{u.silver}</td><td className="n">{u.gold}</td><td className="n">{u.xp}</td><td>{u.online ? <span className="on">oyundadır</span> : t(u.seen)}</td><td><button onClick={() => pay(u)}>Gümüş</button><button className={u.banned ? '' : 'd'} onClick={() => ban(u)}>{u.banned ? 'Bloku götür' : 'Blokla'}</button></td></>} /></>; break;
    case 'news': b = <NewsPanel rows={d} go={go} />; break;
    case 'reports': b = <T h={['Vaxt', 'Kimdən', 'Kimə', 'Səbəb', '']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.srcName ?? 'silinib'}</td><td>{x.dstName}</td><td className="wr">{x.reason}</td><td>{x.done ? 'baxılıb' : <><button className="p" onClick={() => go('report-done', { id: x.id })}>Baxıldı</button><button className="d" onClick={() => ban({ id: x.dst, name: x.dstName })}>Blokla</button></>}</td></>} />; break;
    case 'tables': b = <T h={['Oyun', 'Rejim', 'Əl', 'Hesab', 'Oyunçular', 'Növ']} rows={d} r={(x) => <><td>{x.game === 'telefon' ? '365' : '101'}</td><td>{x.mode}</td><td>{x.hand}</td><td className="n">{x.scores.join(' : ')}</td><td>{x.players.join(', ')}</td><td>{x.tour ? 'turnir' : x.private ? 'parollu' : 'açıq'}</td></>} />; break;
    case 'matches': b = <T h={['Vaxt', 'Oyun', 'Rejim', 'Məlumat']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.game === 'telefon' ? '365' : '101'}</td><td>{x.mode}</td><td className="wr">{matchText(x)}</td></>} />; break;
    case 'ledger': b = <T h={['Vaxt', 'Oyunçu', 'Valyuta', 'Dəyişiklik', 'Səbəb']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.name}</td><td>{x.cur === 'gold' ? 'qızıl' : 'gümüş'}</td><td className="n">{x.delta > 0 ? '+' : ''}{x.delta}</td><td>{x.reason}</td></>} />; break;
    case 'audit': b = <T h={['Vaxt', 'Əməl', 'Hədəf', 'Ətraflı', 'IP']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.action}</td><td>{x.target}</td><td>{x.detail}</td><td>{x.ip}</td></>} />;
  }
  return <main><h1>{TABS[tab]}</h1>{err && <p className="err" role="alert">{err}</p>}{b}</main>;
}
const num = (n: number) => n.toLocaleString('de-DE');
const dm = (d: number) => { const x = new Date(d * 864e5); return `${x.getUTCDate()} ${['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek'][x.getUTCMonth()]}`; };
type Day = { d: number; users: number; active: number; matches: number };
const SERIES = [['users', 'Yeni oyunçular'], ['active', 'Aktiv oyunçular'], ['matches', 'Oyunlar']] as const;

/** Ox üçün yuvarlaq maksimum */
const nice = (m: number) => { if (m <= 4) return 4; const p = 10 ** Math.floor(Math.log10(m)); return [1, 2, 4, 5, 10].map((k) => k * p).find((x) => x >= m)!; };
function Columns({ days, k, title, at, setAt }: { days: Day[]; k: (typeof SERIES)[number][0]; title: string; at: number | null; setAt: (i: number | null) => void }) {
  const W = 560, H = 170, L = 50, B = 24, T = 10, top = nice(Math.max(...days.map((x) => x[k]))), step = (W - L) / days.length, w = step - 2, y = (v: number) => T + (H - T - B) * (1 - v / top);
  const sum = days.reduce((a, x) => a + x[k], 0), i = at ?? days.length - 1, x = days[i];
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), q = Math.floor((((e.clientX - r.left) / r.width) * W - L) / step); setAt(q >= 0 && q < days.length ? q : null); };
  return <figure><figcaption><b>{title}</b><span>{k === 'active' ? `gündə orta ${num(Math.round(sum / days.length))}` : `30 gündə ${num(sum)}`}</span></figcaption>
    <div className="plot"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, son 30 gün. Dəqiq rəqəmlər cədvəldədir.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
      {[0, top / 2, top].map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} className={v ? 'grid' : 'axis'} /><text x={L - 7} y={y(v) + 4} textAnchor="end">{num(v)}</text></g>)}
      {days.map((q, n) => { const X = L + n * step + 1, h = H - B - y(q[k]), c = Math.min(4, h, w / 2); return <g key={q.d}>{at === n && <rect x={X - 1} y={T} width={step} height={H - T - B} className="cross" />}{h > 0 && <path className={at === null || at === n ? 'bar' : 'bar off'} d={`M${X} ${H - B}V${H - B - h + c}q0-${c} ${c}-${c}h${w - 2 * c}q${c} 0 ${c} ${c}V${H - B}z`} />}</g>; })}
      {days.map((q, n) => (n % 7 === 1 ? <text key={q.d} x={n > days.length - 3 ? W : L + n * step + step / 2} y={H - 7} textAnchor={n > days.length - 3 ? 'end' : 'middle'}>{dm(q.d)}</text> : null))}
    </svg>{at !== null && <div className="tip" style={{ left: `${((L + (at + 0.5) * step) / W) * 100}%`, transform: `translateX(${at > days.length * 0.7 ? '-100%' : at < days.length * 0.15 ? '0' : '-50%'})` }}><b>{num(x[k])}</b> {dm(x.d)}</div>}</div></figure>;
}
function Growth({ days, keep }: { days: Day[]; keep: { k: number; of: number; back: number }[] }) {
  const [at, setAt] = useState<number | null>(null), [tbl, setTbl] = useState(false);
  return <section className="growth"><header className="gh"><h2>Son 30 gün</h2><button onClick={() => setTbl(!tbl)}>{tbl ? 'Qrafik' : 'Cədvəl'}</button></header>
    {tbl ? <T h={['Gün', ...SERIES.map((x) => x[1])]} rows={days.slice().reverse().map((x) => ({ ...x, id: x.d }))} r={(x) => <><td>{dm(x.d)}</td>{SERIES.map(([k]) => <td className="n" key={k}>{num(x[k])}</td>)}</>} />
      : <div className="charts">{SERIES.map(([k, title]) => <Columns key={k} days={days} k={k} title={title} at={at} setAt={setAt} />)}
        <figure><figcaption><b>Geri qayıdanlar</b><span>qeydiyyatdan sonra məhz həmin gün oyuna girənlər</span></figcaption>
          <div className="keep">{keep.map(({ k, of, back }) => { const p = of ? Math.round((back / of) * 100) : null; return <div key={k}><span>{nth(k)} gün</span><i><em style={{ width: `${p ?? 0}%` }} /></i><b>{p === null ? 'hələ yoxdur' : `${p}%`}</b><small>{of ? `${num(of)} nəfərdən ${num(back)}` : ''}</small></div>; })}</div></figure></div>}</section>;
}
function NewsPanel({ rows, go }: { rows: R[]; go: (p: string, b: object) => Promise<void> }) {
  const [text, setText] = useState(''), [hours, setHours] = useState(24), live = rows.find((x) => x.until > Date.now());
  return <><form className="ann" onSubmit={async (e) => { e.preventDefault(); if (confirm('Elan bütün oyunçulara göstərilsin?')) { await go('announce', { text, hours }); setText(''); } }}>
    <label>Mətn<textarea value={text} maxLength={160} rows={3} onChange={(e) => setText(e.target.value)} placeholder="Məsələn: Bu axşam 21:00-da böyük turnir" /></label><small>{160 - text.length} simvol qalıb</small>
    <label>Müddət<select value={hours} onChange={(e) => setHours(+e.target.value)}><option value={3}>3 saat</option><option value={24}>1 gün</option><option value={72}>3 gün</option><option value={168}>1 həftə</option></select></label>
    <button className="p" disabled={!text.trim()}>Hamıya göstər</button></form>
    {live && <p className="live"><b>İndi göstərilir:</b> {live.text} <button onClick={() => void go('announce-end', {})}>Dayandır</button></p>}
    <T h={['Vaxt', 'Mətn', 'Bitir']} rows={rows} r={(x) => <><td>{t(x.at)}</td><td className="wr">{x.text}</td><td>{t(x.until)}</td></>} /></>;
}
function matchText(x: R) { try { const p = JSON.parse(x.players), s = JSON.parse(x.scores); return `${p.map((q: R) => q.name).join(', ')}: ${s.join(' : ')}`; } catch { return ''; } }
function Admin() {
  const [on, setOn] = useState(!!token), [tab, setTab] = useState<Tab>('stats'), [p, setP] = useState(''), [err, setErr] = useState('');
  out = () => { token = ''; sessionStorage.removeItem('qosa.admin'); setOn(false); };
  if (!on) return <form className="login" onSubmit={async (e) => { e.preventDefault(); try { token = (await call('login', { password: p })).token; sessionStorage.setItem('qosa.admin', token); setP(''); setErr(''); setOn(true); } catch (x) { setErr((x as Error).message); } }}><h1>Qoşa: idarə paneli</h1><input type="password" value={p} autoFocus aria-label="Admin parolu" placeholder="Admin parolu" onChange={(e) => setP(e.target.value)} /><button className="p">Daxil ol</button>{err && <p className="err" role="alert">{err}</p>}</form>;
  return <><header><b>Qoşa</b><nav>{(Object.keys(TABS) as Tab[]).map((k) => <button key={k} aria-current={k === tab ? 'page' : undefined} onClick={() => setTab(k)}>{TABS[k]}</button>)}</nav><button onClick={() => { void call('logout', {}).catch(() => {}); out(); }}>Çıx</button></header><Panel tab={tab} key={tab} /></>;
}
createRoot(document.getElementById('root')!).render(<Admin />);
