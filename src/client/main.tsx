import '@fontsource-variable/kufam';
import '@fontsource-variable/onest';
import './app.css';
import { App as Native } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { native } from './net.ts';
import { Achievements, Chat, Friends, History, Leaders, League, Profile, Rules, Settings, Shop, Tour, Tours, User } from './screens/social.tsx';
import { Create, Home, Join, Lobby, Login, Wait } from './screens/home.tsx';
import { Show } from './screens/show.tsx';
import { TableScreen } from './screens/table.tsx';
import { api, back, get, hooks, net, run, set, tab, useStore, type Route } from './store.ts';
import { tileSprites } from './three/tiles.ts';
import { Avatar, Btn, GAME, Icon, Loading, MODE, Sheet } from './ui.tsx';

const TABS = [['home', 'play', 'Oyna'], ['friends', 'friends', 'Dostlar'], ['tours', 'cup', 'Turnir'], ['shop', 'shop', 'Mağaza'], ['profile', 'user', 'Profil']] as const;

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
  else if (!s.me) body = r.n === 'create' && r.bot ? <Screen r={r} /> : <Login />;
  else if (s.wait) body = <Wait />;
  else body = <><Screen r={r} />{s.stack.length === 1 && <nav className="tabs">{TABS.map(([n, i, t]) => <button type="button" key={n} aria-current={r.n === n ? 'page' : undefined} onClick={() => tab({ n })}><span><Icon n={i} />{n === 'friends' && s.unread > 0 && <em className="badge">{s.unread}</em>}</span>{t}</button>)}</nav>}</>;
  return <div className="app">
    {s.me && s.status !== 'online' && !s.table && !s.boot && !s.replaced && <div className="net" role="status">Bağlantı yoxdur, yenidən qoşulur</div>}
    {body}
    {s.invite && !s.table && <Sheet title="Masaya dəvət" close={() => set({ invite: null })}><div className="inv"><Avatar i={s.invite.from.avatar} s={56} /><p><b>{s.invite.from.name}</b> sizi oyuna çağırır: {GAME[s.invite.rules.game]}, {MODE[s.invite.rules.mode]}.</p></div><div className="row2"><Btn onClick={() => set({ invite: null })}>Sonra</Btn><Btn kind="tile" onClick={() => { const v = s.invite!; set({ invite: null }); void run(api('join', v.code ? { code: v.code } : { id: v.table })); }}>Otur</Btn></div></Sheet>}
    <div className="toasts" aria-live="polite">{s.toasts.map((t) => <p key={t.id} className={t.bad ? 'bad' : ''}>{t.text}</p>)}</div>
  </div>;
}
if (native) {
  void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {}); void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  void Native.addListener('backButton', () => { const s = get(); if (s.table) hooks.leaveAsk(); else if (s.stack.length > 1) back(); else void Native.minimizeApp(); });
}
createRoot(document.getElementById('root')!).render(<App />);
net.start();
// Daş şəkillərini əvvəlcədən hazırla ki, masa dərhal açılsın
setTimeout(() => void tileSprites().catch(() => {}), 900);
