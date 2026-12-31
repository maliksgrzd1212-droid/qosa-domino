import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { DEFAULT_RULES, seatsOf, type Mode, type Rules } from '../../shared/engine.ts';
import type { Level } from '../../shared/bot.ts';
import { AVATARS, ENTRY, LEAGUES, REFUND, START_GOLD, START_SILVER, type FriendRow, type LobbyRow } from '../../shared/proto.ts';
import { api, back, go, net, run, set, setGame, signedIn, startLesson, startLocal, tab, toast, useStore } from '../store.ts';
import { LS, native, serverUrl, setServer } from '../net.ts';
import { Art, ART, festive } from '../art.tsx';
import { nth } from '../../shared/az.ts';
import { buzz, sfx } from '../sound.ts';
import { renderHero } from '../three/scene.ts';
import { Avatar, Btn, Empty, GAME, Gold, Icon, level, Loading, MODE, num, Page, rank, Seg, share, Sheet, short, Silver, Toggle, useLoad, XP } from '../ui.tsx';

function Hero() {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => { try { return renderHero(c.current!); } catch { return; } }, []);
  return <canvas ref={c} aria-hidden="true" />;
}
const MODES = Object.entries(MODE) as [Mode, string][];

export type TabName = 'home' | 'friends' | 'shop' | 'profile' | 'play';
/** Giriş: içəridəki ana səhifənin öz lövhələri ilə. Ad yazılan kart girişdən sonra profil kartına çevrilir, alt panel yerində qalır. */
export function Login({ bar }: { bar: (pick: (t: TabName) => void) => ReactNode }) {
  const [name, setName] = useState(LS.get('qosa.name') ?? ''), [av, setAv] = useState(() => Math.floor(Math.random() * AVATARS)), [busy, setBusy] = useState(false), [srv, setSrv] = useState(false), [miss, setMiss] = useState(false), inp = useRef<HTMLInputElement>(null);
  const pending = useStore((s) => s.pending), status = useStore((s) => s.status), cfg = useStore((s) => s.config), off = status !== 'online';
  const enter = async (to: TabName = 'home') => {
    if (busy) return;
    if (off) { toast('Serverə qoşulmayıb. Botla məşq internetsiz işləyir', true); return; }
    if (name.trim().length < 2) { setMiss(true); buzz(); inp.current?.focus(); return; }
    setBusy(true); LS.set('qosa.name', name); const r = await run(api('guest', { name, avatar: av })); setBusy(false);
    if (r) { signedIn(r); if (to === 'play') set({ play: true }); else if (to !== 'home') tab({ n: to }); }
  };
  return <><section className="page login"><form className="scroll enter" noValidate onSubmit={(e) => { e.preventDefault(); void enter(); }}>
    <div className="cut stage"><Hero /><div><h1 className="logo">Qoşa</h1><p>Telefon 365 və 101 domino</p></div></div>
    {pending && <p className="news called"><Icon n="star" s={20} /><span>Dostunuz sizi masada gözləyir. Adınızı yazın, birbaşa oturacaqsınız.</span></p>}
    <div className="cut hero-card"><div className="me"><button type="button" className="frame" aria-label="Nişanı dəyiş" onClick={() => { buzz(); setAv((av + 1) % AVATARS); }}><Avatar i={av} s={58} /><i><Icon n="swap" s={15} /></i></button>
        <div className="grow"><label htmlFor="nm">Masada adınız</label><input id="nm" ref={inp} value={name} maxLength={16} autoComplete="nickname" autoCorrect="off" enterKeyHint="go" placeholder="Məsələn, Rəşad" aria-invalid={miss} aria-describedby={miss ? 'nm-e' : undefined} onChange={(e) => { setName(e.target.value); setMiss(false); }} />{miss && <small id="nm-e" role="alert">Ən azı 2 hərf yazın</small>}</div></div>
      <div className="lg gift"><Art n="hediyye" s={44} /><span className="grow"><b>Hədiyyəniz</b><small>Girən kimi hesabınızda</small></span><span className="got"><span><Silver s={19} />{num(START_SILVER)}</span><span><Gold s={19} />{START_GOLD}</span></span></div></div>
    <button type="submit" className="oyna" disabled={off || busy}>{off ? (status === 'connecting' ? 'Serverə qoşulur' : 'Server tapılmadı') : pending ? 'Masaya otur' : 'Oyuna gir'}</button>
    <p className="fine">Davam etməklə <a href={(serverUrl() || '.') + '/mexfilik'} target="_blank" rel="noreferrer">məxfilik qaydasını</a> qəbul edirsiniz.{native && <> <button type="button" onClick={() => setSrv(true)}>Server ünvanı</button></>}</p>
    {cfg?.googleClientId && !native && <GoogleButton id={cfg.googleClientId} />}
    <div className="duo"><button type="button" className="cut row" onClick={() => go({ n: 'create', bot: true })}><Art n="bot" s={52} /><span className="grow"><b>Botla məşq</b><small>İnternetsiz</small></span><Go /></button>
      <button type="button" className="cut box hot" onClick={() => startLesson()}><Art n="telefon" s={44} /><small>Öyrən</small></button></div>
  </form></section>{bar((t) => void enter(t))}{srv && <ServerSheet close={() => setSrv(false)} />}</>;
}
export function ServerSheet({ close }: { close: () => void }) {
  const [v, set] = useState(serverUrl());
  return <Sheet close={close} title="Server ünvanı"><p>Demo üçün: serverin verdiyi ünvanı yazın, məsələn 192.168.1.20:3000.</p><input value={v} inputMode="url" autoCapitalize="none" autoCorrect="off" aria-label="Server ünvanı" onChange={(e) => set(e.target.value)} /><Btn kind="tile" cls="wide" onClick={() => { try { setServer(v); net.stop(); setTimeout(() => net.start(), 150); close(); } catch { toast('Ünvan düzgün deyil', true); } }}>Qoşul</Btn></Sheet>;
}
function GoogleButton({ id }: { id: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let on = true;
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = async () => {
      const nonce = await api('nonce', {}).catch(() => null);
      const g = (window as unknown as { google?: { accounts: { id: { initialize(o: object): void; renderButton(e: HTMLElement, o: object): void } } } }).google;
      if (!on || !nonce || !g || !el.current) return;
      g.accounts.id.initialize({ client_id: id, nonce, callback: async (r: { credential: string }) => { const x = await run(api('oauth', { provider: 'google', idToken: r.credential, nonce })); if (x) signedIn(x); } });
      g.accounts.id.renderButton(el.current, { theme: 'outline', size: 'large', width: 320, locale: 'az' });
    };
    document.head.append(s); return () => { on = false; s.remove(); };
  }, [id]);
  return <div ref={el} className="gbtn" />;
}

export function Purse() {
  const me = useStore((s) => s.me); if (!me) return null;
  return <button type="button" className="purse" onClick={() => tab({ n: 'shop' })} aria-label={`${me.silver} gümüş, ${me.gold} qızıl. Mağazanı aç`}><span><Silver />{short(me.silver)}</span><span><Gold />{short(me.gold)}</span></button>;
}
const Go = () => <Icon n="next" s={20} />;
const days = (ms: number) => { const h = Math.max(1, Math.floor(ms / 36e5)); return h >= 24 ? `${Math.floor(h / 24)} gün qalıb` : `${h} saat qalıb`; };

/** Arena: kim olduğum, nə oynadığım və növbəti məqsədim bir baxışda */
export function Home() {
  const me = useStore((s) => s.me)!, game = useStore((s) => s.game), [more, setMore] = useState(false);
  const r = me.ratings[game], n = useStore((s) => s.news), news = n && LS.get('qosa.news') !== String(n.id) ? n : null;
  const fresh = !LS.get('qosa.lesson') && me.ratings.telefon.games + me.ratings.d101.games === 0;
  const [lg] = useLoad(() => api('league', {}), [me.league, me.xp]), [ts] = useLoad(() => api('tours', { game }), [game]);
  const mine = lg?.rows.find((x) => x.me), open = ts?.find((t) => t.status === 'open'), lv = level(me.xp), in_ = me.xp % XP;
  return <section className="page home"><div className="scroll">
    <div className="cut hero-card">
      <div className="me"><button type="button" className="frame" aria-label="Profili aç" onClick={() => tab({ n: 'profile' })}><Avatar i={me.avatar} s={58} /></button>
        <div className="grow"><h1>{me.name}</h1><div className="purses"><button type="button" onClick={() => tab({ n: 'shop' })} aria-label={`${me.silver} gümüş. Artır`}><Silver s={20} /><b>{short(me.silver)}</b><i><Icon n="plus" s={14} /></i></button><button type="button" onClick={() => tab({ n: 'shop' })} aria-label={`${me.gold} qızıl. Artır`}><Gold s={20} /><b>{short(me.gold)}</b><i><Icon n="plus" s={14} /></i></button></div></div>
        <button type="button" className="stat" aria-expanded={more} aria-label="Statistika" onClick={() => { buzz(); setMore(!more); }}><Icon n="chart" s={20} /><Icon n="down" s={14} /></button></div>
      {more && <dl className="stats"><div><dt>Oyun</dt><dd>{r.games}</dd></div><div><dt>Qələbə</dt><dd>{r.wins}</dd></div><div><dt>Faiz</dt><dd>{r.games ? Math.round((r.wins / r.games) * 100) : 0}%</dd></div><div><dt>Dominant</dt><dd>{r.dominants}</dd></div></dl>}
      <div className="lg"><Art n="liqa" s={46} /><span className="grow"><b>{LEAGUES[me.league]} liqası</b><small>{lg ? `${mine ? `${nth(mine.rank)} yer, ` : ''}${days(lg.endsAt - Date.now())}` : 'Həftəlik yarış'}</small></span><Btn kind="teal" onClick={() => go({ n: 'league' })}>Bax</Btn></div>
    </div>
    {news && <div className="news" role="status"><Icon n="star" s={20} /><p>{news.text}</p><button type="button" aria-label="Elanı bağla" onClick={() => { LS.set('qosa.news', String(news.id)); set({ news: null }); }}><Icon n="close" s={18} /></button></div>}
    <button type="button" className="cut game" onClick={() => { buzz('medium'); setGame(game === 'telefon' ? 'd101' : 'telefon'); }} aria-label={`${GAME[game]} seçilib. Oyunu dəyiş`}><Art n={game === 'telefon' ? 'dominolar' : 'yuzbir'} s={66} key={game} /><span className="grow"><b>{GAME[game]}</b><em className="live">Aktiv oyun</em></span><span className="pill">Dəyiş<Icon n="swap" s={17} /></span></button>
    <div className="duo"><button type="button" className="cut row" onClick={() => go({ n: 'rules' })}><Art n="kitab" s={46} /><span className="grow"><b>Qaydalar</b><small>Xal, açılış, bağlı əl</small></span><Go /></button>
      <button type="button" className={'cut box' + (fresh ? ' hot' : '')} onClick={() => startLesson()}><Art n="telefon" s={44} /><small>{fresh ? 'Öyrən' : 'Dərs'}</small></button></div>
    <div className="duo"><button type="button" className="cut level" style={{ '--img': `url(${ART.banner})` } as CSSProperties} onClick={() => go({ n: 'achievements' })}><b className="big">{nth(lv)} səviyyə</b><small>{`Növbətiyə ${XP - in_} XP qalıb`}</small>
      <span className="bar20" role="img" aria-label={`${in_} / ${XP} XP`}>{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < in_ / (XP / 20) ? 'on' : ''} />)}</span><span className="ends"><span>{in_} XP</span><span>{XP} XP</span></span></button>{festive() && <Art n="yolka" s={112} cls="yolka" />}</div>
    <div className="duo rev"><button type="button" className="cut box" aria-label={`${me.cups} kubok`} onClick={() => go({ n: 'achievements' })}><Art n="kubok" s={48} /><strong>{me.cups}</strong></button>
      <button type="button" className="cut row" onClick={() => go({ n: 'tours' })}><span className="grow"><b>Turnirlər</b>{open ? <em className="live">Qeydiyyat açıqdır</em> : <small>8 oyunçu, bir çempion</small>}</span>{open && <small>{open.players.length}/{open.size}</small>}<Go /></button></div>
    <button type="button" className="cut row" onClick={() => go({ n: 'leaders' })}><Art n="tac" s={50} /><span className="grow"><b>Reytinq</b><small>{rank(r.rating)} dərəcəsi</small></span><strong className="xal">{num(r.rating)} xal</strong><Go /></button>
  </div></section>;
}

/** Alt paneldəki «Oyun»: bütün oyuna giriş yolları bir vərəqdə */
export function PlaySheet() {
  const game = useStore((s) => s.game), [mode, setMode] = useState<Mode>((LS.get('qosa.mode') as Mode) || '2'), [busy, setBusy] = useState(false), ref = useRef<HTMLDivElement>(null);
  const close = () => set({ play: false }), y0 = useRef(0);
  useEffect(() => { ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const quick = async () => { setBusy(true); await run(api('quick', { game, mode })); setBusy(false); };
  return <div className="shade playing" onClick={(e) => { if (e.target === e.currentTarget) close(); }}><div className="playsheet" role="dialog" aria-modal="true" aria-label="Oyun" tabIndex={-1} ref={ref} onTouchStart={(e) => { y0.current = e.touches[0].clientY; }} onTouchEnd={(e) => { if (e.changedTouches[0].clientY - y0.current > 90 && !ref.current!.scrollTop) close(); }}>
    <i className="grab" />
    <Seg v={game} set={setGame} o={[['telefon', 'Telefon 365'], ['d101', '101']]} label="Oyun" />
    <div className="gold"><div className="ghead"><h2>Rəqib tap</h2><button type="button" aria-label="Oyunun qaydaları" onClick={() => go({ n: 'rules' })}><Icon n="info" s={22} /></button><button type="button" aria-label="Ayarlar" onClick={() => go({ n: 'settings' })}><Icon n="gear" s={22} /></button></div>
      <p>Oyun haqqı həm udandan, həm də uduzandan alınır. Nəticəyə görə gümüş qazanılmır.</p>
      <div className="modes" role="radiogroup" aria-label="Oyunçu sayı">{MODES.map(([m, t]) => <button type="button" key={m} role="radio" aria-checked={mode === m} onClick={() => { buzz(); LS.set('qosa.mode', m); setMode(m); }}>{t}</button>)}</div>
      <div className="pay"><div className="dep"><span>Depozit <b>{ENTRY}</b><Silver s={18} /></span><div><span><b>{ENTRY - REFUND}<Silver s={15} /></b>oyun haqqı</span><span><b>{REFUND}<Silver s={15} /></b>sonda qayıdır</span></div></div>
        <button type="button" className="oyna" disabled={busy} onClick={() => { sfx.tap(); buzz('heavy'); void quick(); }}>Oyna</button></div></div>
    <div className="three">{([['qapi', 'Açıq oyunlar', 'Masaya qoşul', { n: 'lobby' }], ['bot', 'Botla məşq', 'İnternetsiz', { n: 'create', bot: true }], ['yarat', 'Oyun yarat', 'Öz qaydalarınla', { n: 'create' }]] as const).map(([a, t, d, to]) => <button type="button" className="cut" key={t} onClick={() => { buzz(); go(to); }}><Art n={a} s={92} /><b>{t}</b><small>{d}</small></button>)}</div>
    <button type="button" className="bylink" onClick={() => go({ n: 'join' })}><Icon n="lock" s={18} />Dostun parolu ilə gir</button>
  </div></div>;
}

export function RuleForm({ r, set }: { r: Rules; set: (r: Rules) => void }) {
  const p = (x: Partial<Rules>) => set({ ...r, ...x });
  return <>
    <h3>Oyun</h3><Seg v={r.game} set={(game) => p({ game })} o={[['telefon', 'Telefon 365'], ['d101', '101']]} label="Oyun" />
    <h3>Oyunçular</h3><Seg v={r.mode} set={(mode) => p({ mode })} o={MODES} label="Oyunçular" />
    {r.mode !== '4' && r.mode !== '2x2' && <><h3>Bazardan çəkim <small>son {r.draw === 1 ? '1 daş' : '2 daş'} çəkilmir</small></h3><Seg v={r.draw} set={(draw) => p({ draw })} o={[[1, 'Tək-tək'], [2, 'Cüt-cüt']]} label="Bazardan çəkim" /></>}
    {r.game === 'telefon' && <><h3>Dominant həddi <small>rəqib {r.dominant}-ə çatmasa, qələbə ikiqat</small></h3><Seg v={r.dominant} set={(dominant) => p({ dominant })} o={[[205, '205'], [225, '225'], [265, '265']]} label="Dominant həddi" /></>}
    <h3>Qaydalar</h3><div className="list">
      {r.game === 'telefon' ? <>
        <Toggle v={r.knockout35} set={(knockout35) => p({ knockout35 })} title="35 xal: nokaut" text="Bir gedişdə düz 35 xal oyunu bitirir" />
        <Toggle v={r.noBonusAfter300} set={(noBonusAfter300) => p({ noBonusAfter300 })} title="300-dən sonra əl bonusu yoxdur" text="300-ə çatan tərəf qalanını gedişlə yığır" />
        <Toggle v={r.multiDoubles} set={(multiDoubles) => p({ multiDoubles })} title="Qoşaları birlikdə atmaq" text="Yalnız birlikdə xal yazanda" />
      </> : <Toggle v={r.drawAnytime} set={(drawAnytime) => p({ drawAnytime })} title="Əlində ola-ola bazar" text="Uyğun daş varkən də bazardan çəkmək olar" />}
      <Toggle v={r.hints} set={(hints) => p({ hints })} title="Kömək" text="Oynanıla bilən daşlar və ucların cəmi görünür" /></div></>;
}
export function Create({ bot }: { bot?: boolean }) {
  const game = useStore((s) => s.game), [r, setR] = useState<Rules>(() => { try { return { ...DEFAULT_RULES, ...JSON.parse(LS.get('qosa.rules') ?? '{}'), game }; } catch { return { ...DEFAULT_RULES, game }; } }), [pw, setPw] = useState(true), [lv, setLv] = useState<Level>('medium'), [busy, setBusy] = useState(false);
  const save = () => { LS.set('qosa.rules', JSON.stringify(r)); setGame(r.game); };
  const ok = async () => { save(); if (bot) { back(); startLocal(r, lv); return; } setBusy(true); if (await run(api('create', { rules: r, password: pw }))) back(); setBusy(false); };
  return <Page title={bot ? 'Botla məşq' : 'Oyun yarat'} foot={<><Btn kind="tile" cls="wide" disabled={busy} onClick={() => void ok()}>{bot ? 'Başla' : 'Masanı qur'}</Btn><small>{bot ? 'İnternetsiz də işləyir. Reytinq və gümüş dəyişmir.' : `Giriş ${ENTRY} gümüş. Oyunu bitirən hər kəsə ${REFUND} qayıdır.`}</small></>}>
    {bot ? <><h3>Çətinlik</h3><Seg v={lv} set={setLv} o={[['easy', 'Asan'], ['medium', 'Orta'], ['hard', 'Çətin']]} label="Çətinlik" /></> : <><h3>Kim qoşula bilər</h3><Seg v={pw ? 1 : 0} set={(x) => setPw(!!x)} o={[[1, 'Parolla'], [0, 'Hamı']]} label="Kim qoşula bilər" />{pw && <p className="hint">Dostunuz 5 işarəli parolla girir. Parollu masada səsli danışmaq olar.</p>}<Btn onClick={() => go({ n: 'join' })} cls="wide"><Icon n="lock" s={20} />Mənə parol göndərilib</Btn></>}
    <RuleForm r={r} set={setR} /></Page>;
}
export function Join() {
  const [c, set] = useState(''), [busy, setBusy] = useState(false);
  const ok = async () => { setBusy(true); await run(api('join', { code: c })); setBusy(false); };
  return <Page title="Parolla gir"><form className="join" onSubmit={(e) => { e.preventDefault(); if (c.length === 5) void ok(); }}><label htmlFor="pw">Dostunuzun göndərdiyi 5 işarə</label><input id="pw" className="code" value={c} maxLength={5} autoCapitalize="characters" autoComplete="off" autoFocus onChange={(e) => set(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /><Btn kind="tile" cls="wide" disabled={c.length !== 5 || busy} onClick={() => void ok()}>Masaya otur</Btn></form></Page>;
}
export function Lobby() {
  const game = useStore((s) => s.game), [m, setM] = useState<Mode | 'all'>('all');
  const [rows, err, again] = useLoad<LobbyRow[]>(() => api('lobby', { game }), [game]);
  useEffect(() => { const h = setInterval(again, 4000); return () => clearInterval(h); }, []);
  const l = rows?.filter((r) => m === 'all' || r.rules.mode === m);
  return <Page title="Açıq oyunlar" foot={<Btn kind="tile" cls="wide" onClick={() => go({ n: 'create' })}>Öz masanı qur</Btn>}>
    <Seg v={game} set={setGame} o={[['telefon', 'Telefon 365'], ['d101', '101']]} label="Oyun" />
    <Seg v={m} set={setM} o={[['all', 'Hamısı'], ['2', '2'], ['3', '3'], ['4', '4'], ['2x2', '2×2']]} label="Oyunçu sayı" />
    {err && <Empty>{err}</Empty>}{!l && !err && <Loading />}
    {l?.length === 0 && <Empty>Hazırda açıq masa yoxdur. Birincisini siz qurun, rəqib özü gələcək.</Empty>}
    <div className="cards">{l?.map((r) => <article className="tcard" key={r.id}><div className="seats">{Array.from({ length: r.size }, (_, i) => r.players[i] ? <Avatar key={i} i={r.players[i].avatar} s={38} /> : <i key={i} />)}</div><div className="grow"><b>{r.host}</b><small>{MODE[r.rules.mode]}{r.rules.game === 'telefon' ? `, hədd ${r.rules.dominant}` : ''}</small></div>{r.private ? <Btn onClick={() => go({ n: 'join' })}><Icon n="lock" s={18} />Parol</Btn> : <Btn kind="teal" onClick={() => void run(api('join', { id: r.id }))}>Otur</Btn>}</article>)}</div>
  </Page>;
}
export function Wait() {
  const w = useStore((s) => s.wait)!, rev = useStore((s) => s.friendsRev), [sec, setSec] = useState(0);
  const [fr] = useLoad(() => api('friends', {}), [rev]);
  useEffect(() => { const h = setInterval(() => setSec((x) => x + 1), 1000); return () => clearInterval(h); }, []);
  const left = seatsOf(w.rules.mode) - w.players.length, on = fr?.friends.filter((f: FriendRow) => f.online && !w.players.some((p) => p.uid === f.id)) ?? [];
  const text = `Qoşa dominoda masa qurdum (${GAME[w.rules.game]}). ${serverUrl() ? `Bu linkə toxun, birbaşa masaya oturacaqsan:\n${serverUrl()}/?m=${w.code}` : `Parol: ${w.code}`}`;
  return <section className="page wait"><div className="scroll">
    <h1>{w.code ? 'Dostunuzu gözləyirik' : 'Rəqib axtarılır'}</h1><p>{GAME[w.rules.game]}, {MODE[w.rules.mode]}. {left} yer boşdur.</p>
    <div className={'ring n' + w.size}>{Array.from({ length: w.size }, (_, i) => { const p = w.players[i]; return <div key={i} className={p ? 'in' : ''}>{p ? <><Avatar i={p.avatar} s={58} /><b>{p.name}</b><small>{p.rating}</small></> : <><i /><small>boş yer</small></>}</div>; })}</div>
    {w.code && <div className="pw"><small>Masanın parolu</small><strong>{w.code.split('').map((c, i) => <span key={i}>{c}</span>)}</strong><Btn kind="teal" cls="wide" onClick={async () => { const r = await share('Qoşa', text); if (r === 'copied') toast('Dəvət linki kopyalandı, dostunuza göndərin'); else if (r === 'no') toast('Parolu özünüz yazıb göndərin: ' + w.code); }}><Icon n="share" s={20} />Dosta göndər</Btn></div>}
    {on.length > 0 && <><h3>Oyunda olan dostlar</h3><div className="cards">{on.map((f) => <div className="tcard" key={f.id}><Avatar i={f.avatar} s={38} /><b className="grow">{f.name}</b><Btn onClick={async () => { if (await run(api('invite', { id: f.id }))) toast(`${f.name} dəvət aldı`); }}>Çağır</Btn></div>)}</div></>}
    {!w.code && sec > 12 && <p className="hint">Hazırda oyunçu azdır. Boş yerləri botla doldura bilərsiniz.</p>}
  </div><footer className="foot">{w.isHost && <Btn kind={w.code ? 'ghost' : 'tile'} cls="wide" onClick={() => void run(api('fillBots', {}))}>Boş yerə bot otursun</Btn>}<Btn kind="quiet" cls="wide" onClick={() => void run(api('leaveWait', {}))}>Masadan qalx</Btn></footer></section>;
}
