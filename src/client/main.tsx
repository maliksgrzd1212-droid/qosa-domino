import '@fontsource-variable/kufam';
import '@fontsource-variable/onest';
import './app.css';
import { App as Native } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Art, Festive } from './art.tsx';
import { native } from './net.ts';
import { buzz, sfx } from './sound.ts';
import { Achievements, Chat, Friends, History, Leaders, League, Profile, Rules, Settings, Shop, Tour, Tours, User } from './screens/social.tsx';
import { Create, Home, Join, Lobby, Login, PlaySheet, Wait, type TabName } from './screens/home.tsx';
import { Show } from './screens/show.tsx';
import { TableScreen } from './screens/table.tsx';
import { api, back, get, hooks, net, run, set, tab, useStore, type Route } from './store.ts';
import { loadHands } from './three/hand.ts';
import { tileSprites } from './three/tiles.ts';
import { Avatar, Btn, GAME, Icon, Loading, MODE, Sheet } from './ui.tsx';

const TABS = [['home', 'arena', 'Arena'], ['friends', 'dostlar', 'Dostlar'], null, ['shop', 'vitrin', 'Mağaza'], ['profile', 'profil', 'Profil']] as const;
function Tabs({ now, pick }: { now: string; pick?: (t: TabName) => void }) {
  const play = useStore((s) => s.play), unread = useStore((s) => s.unread);
  return <nav className={'tabs' + (play ? ' open' : '')}><svg className="tabbg" viewBox="0 0 366 84" preserveAspectRatio="none" aria-hidden="true"><path d="M26 17H131C147 17 146 1 183 1S219 17 235 17H340Q365 17 365 42V58Q365 83 340 83H26Q1 83 1 58V42Q1 17 26 17Z" /></svg>
    {TABS.map((t) => t ? <button type="button" key={t[0]} aria-current={!play && now === t[0] ? 'page' : undefined} onClick={() => { buzz(); if (pick) pick(t[0]); else tab({ n: t[0] }); }}><span><Art n={t[1]} s={42} />{t[0] === 'friends' && unread > 0 && <em className="badge">{unread}</em>}</span>{t[2]}</button>
      : <button type="button" key="play" className="mid" aria-expanded={play} onClick={() => { sfx.tap(); buzz('medium'); if (pick) pick('play'); else set({ play: !play }); }}><span>{play ? <Icon n="close" s={30} /> : <Art n="oyun" s={46} />}</span>Oyun</button>)}</nav>;
}

function Screen({ r }: { r: Route }) {
  switch (r.n) {
    case 'home': return <Home />; case 'friends': return <Friends />; case 'tours': return <Tours />; case 'shop': return <Shop />; case 'profile': return <Profile />;
    case 'create': return <Create bot={r.bot} />; case 'lobby': return <Lobby />; case 'join': return <Join />; case 'chat': return <Chat id={r.id} />; case 'user': return <User id={r.id} key={r.id} />;
    case 'leaders': return <Leaders />; case 'league': return <League />; case 'tour': return <Tour id={r.id} />; case 'history': return <History />; case 'achievements': return <Achievements />; case 'rules': return <Rules />; case 'settings': return <Settings />; case 'show': return null;
  }
}
function App() {
  const s = useStore((x) => x), r = s.stack[s.stack.length - 1];
  useEffect(() => { document.querySelector('.page .scroll')?.scrollTo(0, 0); }, [r]);
  let body;
  if (s.table) body = <TableScreen t={s.table} key={s.table.snap.id} />;
  else if (r.n === 'show') body = <Show />;
  else if (s.boot) body = <div className="splash"><b>Qoşa</b><Loading /></div>;
  else if (s.replaced) body = <div className="splash"><b>Qoşa</b><p>Hesabınız başqa cihazda açıldı.</p><Btn kind="tile" onClick={() => { set({ replaced: false }); net.start(); }}>Burada davam et</Btn></div>;
  else if (!s.me) body = r.n === 'create' && r.bot ? <Screen r={r} /> : <Login bar={(pick) => <Tabs now="home" pick={pick} />} />;
  else if (s.wait) body = <Wait />;
  else body = <><Screen r={r} />{s.stack.length === 1 && <>{s.play && <PlaySheet />}<Tabs now={r.n} /></>}</>;
  return <div className="app">
    {!s.table && !s.boot && !s.replaced && r.n !== 'show' && s.stack.length === 1 && !s.wait && <Festive />}
    {s.me && s.status !== 'online' && !s.table && !s.boot && !s.replaced && <div className="net" role="status">Bağlantı yoxdur, yenidən qoşulur</div>}
    {body}
    {s.invite && !s.table && <Sheet title="Masaya dəvət" close={() => set({ invite: null })}><div className="inv"><Avatar i={s.invite.from.avatar} s={56} /><p><b>{s.invite.from.name}</b> sizi oyuna çağırır: {GAME[s.invite.rules.game]}, {MODE[s.invite.rules.mode]}.</p></div><div className="row2"><Btn onClick={() => set({ invite: null })}>Sonra</Btn><Btn kind="tile" onClick={() => { const v = s.invite!; set({ invite: null }); void run(api('join', v.code ? { code: v.code } : { id: v.table })); }}>Otur</Btn></div></Sheet>}
    <div className="toasts" aria-live="polite">{s.toasts.map((t) => <p key={t.id} className={t.bad ? 'bad' : ''}>{t.text}</p>)}</div>
  </div>;
}
if (native) {
  void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {}); void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  void Native.addListener('backButton', () => { const s = get(); if (s.table) hooks.leaveAsk(); else if (s.play) set({ play: false }); else if (s.stack.length > 1) back(); else void Native.minimizeApp(); });
}
const fit = () => document.documentElement.style.setProperty('--z', String(Math.min(1, innerWidth / 390)));
fit(); addEventListener('resize', fit);
createRoot(document.getElementById('root')!).render(<App />);
net.start();
// Daş şəkillərini əvvəlcədən hazırla ki, masa dərhal açılsın
void loadHands().catch(() => {});
setTimeout(() => void tileSprites().catch(() => {}), 900);
