import type { Ev, Game, Mode, Rules, Action } from './engine.ts';
import type { Snap } from './table.ts';

export const ENTRY = 500, REFUND = 250, START_SILVER = 10000, START_GOLD = 20;
export const AD_SILVER = 500, AD_SECONDS = 6, AD_DAILY = 10, AD_BELOW = 20000;
export const SILVER_PACKS = [{ id: 's1', gold: 10, silver: 5000 }, { id: 's2', gold: 40, silver: 25000 }, { id: 's3', gold: 100, silver: 75000 }] as const;
export const GOLD_PACKS = [{ id: 'g1', gold: 50, price: '1,99 ₼' }, { id: 'g2', gold: 150, price: '4,99 ₼' }, { id: 'g3', gold: 400, price: '9,99 ₼' }] as const;
export const AVATARS = 12;
export const PHRASES = ['Salam!', 'Uğurlar!', 'Əla gediş!', 'Tez ol da', 'Bazara get!', 'Telefon çalır…', 'Beşlik gəldi!', 'Balıq olacaq', 'Halal olsun', 'Sağ ol', 'Bir əl də?', 'Çay gətirin!'];
export const EMOJI = ['👏', '😂', '😮', '😎', '🤔', '😢', '🔥', '🍵', '🎯', '🐟', '📞', '🤝'];
export const LEAGUES = ['Həyət', 'Məhəllə', 'Rayon', 'Şəhər', 'Ölkə'];

export interface Me {
  id: string; name: string; avatar: number; code: string; silver: number; gold: number; xp: number; league: number;
  guest: boolean; cups: number; ratings: Record<Game, { rating: number; games: number; wins: number; dominants: number }>;
}
export interface PublicUser { id: string; name: string; avatar: number; xp: number; league: number; cups: number; online: boolean; ratings: Me['ratings']; friend?: 'none' | 'sent' | 'incoming' | 'friends' }
export interface LobbyRow { id: string; rules: Rules; host: string; players: { name: string; avatar: number; rating: number; uid: string }[]; size: number; private: boolean; mine: boolean }
export interface WaitRoom extends LobbyRow { code: string; isHost: boolean }
export interface HistoryRow { id: string; game: Game; mode: Mode; at: number; ms: number; won: boolean; dominant: boolean; delta: number; scores: number[]; team: number; players: { name: string; team: number }[] }
export interface LeaderRow { rank: number; id: string; name: string; avatar: number; value: number; me: boolean }
export interface TourMatch { a: string | null; b: string | null; winner: 0 | 1 | -1; live: boolean }
export interface TourView {
  id: string; game: Game; size: number; fee: number; status: 'open' | 'live' | 'done'; joined: boolean; out: boolean;
  players: { name: string; avatar: number; bot: boolean; me: boolean }[]; rounds: TourMatch[][]; champion: string | null; startsIn: number | null;
}
export interface Msg { id: number; from: string; to: string; text: string; at: number }
export interface FriendRow extends PublicUser { unread: number; last?: string }
export interface Achievement { key: string; title: string; text: string; goal: number; have: number }

export type Push =
  | { t: 'table'; evs: Ev[]; snap: Snap }
  | { t: 'wait'; room: WaitRoom | null; reason?: string }
  | { t: 'over'; id: string; reward: { xp: number; silver: number; delta: number; achievements: string[] }; /** Revanş mümkündürsə neçə oyunçunun razılığı lazımdır */ rematch: number }
  | { t: 'rematch'; id: string; want: string[]; need: number; off?: string }
  | { t: 'news'; news: News | null }
  | { t: 'say'; seat: number; phrase?: number; emoji?: number }
  | { t: 'voice'; from: number; data: unknown }
  | { t: 'voiceState'; on: boolean[] }
  | { t: 'invite'; from: { id: string; name: string; avatar: number }; table: string; code: string; rules: Rules }
  | { t: 'dm'; msg: Msg; name: string }
  | { t: 'friends' }
  | { t: 'tour'; tour: TourView }
  | { t: 'me'; me: Me }
  | { t: 'notice'; text: string }
  | { t: 'replaced' };

export interface News { id: number; text: string; at: number }
export interface Config { googleClientId: string | null; appleClientId: string | null; iceServers: { urls: string | string[]; username?: string; credential?: string }[]; demoPurchases: boolean; version: string }

/** Sorğu adı → [parametr, cavab] */
export interface Api {
  hello: [{ token?: string }, { me: Me | null; config: Config; table: boolean; news: News | null }];
  guest: [{ name: string; avatar: number }, { token: string; me: Me }];
  oauth: [{ provider: 'google' | 'apple'; idToken: string; nonce: string; name?: string }, { token: string; me: Me }];
  nonce: [Record<string, never>, string];
  profile: [{ name?: string; avatar?: number }, Me];
  deleteAccount: [Record<string, never>, true];
  logout: [Record<string, never>, true];
  lobby: [{ game: Game }, LobbyRow[]];
  quick: [{ game: Game; mode: Mode }, true];
  create: [{ rules: Rules; password: boolean }, true];
  join: [{ id?: string; code?: string }, true];
  leaveWait: [Record<string, never>, true];
  fillBots: [Record<string, never>, true];
  act: [Action, true];
  ready: [Record<string, never>, true];
  sync: [Record<string, never>, boolean];
  rematch: [{ id: string; ok: boolean }, true];
  leaveTable: [Record<string, never>, true];
  say: [{ phrase?: number; emoji?: number }, true];
  voice: [{ to: number; data: unknown }, true];
  voiceState: [{ on: boolean }, true];
  friends: [Record<string, never>, { friends: FriendRow[]; incoming: PublicUser[]; sent: PublicUser[] }];
  friendAdd: [{ code?: string; id?: string }, 'sent' | 'friends'];
  friendSearch: [{ q: string }, PublicUser[]];
  friendAnswer: [{ id: string; ok: boolean }, true];
  friendRemove: [{ id: string }, true];
  block: [{ id: string }, true];
  report: [{ id: string; reason: string }, true];
  invite: [{ id: string }, true];
  dms: [{ id: string; before?: number }, Msg[]];
  dm: [{ id: string; text: string }, Msg];
  user: [{ id: string }, PublicUser];
  leaders: [{ game: Game; period: 'week' | 'month' | 'all'; kind: 'rating' | 'active' }, LeaderRow[]];
  league: [Record<string, never>, { tier: number; endsAt: number; rows: LeaderRow[]; up: number; down: number }];
  history: [Record<string, never>, HistoryRow[]];
  achievements: [Record<string, never>, Achievement[]];
  tours: [{ game: Game }, TourView[]];
  tourJoin: [{ id: string }, true];
  tourLeave: [{ id: string }, true];
  adStart: [Record<string, never>, string];
  adClaim: [{ nonce: string }, Me];
  buySilver: [{ id: string }, Me];
  buyGold: [{ id: string }, Me];
}
