import { useSyncExternalStore } from 'react';
import type { Action, Ev, Game, Rules } from '../shared/engine.ts';
import type { Level } from '../shared/bot.ts';
import { Table, type Snap } from '../shared/table.ts';
import type { Config, Me, Push, TourView, WaitRoom } from '../shared/proto.ts';
import { LS, Net, type Status } from './net.ts';
import { sfx } from './sound.ts';
import { Voice } from './voice.ts';

export type Route =
  | { n: 'home' } | { n: 'friends' } | { n: 'tours' } | { n: 'shop' } | { n: 'profile' }
  | { n: 'create'; bot?: boolean } | { n: 'lobby' } | { n: 'chat'; id: string } | { n: 'user'; id: string } | { n: 'leaders' } | { n: 'league' }
  | { n: 'tour'; id: string } | { n: 'history' } | { n: 'achievements' } | { n: 'rules' } | { n: 'settings' } | { n: 'join' };
export interface Reward { xp: number; silver: number; delta: number; achievements: string[] }
export interface Bubble { seat: number; phrase?: number; emoji?: number; id: number }
export interface TableState { snap: Snap; evs: Ev[]; seq: number; deadline: number; local: boolean; log: { hand: number; ev: Ev }[]; reward: Reward | null }
export interface S {
  boot: boolean; status: Status; me: Me | null; config: Config | null; game: Game; stack: Route[];
  wait: WaitRoom | null; table: TableState | null; bubbles: Bubble[]; voiceOn: boolean[]; voice: boolean;
  invite: Extract<Push, { t: 'invite' }> | null; toasts: { id: number; text: string; bad: boolean }[]; friendsRev: number; unread: number;
  dm: Extract<Push, { t: 'dm' }> | null; tours: Record<string, TourView>; replaced: boolean;
}
let s: S = {
  boot: true, status: 'offline', me: null, config: null, game: (LS.get('qosa.game') as Game) === 'd101' ? 'd101' : 'telefon', stack: [{ n: 'home' }],
  wait: null, table: null, bubbles: [], voiceOn: [], voice: false, invite: null, toasts: [], friendsRev: 0, unread: 0, dm: null, tours: {}, replaced: false,
};
const subs = new Set<() => void>();
export const get = () => s;
export function set(p: Partial<S>) { s = { ...s, ...p }; subs.forEach((f) => f()); }
export function useStore<T>(sel: (s: S) => T): T { return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => sel(s)); }

let uid = 0;
export function toast(text: string, bad = false) {
  const id = ++uid;
  set({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-2), { id, text, bad }] });
  setTimeout(() => set({ toasts: s.toasts.filter((t) => t.id !== id) }), 3600);
}
/** Sorğunu icra et, səhvi istifadəçiyə göstər */
export async function run<T>(p: Promise<T>): Promise<T | undefined> { try { return await p; } catch (e) { toast((e as Error).message, true); return undefined; } }

/* ---------- Naviqasiya ---------- */
export function go(r: Route) { set({ stack: [...s.stack, r] }); try { history.pushState({ d: s.stack.length }, ''); } catch { /* çərçivədə */ } }
export function tab(r: Route) { set({ stack: [r] }); }
export function back() { if (s.stack.length > 1) set({ stack: s.stack.slice(0, -1) }); }
export const hooks = { leaveAsk: () => {} };
addEventListener('popstate', () => { if (s.table) { hooks.leaveAsk(); try { history.pushState({}, ''); } catch { /* */ } } else back(); });

/* ---------- Şəbəkə ---------- */
export const net = new Net();
export const api = net.call.bind(net);
net.onStatus = (status) => { set({ status }); if (status === 'offline' && s.boot) set({ boot: false }); };
net.onOpen = async () => {
  const r = await net.call('hello', { token: LS.get('qosa.token') ?? undefined });
  set({ me: r.me, config: r.config, boot: false, replaced: false });
  if (r.me) { if (!s.table?.local) await net.call('sync', {}); void loadUnread(); }
  // Server oyunu artıq bitiribsə köhnə masa ekranda qalmasın
  if (!r.table && s.table && !s.table.local && s.table.snap.phase !== 'gameEnd') { set({ table: null }); toast('Oyun siz yox ikən bitdi. Nəticə tarixçədədir'); }
};
export async function loadUnread() { try { const f = await net.call('friends', {}); set({ unread: f.friends.reduce((a, x) => a + x.unread, 0) + f.incoming.length }); } catch { /* sonra yenilənəcək */ } }
export function signedIn(r: { token: string; me: Me }) { LS.set('qosa.token', r.token); set({ me: r.me, stack: [{ n: 'home' }] }); }
export function signedOut() { LS.set('qosa.token', null); set({ me: null, wait: null, table: null, stack: [{ n: 'home' }] }); }
export function setGame(game: Game) { LS.set('qosa.game', game); set({ game }); }

let voice: Voice | null = null;
function closeVoice() { voice?.stop(); voice = null; if (s.voice || s.voiceOn.length) set({ voice: false, voiceOn: [] }); }
export async function toggleVoice() {
  const t = s.table; if (!t || !s.config) return;
  if (voice) { closeVoice(); set({ voiceOn: s.voiceOn.map((v, i) => (i === t.snap.me ? false : v)) }); await run(api('voiceState', { on: false })); return; }
  const v = new Voice(t.snap.me, s.config.iceServers, (to, data) => void api('voice', { to, data }).catch(() => {}));
  try { await v.start(); } catch (e) { toast((e as Error).message, true); return; }
  voice = v; set({ voice: true });
  await run(api('voiceState', { on: true }));
}

function onTable(evs: Ev[], snap: Snap, local: boolean) {
  const old = s.table?.snap.id === snap.id ? s.table : null;
  if (!old) { closeVoice(); set({ bubbles: [] }); }
  set({ wait: null, table: { snap, evs, seq: (old?.seq ?? 0) + 1, deadline: Date.now() + snap.left, local, reward: old?.reward ?? null, log: [...(old?.log ?? []), ...evs.map((ev) => ({ hand: snap.hand, ev }))].slice(-400) } });
}
function bubble(b: Omit<Bubble, 'id'>) {
  const id = ++uid;
  set({ bubbles: [...s.bubbles.filter((x) => x.seat !== b.seat), { ...b, id }] });
  setTimeout(() => set({ bubbles: s.bubbles.filter((x) => x.id !== id) }), 3200);
}
net.onPush = (p) => {
  switch (p.t) {
    case 'table': if (!s.table?.local) onTable(p.evs, p.snap, false); break;
    case 'wait': set({ wait: p.room }); if (p.reason) toast(p.reason, true); break;
    case 'over': if (s.table?.snap.id === p.id) set({ table: { ...s.table, reward: p.reward } }); closeVoice(); break;
    case 'say': bubble(p); sfx.msg(); break;
    case 'voice': void voice?.receive(p.from, p.data); break;
    case 'voiceState': set({ voiceOn: p.on }); void voice?.peers(p.on); break;
    case 'invite': set({ invite: p }); sfx.msg(); break;
    case 'dm': set({ dm: p, unread: s.unread + 1 }); if (!s.stack.some((r) => r.n === 'chat' && r.id === p.msg.from)) { sfx.msg(); toast(`${p.name}: ${p.msg.text.slice(0, 60)}`); } break;
    case 'friends': set({ friendsRev: s.friendsRev + 1 }); void loadUnread(); break;
    case 'tour': set({ tours: { ...s.tours, [p.tour.id]: p.tour } }); break;
    case 'me': set({ me: p.me }); break;
    case 'notice': toast(p.text); break;
    case 'replaced': set({ replaced: true }); break;
  }
};

/* ---------- Masa: onlayn və ya cihazdakı bot ---------- */
let local: Table | null = null;
export function startLocal(rules: Rules, level: Level) {
  local?.destroy();
  const names = ['Usta Rəsul', 'Sənəm', 'Mirzə'], n = rules.mode === '2' ? 2 : rules.mode === '3' ? 3 : 4;
  const me = s.me;
  const t: Table = new Table(`local-${Date.now()}`, rules, [
    { uid: 'me', name: me?.name ?? 'Siz', avatar: me?.avatar ?? 0, rating: me?.ratings[rules.game].rating ?? 1000, bot: null },
    ...names.slice(0, n - 1).map((name, i) => ({ uid: null, name, avatar: i + 4, rating: 1000, bot: level })),
  ], {
    rng: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
    send: (_seat, evs, snap) => { if (local === t) onTable(evs, snap, true); },
    // Son gediş artıq göndərilib, yalnız yekun vəziyyəti bağla
    end: () => { if (local === t) local = null; },
  }, { ranked: false, turnMs: 60000, handPauseMs: 60000 });
  local = t;
  lastLocal = { rules, level };
}
export let lastLocal: { rules: Rules; level: Level } | null = null;
export const table = {
  act(a: Action) {
    if (local) { try { local.play(0, a); } catch (e) { toast((e as Error).message, true); } return; }
    void run(api('act', a)).then((r) => { if (r === undefined) void api('sync', {}).catch(() => {}); });
  },
  ready() { if (local) local.ready(0); else void api('ready', {}).catch(() => {}); },
  close() { if (local) { local.destroy(); local = null; } closeVoice(); set({ table: null, bubbles: [] }); },
  async leave() { if (s.table && !s.table.local && s.table.snap.phase !== 'gameEnd') await run(api('leaveTable', {})); table.close(); },
  say(p: { phrase?: number; emoji?: number }) { if (s.table?.local) bubble({ seat: 0, ...p }); else void run(api('say', p)); },
};
