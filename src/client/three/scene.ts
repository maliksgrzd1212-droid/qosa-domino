import * as THREE from 'three';
import { applyPlays, TILES, type Board, type End, type Placed, type Play, type Game } from '../../shared/engine.ts';
import { layoutBoard, type Slot } from '../../shared/layout.ts';
import { carpetCanvas } from './carpet.ts';
import { contact, environment, makeRenderer, TD, tileMesh, tileQuality } from './tiles.ts';
import { Hand } from './hand.ts';
import { steam, teaPhoto } from './tea.ts';
import { Meter, PIXELS, SHADOW, tier } from '../quality.ts';

const ease = (t: number) => 1 - (1 - t) ** 3;
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
/** Qarışdırma və paylamanın müddəti: server ilk növbəni bundan sonra başladır */
export const DEAL = 3250;
/** Əllərin daşları buraxdığı an, saniyə */
const MIX = 2.36;
const VW = 12; // ekranın eni dünya vahidi ilə
interface Tween { keep?: boolean; at: number; ms: number; f: (k: number) => void; done?: () => void }
export interface Choice { key: string; plays: Play[]; end: End }

/** Oyun masası: xalça, daşlar, işıq. Yalnız nəsə tərpənəndə çəkir ki, batareya getməsin. */
export class TableScene {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(24, 1, 1, 100);
  private carpet: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private group = new THREE.Group();
  private ghosts = new THREE.Group();
  private tiles: THREE.Group[] = [];
  private slots: Slot[] = [];
  private tweens: Tween[] = [];
  private raf = 0;
  private w = 1; private h = 1;
  private insets = { top: 120, bottom: 190, side: 10 };
  private fit = { s: 1, x: 0, y: 0 };
  private board: Board | null = null;
  private choices: Choice[] = [];
  private sun: THREE.DirectionalLight;
  /** Lövhədən kənar daşlar: qarışdırma və paylama */
  private loose = new THREE.Group();
  private eye = new THREE.Vector3();
  private meter = new Meter();
  /** Daşların lakı üstündən sürüşən parıltı */
  private glow = new THREE.PointLight('#fff1cf', 0, 9, 1.4);
  private stale = true; // kölgə xəritəsi yenilənməlidir
  private painted = 0;
  private dead = false;
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private canvas: HTMLCanvasElement, private onLost: () => void = () => {}) {
    this.r = makeRenderer(canvas);
    this.scene.background = new THREE.Color('#1c060c');
    this.scene.environment = environment(this.r); this.scene.environmentIntensity = 0.42;
    this.scene.add(new THREE.HemisphereLight('#ffe9cf', '#3a0a16', 0.55));
    const sun = this.sun = new THREE.DirectionalLight('#ffe2b8', 2.7);
    sun.position.set(-5, 7, 13); sun.castShadow = true;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5;
    // Kölgə yalnız daş tərpənəndə yenidən çəkilir
    this.r.shadowMap.autoUpdate = false;
    this.scene.add(sun, sun.target);
    this.carpet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.25 }));
    this.carpet.receiveShadow = true;
    this.scene.add(this.carpet, this.group, this.loose);
    this.group.add(this.ghosts);
    canvas.addEventListener('webglcontextlost', this.lost);
    if (tier() === 2) this.scene.add(this.glow);
    this.applyTier();
    this.resize();
    if (!this.reduced) { this.armed = this.arm(); this.armed.catch(() => { /* əl yüklənməsə, daşlar yenə qarışır */ }); }
  }
  /** Telefonun gücünə uyğun piksel sıxlığı, kölgə və material */
  applyTier() {
    const t = tier(), sh = this.sun.shadow;
    this.r.setPixelRatio(Math.min(devicePixelRatio, PIXELS[t]));
    this.sun.castShadow = SHADOW[t] > 0;
    if (SHADOW[t] && sh.mapSize.x !== SHADOW[t]) { sh.mapSize.set(SHADOW[t], SHADOW[t]); sh.map?.dispose(); sh.map = null; }
    tileQuality(t === 2);
    if (this.w > 1) this.r.setSize(this.w, this.h, false);
    this.stale = true; this.kick();
  }
  private lost = (e: Event) => { e.preventDefault(); this.onLost(); };

  resize() {
    const b = this.canvas.parentElement!.getBoundingClientRect();
    const w = Math.max(1, Math.round(b.width)), h = Math.max(1, Math.round(b.height));
    if (w === this.w && h === this.h) return;
    const land = w > h;
    this.w = w; this.h = h;
    this.r.setPixelRatio(Math.min(devicePixelRatio, PIXELS[tier()]));
    this.r.setSize(w, h, false);
    const vw = land ? (VW * w) / h : VW, vh = (vw * h) / w;
    this.cam.aspect = w / h;
    const d = vh / 2 / Math.tan((this.cam.fov * Math.PI) / 360), tilt = 0.3;
    this.cam.position.set(0, -Math.sin(tilt) * d, Math.cos(tilt) * d); this.eye.copy(this.cam.position);
    this.cam.far = d * 2; this.cam.near = d * 0.3;
    this.cam.lookAt(0, 0, 0); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    const c = this.sun.shadow.camera, m = Math.max(vw, vh) * 0.62;
    c.left = -m; c.right = m; c.top = m; c.bottom = -m; c.near = 1; c.far = 40; c.updateProjectionMatrix();
    this.stale = true;
    // Xalça ekrana uyğun toxunur: haşiyə həmişə kənarda görünür
    const cw = vw * 1.03, ch = vh * 1.09, per = 176 / VW;
    const cols = Math.round(cw * per), rows = Math.round(ch * per);
    this.carpet.geometry.dispose();
    this.carpet.geometry = new THREE.PlaneGeometry(cw, ch);
    this.carpet.position.y = vh * 0.012;
    this.carpet.material.map?.dispose();
    const t = new THREE.CanvasTexture(carpetCanvas(cols, rows, Math.max(cols, rows) > 300 ? 5 : 6));
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.r.capabilities.getMaxAnisotropy();
    this.carpet.material.map = t; this.carpet.material.needsUpdate = true;
    this.refit(false);
    this.stale = true; this.kick();
  }
  setInsets(i: { top: number; bottom: number; side: number }) { this.insets = i; this.refit(true); this.stale = true; this.kick(); }

  private toPlane(px: number, py: number): THREE.Vector3 {
    const v = new THREE.Vector3((px / this.w) * 2 - 1, 1 - (py / this.h) * 2, 0.5).unproject(this.cam).sub(this.cam.position);
    return v.multiplyScalar(-this.cam.position.z / v.z).add(this.cam.position);
  }
  toScreen(x: number, y: number, z = 0.4): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).applyMatrix4(this.group.matrixWorld).project(this.cam);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h };
  }

  /** Lövhəni HUD ilə əl arasındakı sahəyə sığdır */
  private refit(animate: boolean) {
    const { top, bottom, side } = this.insets;
    const tl = this.toPlane(side, top), tr = this.toPlane(this.w - side, top), bl = this.toPlane(side, this.h - bottom), br = this.toPlane(this.w - side, this.h - bottom);
    const x0 = Math.max(tl.x, bl.x), x1 = Math.min(tr.x, br.x), y0 = bl.y, y1 = tl.y;
    const all = [...this.slots, ...this.ghosts.children.map((g) => g.userData.slot as Slot)];
    let s = 1.35, cx = 0, cy = 0;
    if (all.length) {
      const a = Math.min(...all.map((q) => q.x - q.w / 2)) - 0.25, b = Math.max(...all.map((q) => q.x + q.w / 2)) + 0.25;
      const c = Math.min(...all.map((q) => q.y - q.h / 2)) - 0.25, d = Math.max(...all.map((q) => q.y + q.h / 2)) + 0.25;
      s = Math.min(1.35, (x1 - x0) / (b - a), (y1 - y0) / (d - c)); cx = (a + b) / 2; cy = (c + d) / 2;
    }
    const to = { s, x: (x0 + x1) / 2 - cx * s, y: (y0 + y1) / 2 - cy * s }, from = { ...this.fit };
    const set = (k: number) => {
      this.fit = { s: from.s + (to.s - from.s) * k, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
      this.group.scale.setScalar(this.fit.s); this.group.position.set(this.fit.x, this.fit.y, 0); this.group.updateMatrixWorld();
    };
    this.tweens = this.tweens.filter((t) => t.f !== this.fitF);
    if (!animate || this.reduced) return set(1);
    this.fitF = (k) => set(smooth(k));
    this.tween(460, this.fitF);
  }
  private fitF: (k: number) => void = () => {};

  private pose(g: THREE.Group, s: Slot, p: Placed) {
    g.position.set(s.x, s.y, 0);
    // Şəkildə [a] yuxarıdadır. "inner" yarı zəncirə baxmalıdır
    const [a] = TILES[p.tile];
    const dir = Math.atan2(s.dy, s.dx);
    let z: number;
    if (p.double) z = s.w > s.h ? Math.PI / 2 : 0;
    else z = a === p.inner ? dir + Math.PI / 2 : dir - Math.PI / 2;
    g.rotation.set(0, 0, z);
  }

  /** Vəziyyəti göstər. `from`: yeni daşların gəldiyi ekran nöqtəsi. */
  setBoard(board: Board, from: { x: number; y: number } | null, onLand?: (i: number) => void) {
    const prev = this.board;
    const same = prev && board.order.length >= prev.order.length && prev.order.every((p, i) => p.tile === board.order[i].tile && p.end === board.order[i].end);
    if (!same) { this.tiles.forEach((t) => this.group.remove(t)); this.tiles = []; this.tweens = this.tweens.filter((t) => t.keep); this.moving.clear(); }
    this.board = board;
    this.slots = layoutBoard(board).slots;
    const start = this.tiles.length;
    board.order.forEach((p, i) => {
      const s = this.slots[i];
      if (i < start) { if (!this.busy(i)) this.pose(this.tiles[i], s, p); return; }
      const g = tileMesh(p.tile), blob = contact();
      g.add(blob);
      this.pose(g, s, p);
      this.tiles.push(g); this.group.add(g);
      if (from && !this.reduced) {
        const o = this.toPlane(from.x, from.y), to = g.position.clone(), rz = g.rotation.z;
        const a = o.clone().sub(this.group.position).divideScalar(this.fit.s);
        const spin = (i % 2 ? 1 : -1) * 0.9;
        g.visible = false;
        let hit = false;
        // Qövslə uçur, düz oturmazdan əvvəl bir kənarı ilə dəyir və yatır
        this.tween(520, (k) => {
          g.visible = true;
          const e = Math.min(1, k / 0.66), q = smooth(e), b = k > 0.66 ? (k - 0.66) / 0.34 : 0, rock = b ? Math.exp(-b * 4) * Math.cos(b * 9) * 0.1 : 0;
          g.position.set(a.x + (to.x - a.x) * q, a.y + (to.y - a.y) * q, b ? Math.abs(rock) * 0.9 * (1 - b) : Math.sin(e ** 1.25 * Math.PI) * 2.9 + (1 - e) * 0.4);
          g.rotation.set((1 - q) * -0.55 + rock * (1 - b), rock * 0.6 * (1 - b), rz + (1 - q) * spin);
          blob.visible = e >= 1;
          if (b && !hit) { hit = true; this.jolt(i); onLand?.(i); }
        }, (i - start) * 150, () => { if (!hit) onLand?.(i); this.pose(g, this.slots[i] ?? s, p); blob.visible = true; }, i);
      } else onLand?.(i);
    });
    this.refit(!!from);
    this.stale = true; this.kick();
  }
  private moving = new Set<number>();
  private busy(i: number) { return this.moving.has(i); }

  /** Seçilmiş daş üçün mümkün yerlər */
  setChoices(choices: Choice[], game: Game) {
    this.ghosts.clear(); this.choices = choices;
    if (this.board?.order.length) for (const c of choices) {
      const b = applyPlays(this.board, c.plays, game);
      const all = layoutBoard(b).slots;
      c.plays.forEach((_, k) => {
        const s = all[this.board!.order.length + k];
        const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w * 0.94, s.h * 0.94), new THREE.MeshBasicMaterial({ map: ghostTex(s.w > s.h), transparent: true, depthWrite: false, toneMapped: false }));
        m.position.set(s.x, s.y, 0.02); m.userData = { slot: s, key: c.key };
        this.ghosts.add(m);
      });
    }
    this.refit(true);
    this.kick();
  }
  /** Ekran nöqtəsinə ən yaxın yer (barmaq üçün geniş sahə) */
  pick(x: number, y: number, radius = 46): string | null {
    let best: string | null = null, bd = radius;
    for (const g of this.ghosts.children) {
      const s = g.userData.slot as Slot, a = this.toScreen(s.x - s.w / 2, s.y - s.h / 2, 0), b = this.toScreen(s.x + s.w / 2, s.y + s.h / 2, 0);
      const dx = Math.max(Math.min(a.x, b.x) - x, 0, x - Math.max(a.x, b.x)), dy = Math.max(Math.min(a.y, b.y) - y, 0, y - Math.max(a.y, b.y));
      const d = Math.hypot(dx, dy);
      if (d < bd) { bd = d; best = g.userData.key; }
    }
    return best;
  }
  /** Yerin ekrandakı mərkəzi (test və köməkçi texnologiya üçün) */
  choicesAt() { return this.ghosts.children.map((g) => ({ key: g.userData.key as string, ...this.toScreen((g.userData.slot as Slot).x, (g.userData.slot as Slot).y, 0) })); }
  hover(key: string | null) { for (const g of this.ghosts.children) (g as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>).material.color.set(key && g.userData.key === key ? '#ffd58a' : '#ffffff'); this.kick(); }
  slotAt(i: number) { const s = this.slots[i]; return s ? this.toScreen(s.x, s.y) : null; }

  /** Yeni daş düşəndə yanındakılar yüngülcə titrəyir */
  private jolt(i: number) {
    const s = this.slots[i]; if (!s) return;
    this.slots.forEach((q, j) => {
      const d = Math.hypot(q.x - s.x, q.y - s.y), g = this.tiles[j];
      if (j === i || d > 4.2 || !g || this.busy(j)) return;
      const p = 0.13 * (1 - d / 4.4);
      this.tween(200, (k) => { g.position.z = Math.sin(k * Math.PI) * p; }, d * 14, () => { g.position.z = 0; });
    });
  }

  /** Sağ və sol əl. Modellər və şeyderlər hazır olandan sonra dolur. */
  private hands: Hand[] = [];
  private armed: Promise<void> = Promise.resolve();
  /** Əlləri yüklə və şeyderlərini əvvəlcədən yığ ki, ilk görünəndə kadr ilişməsin */
  private async arm() {
    const pair = await Hand.pair(); if (this.dead) return;
    pair.forEach((h, i) => { h.pose(0); h.root.position.set(i ? -3 : 3, 0, -30); this.scene.add(h.root); });
    try { await this.r.compileAsync(this.scene, this.cam); } catch { /* ilk kadrda yığılacaq */ }
    if (this.dead) return;
    this.stale = true; this.r.shadowMap.needsUpdate = this.sun.castShadow; this.r.render(this.scene, this.cam);
    for (const h of pair) this.scene.remove(h.root);
    this.hands = pair;
  }
  private dealing = 0;
  /** Daşlar üzüaşağı çevrilir, iki əl girib onları masada dairəvi sürüyərək qarışdırır, sonra yerlərə paylanır. `go` səhnə həqiqətən başlayanda çağırılır. */
  deal(seats: { x: number; y: number }[], go: () => void = () => {}) {
    this.loose.clear();
    const old = this.tiles, turn = ++this.dealing; this.tiles = []; this.board = null; this.tweens = this.tweens.filter((t) => t.keep); this.moving.clear();
    if (this.reduced || !seats.length) { old.forEach((g) => this.group.remove(g)); go(); return; }
    const start = () => { if (!this.dead && turn === this.dealing) { this.mix(old, seats); go(); } };
    if (this.hands.length) start();
    // Zəif şəbəkədə oyun əli sonsuz gözləmir
    else void Promise.race([this.armed, new Promise((ok) => setTimeout(ok, 1800))]).then(start, start);
  }
  private mix(old: THREE.Group[], seats: { x: number; y: number }[]) {
    const { top, bottom } = this.insets, c = this.toPlane(this.w / 2, (top + this.h - bottom) / 2), N = Math.max(old.length, tier() ? 28 : 20), s0 = this.fit.s, S = 0.86;
    const to = seats.map((p) => this.toPlane(p.x, p.y)), low = this.toPlane(this.w / 2, this.h).y - 7;
    const P = Array.from({ length: N }, (_, i) => {
      const g = old[i] ?? tileMesh(i % 28), was = !!old[i], a = i * 2.4, R = 0.5 + Math.sqrt(i / N) * 3.7;
      const from = was ? g.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(c.x + Math.cos(a) * 10, c.y + Math.sin(a) * 12, 0);
      if (was) for (const b of g.children.slice(2)) g.remove(b);
      const under = contact(); under.rotation.y = Math.PI; under.position.z = TD - 0.012; g.add(under);
      if (!was) g.visible = false;
      this.loose.add(g);
      return { g, was, from, rz: g.rotation.z, x: Math.cos(a) * R, y: Math.sin(a) * R * 0.9, r: (i * 1.7) % 6.28, vx: 0, vy: 0, w: 0, z: 0, lift: (i % 3) * 0.05 };
    });
    // Əllərin yolu: aşağıdan girir, bir-birinə əks dairələr cızır, geri çəkilir. side: 1 sağ, -1 sol
    const path = (t: number, side: number) => {
      const late = side < 0 ? 0.1 : 0, u = Math.min(1, Math.max(0, (t - 0.6) / (MIX - 0.6))), a = -1.1 + u * Math.PI * 4.6 + (side < 0 ? Math.PI : 0);
      const en = 1 - smooth((t - 0.2 - late) / 0.44), ex = smooth((t - MIX + 0.08 + late) / 0.42), off = en + ex;
      return { x: side * (2.0 + Math.cos(a) * 1.0 + off * 1.2), y: Math.sin(a) * 1.55 - 0.5 + off * (low - c.y), on: off < 0.45, rot: side * (0.3 + Math.cos(a) * 0.14 - off * 0.12), lift: off };
    };
    const SIDES = [1, -1];
    this.hands.forEach((h) => { h.root.visible = false; this.scene.add(h.root); });
    let sim = 0.5; const prev = SIDES.map((s) => path(sim, s));
    const step = (dt: number) => {
      sim += dt;
      SIDES.forEach((side, n) => {
        const h = path(sim, side), hx = (h.x - prev[n].x) / dt, hy = (h.y - prev[n].y) / dt; prev[n] = h;
        if (!h.on) return;
        for (const p of P) {
          // Ovuc və barmaqlar altındakı daşı özü ilə sürüyür, kənardakını itələyir
          const dx = p.x - h.x, dy = (p.y - h.y - 0.7) / 1.5, d = Math.hypot(dx, dy), f = Math.max(0, 1 - d / 2);
          if (f) { const k = Math.min(1, dt * 15 * f); p.vx += (hx * 0.85 - p.vx) * k; p.vy += (hy * 0.85 - p.vy) * k; p.w += (dx * hy - dy * hx) * f * dt * 2.4; }
        }
      });
      for (const p of P) { const lim = Math.hypot(p.x / 4.5, p.y / 5); if (lim > 1) { p.vx -= p.x * dt * 9 * (lim - 0.8); p.vy -= p.y * dt * 9 * (lim - 0.8); } }
      for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
        const p = P[i], q = P[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 0.01, o = 1.16 - d;
        if (o <= 0) continue;
        const k = o * 0.16, nx = dx / d, ny = dy / d, v = ((q.vx - p.vx) * nx + (q.vy - p.vy) * ny) * 0.3;
        p.x -= nx * k; p.y -= ny * k; q.x += nx * k; q.y += ny * k;
        if (v < 0) { p.vx += nx * v; p.vy += ny * v; q.vx -= nx * v; q.vy -= ny * v; p.w += v * 0.5; q.w -= v * 0.4; }
      }
      const fr = Math.exp(-dt * 5);
      for (const p of P) { p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.w * dt; p.vx *= fr; p.vy *= fr; p.w *= fr; }
    };
    const T = DEAL / 1000, hands = this.hands;
    this.tween(DEAL, (k) => {
      const t = k * T;
      while (sim < Math.min(t, MIX + 0.2)) step(1 / 90);
      hands.forEach((hand, n) => {
        const h = path(t, SIDES[n]); hand.root.visible = t > 0.18 && t < MIX + 0.44;
        hand.root.position.set(c.x + h.x, c.y + h.y, 1.18 + n * 0.06 + h.lift * 1.5); hand.root.rotation.set(-0.05 - h.lift * 0.12, 0, h.rot); hand.pose(t + n * 0.4);
      });
      P.forEach((p, i) => {
        const q = smooth(t / 0.5), f = smooth((t - MIX - 0.2 - (i / N) * 0.28) / 0.32), aim = to[i % to.length], flip = p.was ? q : 1, s = (s0 + (S - s0) * q) * (1 - f * 0.3);
        let x = p.from.x + (c.x + p.x - p.from.x) * q, y = p.from.y + (c.y + p.y - p.from.y) * q;
        x += (aim.x - x) * f; y += (aim.y - y) * f;
        p.g.visible = f < 1;
        p.g.position.set(x, y, flip * TD * s + Math.sin(q * Math.PI) * (p.was ? 1.3 : 0.3) + p.lift * q * (1 - f) + Math.sin(f * Math.PI) * 1.2);
        p.g.scale.setScalar(s); p.g.rotation.set(0, flip * Math.PI, (p.was ? p.rz * (1 - q) : 0) + p.r * q);
      });
    }, 0, () => { for (const p of P) this.loose.remove(p.g); for (const h of hands) this.scene.remove(h.root); }, undefined, true);
  }

  /** Lövhədəki daşları növbə ilə tərpədir, sonda öz yerinə qoyur */
  private each(ms: number, step: number, f: (g: THREE.Group, k: number, i: number, s: Slot) => void) {
    this.tiles.forEach((g, i) => { const s = this.slots[i], p = this.board!.order[i]; if (!this.busy(i)) this.tween(ms, (k) => { this.pose(g, s, p); f(g, k, i, s); }, i * step, () => this.pose(g, s, p), i); });
  }
  /** Əl qazanıldı: daşlar növbə ilə tullanıb fırlanır */
  hop() { this.glint(); if (!this.reduced) this.each(560, 34, (g, k) => { g.position.z = Math.sin(k * Math.PI) * 1.1; g.rotation.y = smooth(k) * Math.PI * 2; }); }
  /** Balıq: zəncir suda üzən balıq kimi dalğalanır */
  fish() {
    if (this.reduced) return;
    this.each(1900, 0, (g, k, i) => { const e = Math.sin(k * Math.PI), a = k * 15 - i * 0.62; g.position.z = (Math.sin(a) + 1) * 0.3 * e; g.position.y += Math.cos(a) * 0.16 * e; g.rotation.x = Math.cos(a) * 0.3 * e; });
    this.ring('#58e2d6', 2, 1500);
  }
  /** 35 xal: zərbə dalğası daşları mərkəzdən itələyir, kamera silkələnir */
  knockout() {
    const o = this.slots[this.slots.length - 1]; if (this.reduced || !o) return;
    this.each(900, 0, (g, k, _, s) => {
      const dx = s.x - o.x, dy = s.y - o.y, d = Math.hypot(dx, dy) || 1, t = Math.max(0, k - d * 0.022), e = Math.exp(-t * 5) * Math.sin(Math.min(1, t * 1.6) * Math.PI);
      if (t <= 0 || t * 1.6 >= 1) return;
      g.position.x += (dx / d) * e * 0.8; g.position.y += (dy / d) * e * 0.8; g.position.z = e * 2.2; g.rotation.x += e * 0.9 * (dy / d); g.rotation.y += e * 0.9 * (dx / d);
    });
    this.ring('#ffb648', 1, 700); this.ring('#fff0c8', 1, 950);
    this.shake(0.5);
    this.seeds(tier() ? 70 : 30, false);
  }
  /** Oyun qazanıldı: nar dənələri və qızıl yağır */
  win() { if (this.reduced) return; this.hop(); this.seeds(tier() === 2 ? 130 : tier() ? 80 : 40, true); }

  /** İşıq zolağı lövhənin üstündən keçir */
  glint() {
    if (this.reduced || !this.glow.parent) return;
    const a = this.toPlane(0, this.h * 0.25), b = this.toPlane(this.w, this.h * 0.7);
    this.tween(850, (k) => { const q = smooth(k); this.glow.position.set(a.x + (b.x - a.x) * q, a.y + (b.y - a.y) * q, 3.4); this.glow.intensity = Math.sin(k * Math.PI) * 34; }, 0, () => { this.glow.intensity = 0; }, undefined, true);
  }
  private shake(p: number) { this.tween(520, (k) => { const e = (1 - k) ** 2 * p; this.cam.position.set(this.eye.x + Math.sin(k * 47) * e, this.eye.y + Math.cos(k * 39) * e, this.eye.z); }, 0, () => { this.cam.position.copy(this.eye); }, undefined, true); }
  private ring(color: string, n: number, ms: number) {
    const o = this.slots[this.slots.length - 1]; if (!o) return;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: ringTex(), color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
      m.position.set(o.x, o.y, 0.03); m.visible = false; this.group.add(m);
      this.tween(ms, (k) => { m.visible = true; m.scale.setScalar(0.4 + ease(k) * 9); m.material.opacity = (1 - k) ** 1.4 * 0.8; }, i * 260, () => { this.group.remove(m); m.geometry.dispose(); m.material.dispose(); }, undefined, true);
    }
  }
  /** Nar dənələri: yuxarıdan yağır, ya da son daşdan səpələnir. Yerə düşüb bir dəfə sıçrayır. */
  private seeds(n: number, rain: boolean) {
    const geo = new THREE.SphereGeometry(0.15, 10, 8); geo.scale(0.78, 1.2, 0.78);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.16, envMapIntensity: 1.5 }), mesh = new THREE.InstancedMesh(geo, mat, n);
    const c = [new THREE.Color('#e0123f'), new THREE.Color('#a80a2c'), new THREE.Color('#ffb648')], o = this.slots[this.slots.length - 1], at = o ? new THREE.Vector3(o.x, o.y, 0).applyMatrix4(this.group.matrixWorld) : new THREE.Vector3();
    const tl = this.toPlane(0, 0), br = this.toPlane(this.w, this.h), R = Math.random;
    const p = Array.from({ length: n }, (_, i) => {
      mesh.setColorAt(i, c[i % 5 === 0 ? 2 : i % 2]);
      const a = R() * 6.28, v = 1.5 + R() * 5;
      return rain ? { x: tl.x + R() * (br.x - tl.x), y: br.y + R() * (tl.y - br.y), z: 9 + R() * 12, vx: R() - 0.5, vy: R() - 0.5, vz: 0, s: 0.7 + R() * 0.7, r: R() * 6 }
        : { x: at.x, y: at.y, z: 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 6 + R() * 7, s: 0.6 + R() * 0.7, r: R() * 6 };
    });
    mesh.castShadow = tier() === 2; mesh.frustumCulled = false; this.scene.add(mesh);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), G = 17, S = rain ? 3.4 : 2.2;
    this.tween(S * 1000, (k) => {
      const t = k * S, gone = 1 - smooth((k - 0.82) / 0.18);
      p.forEach((x, i) => {
        // Yerə dəymə anı, sonra yarı sürətlə bir sıçrayış
        const h = (x.vz + Math.sqrt(x.vz ** 2 + 2 * G * x.z)) / G, u = (G * h - x.vz) * 0.32, h2 = (2 * u) / G, tt = Math.min(t, h + h2);
        const z = t < h ? x.z + x.vz * t - (G * t * t) / 2 : t < h + h2 ? u * (t - h) - (G * (t - h) ** 2) / 2 : 0;
        const sp = x.r + tt * 7; e.set(sp, sp * 0.7, x.r);
        m.compose(pos.set(x.x + x.vx * tt, x.y + x.vy * tt, z + 0.1), q.setFromEuler(e), sc.setScalar(x.s * gone)); mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }, 0, () => { this.scene.remove(mesh); mesh.dispose(); geo.dispose(); mat.dispose(); }, undefined, true);
  }

  /** Xal yazanda uclardakı daşlar bir anlıq qalxır */
  celebrate(ends: number[]) {
    if (this.reduced) return;
    this.glint();
    for (const i of ends) { const g = this.tiles[i]; if (g && !this.busy(i)) this.tween(420, (k) => { g.position.z = Math.sin(k * Math.PI) * 0.55; }, 0, () => { g.position.z = 0; }); }
  }

  private tween(ms: number, f: (k: number) => void, delay = 0, done?: () => void, tile?: number, keep = false) {
    if (tile !== undefined) this.moving.add(tile);
    this.tweens.push({ keep, at: performance.now() + delay, ms, f, done: () => { if (tile !== undefined) this.moving.delete(tile); done?.(); } });
    this.kick();
  }
  private kick() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.frame); }
  private frame = () => {
    this.raf = 0;
    const now = performance.now();
    const run = this.tweens;
    // Yalnız yer işarəsi sayrışırsa saniyədə 30 kadr bəsdir
    if (!run.length && !this.stale && this.ghosts.children.length && now - this.painted < 30) { this.meter.pause(); return this.kick(); }
    this.painted = now;
    if (run.length || this.stale) { this.r.shadowMap.needsUpdate = this.sun.castShadow; this.stale = false; }
    this.tweens = [];
    const keep: Tween[] = [];
    for (const t of run) {
      const k = (now - t.at) / t.ms;
      if (k < 0) { keep.push(t); continue; }
      t.f(Math.min(1, k));
      if (k < 1) keep.push(t); else t.done?.();
    }
    this.tweens = [...keep, ...this.tweens];
    let pulse = false;
    for (const g of this.ghosts.children) { (g as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>).material.opacity = this.reduced ? 0.85 : 0.68 + Math.sin(now / 210) * 0.24; pulse = !this.reduced; }
    this.r.render(this.scene, this.cam);
    if (!run.length) this.meter.pause(); else if (this.meter.tick(now)) this.applyTier();
    if (this.tweens.length || pulse) this.kick();
  };
  get hasChoices() { return this.choices.length > 0; }
  dispose() {
    cancelAnimationFrame(this.raf); this.dead = true;
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.carpet.geometry.dispose(); this.carpet.material.map?.dispose(); this.carpet.material.dispose();
    this.r.dispose();
  }
}

let rt: THREE.CanvasTexture | undefined;
/** Kənarları əriyən halqa */
function ringTex() {
  return (rt ??= (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!, q = g.createRadialGradient(128, 128, 60, 128, 128, 127);
    q.addColorStop(0, '#fff0'); q.addColorStop(0.72, '#ffffff38'); q.addColorStop(0.9, '#fff'); q.addColorStop(0.95, '#ffffffb0'); q.addColorStop(1, '#fff0');
    g.fillStyle = q; g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  })());
}
const gt: Record<string, THREE.CanvasTexture> = {};
function ghostTex(wide: boolean) {
  return (gt[String(wide)] ??= (() => {
    const c = document.createElement('canvas'); c.width = wide ? 256 : 128; c.height = wide ? 128 : 256;
    const g = c.getContext('2d')!;
    g.beginPath(); g.roundRect(7, 7, c.width - 14, c.height - 14, 18);
    g.fillStyle = 'rgba(88,226,214,.34)'; g.fill(); g.lineWidth = 9; g.strokeStyle = '#8ff5ea'; g.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })());
}

/** Ana səhifədəki natürmort: xalça, telefon düzülüşü və armudu stəkan */
const TEA = { x: 1.42, y: -3.0 };
export function renderHero(canvas: HTMLCanvasElement): () => void {
  const r = makeRenderer(canvas);
  const s = new THREE.Scene();
  s.background = new THREE.Color('#2c0a14'); s.environment = environment(r); s.environmentIntensity = 0.5;
  s.fog = new THREE.Fog('#2c0a14', 15, 27);
  const sun = new THREE.DirectionalLight('#ffd9a0', 3.6);
  sun.position.set(-7, 4, 7); sun.castShadow = tier() > 0; sun.shadow.mapSize.setScalar(SHADOW[tier()] || 512); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 30 });
  s.add(sun, new THREE.HemisphereLight('#ffe6c8', '#4a0d1c', 0.5));
  const t = new THREE.CanvasTexture(carpetCanvas(180, 240, 6)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = r.capabilities.getMaxAnisotropy();
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(17, 22.6), new THREE.MeshStandardMaterial({ map: t, roughness: 1, envMapIntensity: 0.25 }));
  rug.receiveShadow = true; rug.position.set(1, 3, 0); s.add(rug);
  const put = (a: number, b: number, x: number, y: number, z: number, rot: number) => {
    const m = tileMesh(TILES.findIndex(([p, q]) => p === Math.min(a, b) && q === Math.max(a, b)));
    m.position.set(x, y, z); m.rotation.z = rot; s.add(m); return m;
  };
  const H = Math.PI / 2;
  // 5-5 telefon: uclar 6+4+… düzgün domino düzülüşüdür
  put(5, 5, -0.2, 0, 0, 0); put(5, 6, 1.33, 0, 0, H); put(4, 5, -1.73, 0, 0, H);
  put(3, 5, -0.2, 2.02, 0, 0); put(5, 0, -0.2, -2.02, 0, Math.PI * 0); put(6, 6, 2.88, 0, 0, 0); put(4, 2, -3.79, 0, 0, -H);
  const lean = put(6, 1, 3.3, 3.0, 0.05, 0.5); lean.rotation.x = 0.1;
  put(2, 2, -3.2, -2.7, 0, 0.7);
  const tea = teaPhoto(() => { if (!raf) draw(); }); tea.position.set(TEA.x, TEA.y, 0); s.add(tea);
  const mist = steam(); mist.position.set(TEA.x, TEA.y, 0); s.add(mist);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.5, 60);
  let raf = 0; const t0 = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seen = true, last = 0, wide = 0; // enli lövhədə daşlar sağa çəkilir ki, loqoya yer qalsın
  const draw = (now = performance.now()) => {
    raf = 0;
    const live = !still && tier() > 0 && seen;
    if (live && now - t0 > 1600 && now - last < 31) { raf = requestAnimationFrame(draw); return; }
    last = now;
    const T = (now - t0) / 1000, d = still ? 0 : Math.min(1, T / 4);
    mist.material.uniforms.t.value = still ? 7 : T + 7;
    const k = still ? 1 : Math.min(1, (performance.now() - t0) / 1500), e = 1 - (1 - k) ** 4;
    cam.position.set(-1.6 + (1 - e) * 2.4 + Math.sin(T * 0.28) * 0.55 * d, -10.2 - (1 - e) * 1.4, 8.6 + (1 - e) * 3); cam.up.set(0, 0, 1); cam.position.x -= wide; cam.lookAt(-wide, 0.15 + wide * 0.35, 0.2);
    tea.quaternion.copy(cam.quaternion); mist.quaternion.copy(cam.quaternion);
    r.render(s, cam);
    if (k < 1 || live) raf = requestAnimationFrame(draw);
  };
  const size = () => {
    const b = canvas.parentElement!.getBoundingClientRect(); if (!b.width) return;
    r.setPixelRatio(Math.min(devicePixelRatio, PIXELS[tier()])); r.setSize(b.width, b.height, false);
    cam.aspect = b.width / b.height; wide = Math.max(0, Math.min(1.5, (cam.aspect - 1.2) * 2.4)); cam.fov = Math.min(46, 30 * Math.max(1, 1.25 / cam.aspect)); cam.updateProjectionMatrix();
    cancelAnimationFrame(raf); draw();
  };
  const ro = new ResizeObserver(size); ro.observe(canvas.parentElement!); size();
  const io = new IntersectionObserver(([x]) => { seen = x.isIntersecting; if (seen && !raf) draw(); }); io.observe(canvas);
  return () => { seen = false; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); t.dispose(); r.dispose(); };
}
