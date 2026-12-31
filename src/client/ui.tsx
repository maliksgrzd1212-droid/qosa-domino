import { useEffect, useRef, useState, type ReactNode } from 'react';
import { back, useStore } from './store.ts';
import { buzz, sfx } from './sound.ts';
import { ART } from './art.tsx';
import { tileSprites } from './three/tiles.ts';

/* ---------- İkonlar ---------- */
const I = {
  play: 'M5 6h6v12H5zM13 6h6v12h-6zM8 9.5v0M16 9.5v0M16 14.5v0M8 14.5v0', friends: 'M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11ZM3 19c.4-3.4 2.8-5.3 6-5.3s5.6 1.9 6 5.3M16 5.2a3 3 0 0 1 0 5.6M18 14.2c1.8.7 2.8 2.4 3 4.8',
  cup: 'M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1.2 4.6 3.4 5M17 6h3c0 3-1.2 4.6-3.4 5M12 14v3M8 20h8M9.5 17h5v3h-5z', shop: 'M4 9h16l-1.3 10H5.3zM8 9c0-3 1.5-5 4-5s4 2 4 5', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6',
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', gear: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.5 2', star: 'M12 3l2.5 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.800 19.4l1.200-6L3.500 9.300l6-.7z', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6',
  bars: 'M5 20v-7h4v7M10 20V5h4v15M15 20v-10h4v10', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', bot: 'M5 9h14v10H5zM12 9V5M12 4v0M9 13.500v0M15 13.500v0M9.500 16.500h5', table: 'M4 7h16v10H4zM9 7v10M15 7v10',
  mic: 'M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3ZM6 11a6 6 0 0 0 12 0M12 17v4', micoff: 'M9 9v2a3 3 0 0 0 5 2.200M15 10V6a3 3 0 0 0-5.800-1M6 11a6 6 0 0 0 9.500 4.900M12 17v4M4 4l16 16', chat: 'M4 5h16v11H11l-5 4v-4H4z',
  send: 'M4 12l16-7-6 16-3-7z', share: 'M12 15V4M8 7.500L12 4l4 3.500M5 12v8h14v-8', flag: 'M6 21V4M6 5h11l-2 4 2 4H6', check: 'M5 12.500l4.500 4.500L19 7', film: 'M4 6h16v12H4zM10 9.500v5l4.500-2.500z', search: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13ZM15.500 15.500L20 20', copy: 'M9 9h10v11H9zM15 9V4H5v11h4', next: 'M9 5l7 7-7 7', swap: 'M4 9h15l-4-4M20 15H5l4 4', chart: 'M4 4v16h16M8 15l3.500-4.500 3 2.500L19 7', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 7.800v0', down: 'M6 9l6 6 6-6', exit: 'M10 4H5v16h5M9 12h11M16 8l4 4-4 4',
} as const;
export function Icon({ n, s = 24 }: { n: keyof typeof I; s?: number }) {
  return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={I[n]} /></svg>;
}
export const Silver = ({ s = 18 }: { s?: number }) => <img className="coin" src={ART.gumus} width={s} height={s} alt="" />;
export const Gold = ({ s = 18 }: { s?: number }) => <img className="coin" src={ART.qizil} width={s} height={s} alt="" />;

/* ---------- Avatar: 12 xalça gölü ---------- */
const PAL = [['#1f8d86', '#f6eedd', '#d98f2b'], ['#24305f', '#f0a63a', '#f6eedd'], ['#a3242f', '#f6eedd', '#24305f'], ['#d98f2b', '#5f1024', '#f6eedd'], ['#3d5a2c', '#f6eedd', '#d98f2b'], ['#6b3a86', '#f6d9a8', '#58c7bd']];
const GOL = ['0011101221012331', '1110123112210310', '0121112323113213', '1012011211230231', '0110122112330333', '1201021132131121', '0012012112321233', '2110101221131031', '0101111231210213', '1021012121320321', '0210211112310313', '1100121013210231'];
export function Avatar({ i, s = 44, cls = '' }: { i: number; s?: number; cls?: string }) {
  const g = GOL[i % 12], p = PAL[(i * 5 + (i > 5 ? 1 : 0)) % 6], cells: ReactNode[] = [];
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const v = +g[Math.min(y, 6 - y) * 4 + Math.min(x, 6 - x)];
    if (v) cells.push(<rect key={y * 7 + x} x={x + 1.5} y={y + 1.5} width="1.02" height="1.02" fill={[p[0], p[1], p[2], p[1]][v]} opacity={v === 3 ? 0.55 : 1} />);
  }
  return <svg className={'avatar ' + cls} width={s} height={s} viewBox="0 0 10 10" aria-hidden="true"><rect width="10" height="10" rx="2.600" fill={p[0]} />{cells}</svg>;
}

/* ---------- Əsas hissələr ---------- */
export function Btn({ children, onClick, kind = 'ghost', disabled, cls = '', label }: { children: ReactNode; onClick?: () => void; kind?: 'tile' | 'teal' | 'ghost' | 'quiet' | 'bad'; disabled?: boolean; cls?: string; label?: string }) {
  return <button type="button" className={`btn ${kind} ${cls}`} disabled={disabled} aria-label={label} onClick={() => { sfx.tap(); buzz(); onClick?.(); }}>{children}</button>;
}
export function Seg<T extends string | number>({ v, set, o, label }: { v: T; set: (v: T) => void; o: readonly (readonly [T, string])[]; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{o.map(([k, t]) => <button type="button" key={k} role="radio" aria-checked={v === k} onClick={() => { buzz(); set(k); }}>{t}</button>)}</div>;
}
export function Toggle({ v, set, title, text }: { v: boolean; set: (v: boolean) => void; title: string; text?: string }) {
  return <button type="button" className="toggle" role="switch" aria-checked={v} onClick={() => { buzz(); set(!v); }}><span><b>{title}</b>{text && <small>{text}</small>}</span><i /></button>;
}
export function Page({ title, children, right, foot }: { title: string; children: ReactNode; right?: ReactNode; foot?: ReactNode }) {
  const deep = useStore((s) => s.stack.length > 1);
  return <section className="page"><header className="bar">{deep && <button type="button" className="round" aria-label="Geri" onClick={() => { buzz(); try { history.back(); } catch { back(); } }}><Icon n="back" /></button>}<h1>{title}</h1>{right}</header><div className="scroll">{children}</div>{foot && <footer className="foot">{foot}</footer>}</section>;
}
export function Sheet({ children, close, title }: { children: ReactNode; close?: () => void; title?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close?.(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  return <div className="shade" onClick={(e) => { if (e.target === e.currentTarget) close?.(); }}><div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>{title && <h2>{title}</h2>}{children}</div></div>;
}
export function Confirm({ title, text, yes, no = 'Qal', onYes, close }: { title: string; text: string; yes: string; no?: string; onYes: () => void; close: () => void }) {
  return <Sheet close={close} title={title}><p>{text}</p><div className="row2"><Btn onClick={close}>{no}</Btn><Btn kind="bad" onClick={() => { close(); onYes(); }}>{yes}</Btn></div></Sheet>;
}
export const Empty = ({ children, act }: { children: ReactNode; act?: ReactNode }) => <div className="empty"><p>{children}</p>{act}</div>;
export const Loading = () => <div className="loading" aria-label="Yüklənir"><i /><i /></div>;

export function useSprites() {
  const [v, set] = useState<string[] | null>(null);
  useEffect(() => { let on = true; tileSprites().then((x) => on && set(x)).catch(() => {}); return () => { on = false; }; }, []);
  return v;
}
export function useLoad<T>(f: () => Promise<T>, deps: unknown[]): [T | null, string | null, () => void] {
  const [v, set] = useState<T | null>(null), [e, err] = useState<string | null>(null), [n, again] = useState(0);
  useEffect(() => { let on = true; err(null); f().then((x) => on && set(x), (x: Error) => on && err(x.message)); return () => { on = false; }; }, [...deps, n]);
  return [v, e, () => again((k) => k + 1)];
}
export const num = (n: number) => n.toLocaleString('az-AZ').replace(/[.,\u00a0]/g, ' ');
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
export const MODE = { '2': '2 nəfər', '3': '3 nəfər', '4': '4 nəfər', '2x2': 'Para 2×2' } as const;
export const GAME = { telefon: 'Telefon 365', d101: '101' } as const;
export async function share(title: string, text: string): Promise<'shared' | 'copied' | 'no'> {
  if (navigator.share) { try { await navigator.share({ title, text }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'no'; } }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'no'; }
}

/** 10 000 → 10k: dar yerdə balans */
export const short = (n: number) => (n < 10000 ? num(n) : n < 1e6 ? `${(Math.floor(n / 100) / 10).toString().replace('.', ',')}k` : `${(Math.floor(n / 1e5) / 10).toString().replace('.', ',')}M`);
/** Reytinqə görə dərəcə */
export const rank = (r: number) => (r < 1050 ? 'Şagird' : r < 1200 ? 'Oyunçu' : r < 1400 ? 'Təcrübəli' : r < 1600 ? 'Usta' : 'Böyük usta');
export const XP = 200;
export const level = (xp: number) => Math.floor(xp / XP) + 1;
