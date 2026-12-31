import * as THREE from 'three';
import { applyPlays, TILES, type Board, type End, type Placed, type Play, type Game } from '../../shared/engine.ts';
import { layoutBoard, type Slot } from '../../shared/layout.ts';
import { carpetCanvas } from './carpet.ts';
import { environment, makeRenderer, teaGlass, tileMesh } from './tiles.ts';

const ease = (t: number) => 1 - (1 - t) ** 3;
const VW = 12; // ekranın eni dünya vahidi ilə
interface Tween { at: number; ms: number; f: (k: number) => void; done?: () => void }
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
  private tint = new Map<number, number>();
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private canvas: HTMLCanvasElement, private onLost: () => void = () => {}) {
    this.r = makeRenderer(canvas);
    this.scene.background = new THREE.Color('#1c060c');
    this.scene.environment = environment(this.r); this.scene.environmentIntensity = 0.42;
    this.scene.add(new THREE.HemisphereLight('#ffe9cf', '#3a0a16', 0.55));
    const sun = this.sun = new THREE.DirectionalLight('#ffe2b8', 2.7);
    sun.position.set(-5, 7, 13); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5;
    this.scene.add(sun, sun.target);
    this.carpet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.25 }));
    this.carpet.receiveShadow = true;
    this.scene.add(this.carpet, this.group);
    this.group.add(this.ghosts);
    canvas.addEventListener('webglcontextlost', this.lost);
    this.resize();
  }
  private lost = (e: Event) => { e.preventDefault(); this.onLost(); };

  resize() {
    const b = this.canvas.parentElement!.getBoundingClientRect();
    const w = Math.max(1, Math.round(b.width)), h = Math.max(1, Math.round(b.height));
    if (w === this.w && h === this.h) return;
    const land = w > h;
    this.w = w; this.h = h;
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.setSize(w, h, false);
    const vw = land ? (VW * w) / h : VW, vh = (vw * h) / w;
    this.cam.aspect = w / h;
    const d = vh / 2 / Math.tan((this.cam.fov * Math.PI) / 360), tilt = 0.2;
    this.cam.position.set(0, -Math.sin(tilt) * d, Math.cos(tilt) * d);
    this.cam.far = d * 2; this.cam.near = d * 0.3;
    this.cam.lookAt(0, 0, 0); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
    const c = this.sun.shadow.camera, m = Math.max(vw, vh) * 0.62;
    c.left = -m; c.right = m; c.top = m; c.bottom = -m; c.near = 1; c.far = 40; c.updateProjectionMatrix();
    this.sun.shadow.needsUpdate = true;
    // Xalça ekrana uyğun toxunur: haşiyə həmişə kənarda görünür
    const cw = vw * 1.0, ch = vh * 1.045, per = 176 / VW;
    const cols = Math.round(cw * per), rows = Math.round(ch * per);
    this.carpet.geometry.dispose();
    this.carpet.geometry = new THREE.PlaneGeometry(cw, ch);
    this.carpet.position.y = vh * 0.004;
    this.carpet.material.map?.dispose();
    const t = new THREE.CanvasTexture(carpetCanvas(cols, rows, Math.max(cols, rows) > 300 ? 5 : 6));
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.r.capabilities.getMaxAnisotropy();
    this.carpet.material.map = t; this.carpet.material.needsUpdate = true;
    this.refit(false);
    this.kick();
  }
  setInsets(i: { top: number; bottom: number; side: number }) { this.insets = i; this.refit(true); this.kick(); }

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
    this.fitF = (k) => set(ease(k));
    this.tween(380, this.fitF);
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
    if (!same) { this.tiles.forEach((t) => this.group.remove(t)); this.tiles = []; this.tweens = []; this.tint.clear(); }
    this.board = board;
    this.slots = layoutBoard(board).slots;
    const start = this.tiles.length;
    board.order.forEach((p, i) => {
      const s = this.slots[i];
      if (i < start) { if (!this.busy(i)) this.pose(this.tiles[i], s, p); return; }
      const g = tileMesh(p.tile);
      this.pose(g, s, p);
      this.tiles.push(g); this.group.add(g);
      if (from && !this.reduced) {
        const o = this.toPlane(from.x, from.y), to = g.position.clone(), rz = g.rotation.z;
        const a = o.clone().sub(this.group.position).divideScalar(this.fit.s);
        const spin = (i % 2 ? 1 : -1) * 0.9;
        g.visible = false;
        this.tween(330, (k) => {
          g.visible = true;
          const e = k < 0.78 ? (k / 0.78) : 1;
          const q = e * e * (3 - 2 * e);
          const z = k < 0.78 ? Math.sin(e * Math.PI) * 2.6 + (1 - e) * 0.4 : Math.sin(((k - 0.78) / 0.22) * Math.PI) * 0.07;
          g.position.set(a.x + (to.x - a.x) * q, a.y + (to.y - a.y) * q, z);
          g.rotation.set((1 - q) * -0.5, 0, rz + (1 - q) * spin);
        }, (i - start) * 130, () => onLand?.(i), i);
      } else onLand?.(i);
    });
    this.refit(!!from);
    this.kick();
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

  /** Xal yazanda uclardakı daşlar bir anlıq qalxır */
  celebrate(ends: number[]) {
    if (this.reduced) return;
    for (const i of ends) { const g = this.tiles[i]; if (g && !this.busy(i)) this.tween(420, (k) => { g.position.z = Math.sin(k * Math.PI) * 0.55; }, 0, () => { g.position.z = 0; }); }
  }

  private tween(ms: number, f: (k: number) => void, delay = 0, done?: () => void, tile?: number) {
    if (tile !== undefined) this.moving.add(tile);
    this.tweens.push({ at: performance.now() + delay, ms, f, done: () => { if (tile !== undefined) this.moving.delete(tile); done?.(); } });
    this.kick();
  }
  private kick() { if (!this.raf) this.raf = requestAnimationFrame(this.frame); }
  private frame = () => {
    this.raf = 0;
    const now = performance.now();
    const run = this.tweens;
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
    if (this.tweens.length || pulse) this.kick();
  };
  get hasChoices() { return this.choices.length > 0; }
  dispose() {
    cancelAnimationFrame(this.raf); this.raf = -1;
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.carpet.geometry.dispose(); this.carpet.material.map?.dispose(); this.carpet.material.dispose();
    this.r.dispose();
  }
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
export function renderHero(canvas: HTMLCanvasElement): () => void {
  const r = makeRenderer(canvas);
  const s = new THREE.Scene();
  s.background = new THREE.Color('#2c0a14'); s.environment = environment(r); s.environmentIntensity = 0.5;
  s.fog = new THREE.Fog('#2c0a14', 15, 27);
  const sun = new THREE.DirectionalLight('#ffd9a0', 3.6);
  sun.position.set(-7, 4, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5;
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
  const tea = teaGlass(); tea.position.set(2.35, -2.55, 0); tea.scale.setScalar(1.12); s.add(tea);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.5, 60);
  let raf = 0; const t0 = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = () => {
    const k = still ? 1 : Math.min(1, (performance.now() - t0) / 1500), e = 1 - (1 - k) ** 4;
    cam.position.set(-1.6 + (1 - e) * 2.4, -10.2 - (1 - e) * 1.4, 8.6 + (1 - e) * 3); cam.up.set(0, 0, 1); cam.lookAt(0, 0.15, 0.2);
    r.render(s, cam);
    if (k < 1) raf = requestAnimationFrame(draw);
  };
  const size = () => {
    const b = canvas.parentElement!.getBoundingClientRect(); if (!b.width) return;
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(b.width, b.height, false);
    cam.aspect = b.width / b.height; cam.fov = Math.min(46, 30 * Math.max(1, 1.25 / cam.aspect)); cam.updateProjectionMatrix();
    cancelAnimationFrame(raf); draw();
  };
  const ro = new ResizeObserver(size); ro.observe(canvas.parentElement!); size();
  return () => { cancelAnimationFrame(raf); ro.disconnect(); t.dispose(); r.dispose(); };
}
