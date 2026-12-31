import { useEffect, useRef, useState } from 'react';
import { DEFAULT_RULES, seatsOf, type Game, type Mode, type Rules } from '../../shared/engine.ts';
import type { Level } from '../../shared/bot.ts';
import { AVATARS, ENTRY, LEAGUES, REFUND, type FriendRow, type LobbyRow } from '../../shared/proto.ts';
import { api, back, go, net, run, set, setGame, signedIn, startLesson, startLocal, tab, toast, useStore } from '../store.ts';
import { LS, native, serverUrl, setServer } from '../net.ts';
import { buzz } from '../sound.ts';
import { renderHero } from '../three/scene.ts';
import { Avatar, Btn, Empty, GAME, Gold, Icon, Loading, MODE, num, Page, Seg, share, Sheet, Silver, Toggle, useLoad } from '../ui.tsx';

function Hero() {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => { try { return renderHero(c.current!); } catch { return; } }, []);
  return <canvas ref={c} aria-hidden="true" />;
}
const MODES = Object.entries(MODE) as [Mode, string][];

export function Login() {
  const [name, setName] = useState(LS.get('qosa.name') ?? ''), [av, setAv] = useState(() => Math.floor(Math.random() * AVATARS)), [busy, setBusy] = useState(false), [srv, setSrv] = useState(false);
  const pending = useStore((s) => s.pending), status = useStore((s) => s.status), cfg = useStore((s) => s.config);
  const enter = async () => { setBusy(true); LS.set('qosa.name', name); const r = await run(api('guest', { name, avatar: av })); setBusy(false); if (r) signedIn(r); };
  const off = status !== 'online';
  return <section className="login"><div className="hero"><Hero /><h1 className="logo">Qoşa</h1></div>
    <form className="enter" onSubmit={(e) => { e.preventDefault(); if (!off && name.trim().length > 1) void enter(); }}>
      {pending && <p className="called">Dostunuz sizi masada gözləyir. Adınızı yazın, birbaşa oturacaqsınız.</p>}
      <label htmlFor="nm">Masada adınız</label>
      <div className="namebox"><button type="button" aria-label="Nişanı dəyiş" onClick={() => { buzz(); setAv((av + 1) % AVATARS); }}><Avatar i={av} s={48} /></button><input id="nm" value={name} maxLength={16} autoComplete="nickname" placeholder="Məsələn, Rəşad" onChange={(e) => setName(e.target.value)} /></div>
      <Btn kind="tile" cls="wide" disabled={off || busy || name.trim().length < 2} onClick={() => void enter()}>{off ? (status === 'connecting' ? 'Serverə qoşulur' : 'Server tapılmadı') : pending ? 'Masaya otur' : 'Oyuna gir'}</Btn>
      {cfg?.googleClientId && !native && <GoogleButton id={cfg.googleClientId} />}
      <div className="row2"><Btn onClick={() => go({ n: 'create', bot: true })}><Icon n="bot" s={20} />Botla oyna</Btn><Btn onClick={() => setSrv(true)}><Icon n="gear" s={20} />Server</Btn></div>
      <p className="fine">Davam etməklə <a href={(serverUrl() || '.') + '/mexfilik'} target="_blank" rel="noreferrer">məxfilik qaydasını</a> qəbul edirsiniz.</p>
    </form>{srv && <ServerSheet close={() => setSrv(false)} />}</section>;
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
  return <button type="button" className="purse" onClick={() => tab({ n: 'shop' })} aria-label={`${me.silver} gümüş, ${me.gold} qızıl. Mağazanı aç`}><span><Silver />{num(me.silver)}</span><span><Gold />{num(me.gold)}</span></button>;
}

export function Home() {
  const me = useStore((s) => s.me)!, game = useStore((s) => s.game), [mode, setMode] = useState<Mode>((LS.get('qosa.mode') as Mode) || '2'), [busy, setBusy] = useState(false);
  const r = me.ratings[game], n = useStore((s) => s.news), news = n && LS.get('qosa.news') !== String(n.id) ? n : null;
  const fresh = !LS.get('qosa.lesson') && me.ratings.telefon.games + me.ratings.d101.games === 0;
  const quick = async () => { setBusy(true); await run(api('quick', { game, mode })); setBusy(false); };
  return <section className="page home">
    <header className="bar"><button type="button" className="mecard" onClick={() => tab({ n: 'profile' })}><Avatar i={me.avatar} s={42} /><span><b>{me.name}</b><small>{LEAGUES[me.league]} liqası</small></span></button><Purse /></header>
    <div className="scroll">
      <div className="hero"><Hero /></div>
      {news && <div className="news" role="status"><Icon n="star" /><p>{news.text}</p><button type="button" aria-label="Elanı bağla" onClick={() => { LS.set('qosa.news', String(news.id)); set({ news: null }); }}><Icon n="close" s={18} /></button></div>}
      <div className="games" role="radiogroup" aria-label="Oyun">
        {(['telefon', 'd101'] as Game[]).map((g) => <button type="button" key={g} role="radio" aria-checked={game === g} onClick={() => { buzz('medium'); setGame(g); }}><b>{g === 'telefon' ? '365' : '101'}</b><small>{g === 'telefon' ? 'Telefon' : 'Klassik'}</small></button>)}
      </div>
      <Seg v={mode} set={(m) => { LS.set('qosa.mode', m); setMode(m); }} o={MODES} label="Oyunçu sayı" />
      <Btn kind="tile" cls="wide main" disabled={busy} onClick={() => void quick()} label={`Rəqib tap, giriş ${ENTRY} gümüş`}>Rəqib tap<span className="fee"><Silver s={17} />{ENTRY}</span></Btn>
      {fresh && <button type="button" className="strip lesson" onClick={() => startLesson()}><Icon n="play" /><span className="grow"><b>Oynamağı öyrən</b><small>Əsl masada 9 gedişlik dərs</small></span></button>}
      <div className="trio">
        <Btn onClick={() => go({ n: 'create' })}><Icon n="lock" />Dostla masa</Btn>
        <Btn onClick={() => go({ n: 'lobby' })}><Icon n="table" />Açıq masalar</Btn>
        <Btn onClick={() => go({ n: 'create', bot: true })}><Icon n="bot" />Botla oyna</Btn>
      </div>
      <button type="button" className="strip" onClick={() => go({ n: 'leaders' })}><Icon n="bars" /><span><b>{r.rating}</b> reytinq</span><span><b>{r.games}</b> oyun</span><span><b>{r.games ? Math.round((r.wins / r.games) * 100) : 0}%</b> qələbə</span></button>
      <button type="button" className="strip" onClick={() => go({ n: 'league' })}><Icon n="star" /><span className="grow">Həftəlik liqa</span><b>{LEAGUES[me.league]}</b></button>
    </div>
  </section>;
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
  return <Page title={bot ? 'Botla oyun' : 'Masa qur'} foot={<><Btn kind="tile" cls="wide" disabled={busy} onClick={() => void ok()}>{bot ? 'Başla' : 'Masanı qur'}</Btn><small>{bot ? 'İnternetsiz də işləyir. Reytinq və gümüş dəyişmir.' : `Giriş ${ENTRY} gümüş. Oyunu bitirən hər kəsə ${REFUND} qayıdır.`}</small></>}>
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
  return <Page title="Açıq masalar" foot={<Btn kind="tile" cls="wide" onClick={() => go({ n: 'create' })}>Öz masanı qur</Btn>}>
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
