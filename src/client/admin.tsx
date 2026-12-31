import '@fontsource-variable/kufam';
import '@fontsource-variable/onest';
import './admin.css';
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

type R = Record<string, any>;
let token = sessionStorage.getItem('qosa.admin') ?? '', out = () => {};
async function call(path: string, body?: object): Promise<any> {
  const r = await fetch('./admin/api/' + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token }, body: body && JSON.stringify(body) });
  const j = await r.json(); if (r.status === 401) out(); if (!r.ok) throw new Error(j.error); return j;
}
const p2 = (n: number) => String(n).padStart(2, '0');
const t = (n: number) => { const d = new Date(n); return `${p2(d.getDate())}.${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const TABS = { stats: 'İcmal', users: 'Oyunçular', reports: 'Şikayətlər', tables: 'Canlı masalar', matches: 'Oyunlar', ledger: 'Balans jurnalı', audit: 'Admin jurnalı' };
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
    case 'stats': { const m = Math.max(1, ...d.days.map((x: R) => x.n));
      b = <><dl className="st">{[['İndi oyunda', d.online], ['Canlı masa', d.tables], ['Oyunçu', d.users], ['Yeni, 24 saat', d.new24], ['Aktiv, 24 saat', d.active24], ['Oyun', d.matches], ['Oyun, 24 saat', d.matches24], ['Açıq şikayət', d.reports]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? 0}</dd></div>)}</dl><h2>Gündəlik oyunlar</h2>{d.days.length ? <div className="bars">{d.days.map((x: R) => <div key={x.d}>{x.n}<i style={{ height: `${(x.n / m) * 105}px` }} />{new Date(x.d * 864e5).getUTCDate()}</div>)}</div> : <p>Hələ oyun yoxdur.</p>}</>; break; }
    case 'users': b = <><form onSubmit={(e) => { e.preventDefault(); void load(); }}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ad və ya kod" aria-label="Axtarış" /><button className="p">Axtar</button></form><T h={['Ad', 'Kod', 'Gümüş', 'Qızıl', 'Səviyyə xalı', 'Son giriş', '']} rows={d} r={(u) => <><td>{u.name}{u.banned ? ' (bloklanıb)' : ''}</td><td>{u.code}</td><td className="n">{u.silver}</td><td className="n">{u.gold}</td><td className="n">{u.xp}</td><td>{u.online ? <span className="on">oyundadır</span> : t(u.seen)}</td><td><button onClick={() => pay(u)}>Gümüş</button><button className={u.banned ? '' : 'd'} onClick={() => ban(u)}>{u.banned ? 'Bloku götür' : 'Blokla'}</button></td></>} /></>; break;
    case 'reports': b = <T h={['Vaxt', 'Kimdən', 'Kimə', 'Səbəb', '']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.srcName ?? 'silinib'}</td><td>{x.dstName}</td><td className="wr">{x.reason}</td><td>{x.done ? 'baxılıb' : <><button className="p" onClick={() => go('report-done', { id: x.id })}>Baxıldı</button><button className="d" onClick={() => ban({ id: x.dst, name: x.dstName })}>Blokla</button></>}</td></>} />; break;
    case 'tables': b = <T h={['Oyun', 'Rejim', 'Əl', 'Hesab', 'Oyunçular', 'Növ']} rows={d} r={(x) => <><td>{x.game === 'telefon' ? '365' : '101'}</td><td>{x.mode}</td><td>{x.hand}</td><td className="n">{x.scores.join(' : ')}</td><td>{x.players.join(', ')}</td><td>{x.tour ? 'turnir' : x.private ? 'parollu' : 'açıq'}</td></>} />; break;
    case 'matches': b = <T h={['Vaxt', 'Oyun', 'Rejim', 'Məlumat']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.game === 'telefon' ? '365' : '101'}</td><td>{x.mode}</td><td className="wr">{matchText(x)}</td></>} />; break;
    case 'ledger': b = <T h={['Vaxt', 'Oyunçu', 'Valyuta', 'Dəyişiklik', 'Səbəb']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.name}</td><td>{x.cur === 'gold' ? 'qızıl' : 'gümüş'}</td><td className="n">{x.delta > 0 ? '+' : ''}{x.delta}</td><td>{x.reason}</td></>} />; break;
    case 'audit': b = <T h={['Vaxt', 'Əməl', 'Hədəf', 'Ətraflı', 'IP']} rows={d} r={(x) => <><td>{t(x.at)}</td><td>{x.action}</td><td>{x.target}</td><td>{x.detail}</td><td>{x.ip}</td></>} />;
  }
  return <main><h1>{TABS[tab]}</h1>{err && <p className="err" role="alert">{err}</p>}{b}</main>;
}
function matchText(x: R) { try { const p = JSON.parse(x.players), s = JSON.parse(x.scores); return `${p.map((q: R) => q.name).join(', ')}: ${s.join(' : ')}`; } catch { return ''; } }
function Admin() {
  const [on, setOn] = useState(!!token), [tab, setTab] = useState<Tab>('stats'), [p, setP] = useState(''), [err, setErr] = useState('');
  out = () => { token = ''; sessionStorage.removeItem('qosa.admin'); setOn(false); };
  if (!on) return <form className="login" onSubmit={async (e) => { e.preventDefault(); try { token = (await call('login', { password: p })).token; sessionStorage.setItem('qosa.admin', token); setP(''); setErr(''); setOn(true); } catch (x) { setErr((x as Error).message); } }}><h1>Qoşa: idarə paneli</h1><input type="password" value={p} autoFocus aria-label="Admin parolu" placeholder="Admin parolu" onChange={(e) => setP(e.target.value)} /><button className="p">Daxil ol</button>{err && <p className="err" role="alert">{err}</p>}</form>;
  return <><header><b>Qoşa</b><nav>{(Object.keys(TABS) as Tab[]).map((k) => <button key={k} aria-current={k === tab ? 'page' : undefined} onClick={() => setTab(k)}>{TABS[k]}</button>)}</nav><button onClick={out}>Çıx</button></header><Panel tab={tab} key={tab} /></>;
}
createRoot(document.getElementById('root')!).render(<Admin />);
