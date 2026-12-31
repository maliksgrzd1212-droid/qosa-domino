import { Capacitor } from '@capacitor/core';
import type { Api, Push } from '../shared/proto.ts';

export const native = Capacitor.isNativePlatform();
const LS = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* yaddaş bağlıdır */ } } };
export { LS };

export function serverUrl(): string {
  const v = LS.get('qosa.server') || (import.meta.env.VITE_SERVER_URL as string | undefined) || '';
  return v || (native || !location.protocol.startsWith('http') ? '' : location.origin);
}
export function setServer(v: string) {
  let s = v.trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//.test(s)) s = (/^(\d+\.){3}\d+|^localhost/.test(s) ? 'http://' : 'https://') + s;
  if (s) new URL(s);
  LS.set('qosa.server', s || null);
}

export type Status = 'offline' | 'connecting' | 'online';
/** Tək WebSocket üzərində sorğu-cavab və serverdən gələn hadisələr. Özü yenidən qoşulur. */
export class Net {
  private ws: WebSocket | null = null;
  private n = 0;
  private wait = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void; t: ReturnType<typeof setTimeout> }>();
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = true;
  status: Status = 'offline';
  onPush: (p: Push) => void = () => {};
  onStatus: (s: Status) => void = () => {};
  onOpen: () => Promise<void> = async () => {};

  constructor() {
    const wake = () => { if (!this.stopped && document.visibilityState === 'visible' && this.status !== 'online') { this.tries = 0; this.open(); } };
    document.addEventListener('visibilitychange', wake);
    addEventListener('online', wake);
  }
  start() { this.stopped = false; this.tries = 0; this.open(); }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.ws?.close(); }
  private set(s: Status) { if (s !== this.status) { this.status = s; this.onStatus(s); } }

  private open() {
    if (this.timer) clearTimeout(this.timer);
    const base = serverUrl();
    if (!base) return this.set('offline');
    if (this.ws && this.ws.readyState <= 1) return;
    this.set('connecting');
    let ws: WebSocket;
    try { ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws'); } catch { return this.retry(); }
    this.ws = ws;
    const slow = setTimeout(() => { if (ws.readyState === 0) ws.close(); }, 8000);
    ws.onopen = async () => {
      clearTimeout(slow);
      try { await this.onOpen(); this.tries = 0; this.set('online'); } catch { ws.close(); }
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as { p?: Push; i?: number; r?: unknown; e?: string };
      if (m.p) return this.onPush(m.p);
      const w = this.wait.get(m.i!);
      if (!w) return;
      this.wait.delete(m.i!); clearTimeout(w.t);
      if (m.e !== undefined) w.no(new Error(m.e)); else w.ok(m.r);
    };
    ws.onclose = (e) => {
      clearTimeout(slow);
      if (this.ws !== ws) return;
      this.ws = null;
      for (const w of this.wait.values()) { clearTimeout(w.t); w.no(new Error('Bağlantı kəsildi')); }
      this.wait.clear();
      if (e.code === 4001 || e.code === 4003) this.stopped = true;
      this.retry();
    };
  }
  private retry() {
    this.set('offline');
    if (this.stopped) return;
    this.timer = setTimeout(() => this.open(), Math.min(8000, 400 * 1.8 ** this.tries++));
  }
  call<K extends keyof Api>(m: K, p: Api[K][0]): Promise<Api[K][1]> {
    return new Promise((ok, no) => {
      if (this.ws?.readyState !== 1) return no(new Error('Serverlə bağlantı yoxdur'));
      const i = ++this.n;
      this.wait.set(i, { ok: ok as (v: unknown) => void, no, t: setTimeout(() => { this.wait.delete(i); no(new Error('Server cavab vermədi')); }, 12000) });
      this.ws.send(JSON.stringify({ i, m, p }));
    });
  }
}
