import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TILES } from '../../shared/engine.ts';

export const TW = 0.97, TH = 1.96, TD = 0.36;
const PIPS: Record<number, [number, number][]> = {
  0: [], 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, 1], [1, 1], [-1, -1], [1, -1]],
  5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]], 6: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]],
};

/** Oyulmuş xallar: tünd çuxur, alt kənarda işıq zolağı */
function faceTexture(a: number, b: number): THREE.CanvasTexture {
  const S = 128, c = document.createElement('canvas');
  c.width = S; c.height = S * 2;
  const g = c.getContext('2d')!;
  const pip = (x: number, y: number, r: number) => {
    g.beginPath(); g.arc(x, y + 1.6, r + 1.4, 0, 7); g.fillStyle = 'rgba(255,250,235,.55)'; g.fill();
    const q = g.createRadialGradient(x, y + r * 0.45, r * 0.1, x, y, r);
    q.addColorStop(0, '#3a2826'); q.addColorStop(0.55, '#231819'); q.addColorStop(1, '#0f0909');
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = q; g.fill();
  };
  // [a] yuxarı yarıda, [b] aşağı yarıda
  [a, b].forEach((n, i) => { for (const [px, py] of PIPS[n]) pip(S / 2 + px * 31, S / 2 + i * S - py * 31, 14); });
  g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(15, S + 1.5, S - 30, 2.5);
  g.fillStyle = 'rgba(40,26,24,.85)'; g.fillRect(15, S - 1.8, S - 30, 3.2);
  const q = g.createRadialGradient(S / 2 - 3, S - 3, 1, S / 2, S, 9);
  q.addColorStop(0, '#fff0b8'); q.addColorStop(0.45, '#d79a35'); q.addColorStop(1, '#7c4c12');
  g.beginPath(); g.arc(S / 2, S, 8, 0, 7); g.fillStyle = q; g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Sümük: uzununa nazik damarlar və kənara doğru azca tündləşən ton. Hər variantın damarı fərqlidir. */
function boneTexture(seed: number): THREE.CanvasTexture {
  const W = 128, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  let s = seed * 7919 + 13; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = ['#f3e3c4', '#efdcb8', '#f5e7cb'][seed % 3]; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * W, w = (rnd() - 0.5) * 22;
    g.beginPath(); g.moveTo(x, -4); g.bezierCurveTo(x + w, H * 0.3, x - w, H * 0.7, x + w * 0.4, H + 4);
    g.strokeStyle = rnd() < 0.6 ? `rgba(150,98,44,${0.05 + rnd() * 0.1})` : `rgba(255,252,240,${0.12 + rnd() * 0.2})`; g.lineWidth = 0.6 + rnd() * 2.6; g.stroke();
  }
  for (const [x0, y0, x1, y1, d] of [[0, 0, W, 0, 15], [W, 0, 0, 0, 15], [0, 0, 0, H, 15], [0, H, 0, 0, 15]]) {
    const L = Math.hypot(x1 - x0, y1 - y0), q = g.createLinearGradient(x0, y0, x1, y1);
    q.addColorStop(0, 'rgba(122,72,26,.34)'); q.addColorStop(d / L, 'rgba(122,72,26,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Arxa üz: tünd zümrüd lak, qızıl çərçivə və ortada səkkizguşəli xalça gülü */
function backTexture(): THREE.CanvasTexture {
  const S = 160, H = S * 2, c = document.createElement('canvas'); c.width = S; c.height = H;
  const g = c.getContext('2d')!, q = g.createRadialGradient(S / 2, H / 2, 8, S / 2, H / 2, H * 0.6);
  q.addColorStop(0, '#0b6b57'); q.addColorStop(0.6, '#064838'); q.addColorStop(1, '#032a22'); g.fillStyle = q; g.fillRect(0, 0, S, H);
  const gold = g.createLinearGradient(0, 0, S, H); ['#ffe39a', '#d9992e', '#fff0bd', '#b97818', '#ffd977'].forEach((k, i) => gold.addColorStop(i / 4, k));
  g.strokeStyle = gold; g.fillStyle = gold;
  g.lineWidth = 6; g.beginPath(); g.roundRect(14, 14, S - 28, H - 28, 13); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.roundRect(23, 23, S - 46, H - 46, 8); g.stroke();
  const gul = (y: number, r: number) => { for (let k = 0; k < 2; k++) { g.save(); g.translate(S / 2, y); g.rotate((k * Math.PI) / 4); g.lineWidth = r / 7; g.strokeRect(-r / 1.4, -r / 1.4, r * 1.43, r * 1.43); g.restore(); } g.save(); g.translate(S / 2, y); g.rotate(Math.PI / 4); g.fillRect(-r / 3.4, -r / 3.4, r / 1.7, r / 1.7); g.restore(); };
  gul(H / 2, 36); gul(H / 2 - 88, 15); gul(H / 2 + 88, 15);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

let backMat: THREE.MeshLambertMaterial;
let bodyGeo: THREE.BufferGeometry, faceGeo: THREE.PlaneGeometry;
let ivory: THREE.Material[], base: THREE.Material;
const faces: THREE.MeshStandardMaterial[] = [];
export function tileMesh(tile: number): THREE.Group {
  if (!bodyGeo) {
    const top = new RoundedBoxGeometry(TW, TH, 0.26, 4, 0.085), bot = new RoundedBoxGeometry(TW, TH, 0.2, 3, 0.07);
    top.translate(0, 0, TD - 0.13); bot.translate(0, 0, 0.1);
    bodyGeo = mergeGeometries([top, bot], true)!;
    // Toxuma daşın üstünə düz baxışla oturur
    const P = bodyGeo.getAttribute('position'), U = bodyGeo.getAttribute('uv');
    for (let i = 0; i < P.count; i++) U.setXY(i, P.getX(i) / TW + 0.5, P.getY(i) / TH + 0.5);
    faceGeo = new THREE.PlaneGeometry(TW - 0.06, TH - 0.06);
    ivory = [0, 1, 2].map((i) => new THREE.MeshPhysicalMaterial({ map: boneTexture(i), roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.55 }));
    base = new THREE.MeshPhysicalMaterial({ color: '#04382d', roughness: 0.75, specularIntensity: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.25, envMapIntensity: 0.3 });
    backMat = new THREE.MeshLambertMaterial({ map: backTexture(), polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0 });
  }
  const g = new THREE.Group();
  const m = new THREE.Mesh(bodyGeo, [ivory[tile % 3], base]);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  const [a, b] = TILES[tile];
  faces[tile] ??= new THREE.MeshStandardMaterial({ map: faceTexture(a, b), transparent: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.12 });
  const f = new THREE.Mesh(faceGeo, faces[tile]);
  f.position.z = TD + 0.001; f.receiveShadow = true;
  g.add(f);
  // Daş masada üzüyuxarı duranda arxası kameradan gizlidir və çəkilmir
  const k = new THREE.Mesh(faceGeo, backMat); k.rotation.y = Math.PI; k.position.z = -0.001; k.receiveShadow = true;
  m.add(k);
  return g;
}

/** Yüngül rejimdə lak qatı (clearcoat) söndürülür: şeyder təxminən iki dəfə ucuzlaşır */
export function tileQuality(high: boolean) {
  if (!bodyGeo) tileMesh(0);
  for (const [m, c] of [...ivory.map((m) => [m, 0.6]), [base, 0.4]] as [THREE.MeshPhysicalMaterial, number][]) { const v = high ? c : 0; if (m.clearcoat !== v) { m.clearcoat = v; m.needsUpdate = true; } }
}

let blobGeo: THREE.PlaneGeometry, blobMat: THREE.MeshBasicMaterial;
/** Daşın xalçaya toxunduğu yerdə yumşaq tünd ləkə: daş havada qalmış kimi görünmür */
export function contact(): THREE.Mesh {
  if (!blobGeo) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 112;
    const g = c.getContext('2d')!;
    g.filter = 'blur(6px)'; g.fillStyle = '#000'; g.beginPath(); g.roundRect(14, 14, 36, 84, 6); g.fill();
    // Köhnə Safari canvas filtrini tanımır: kənarı pilləli zəiflət
    if (g.filter !== 'blur(6px)') { g.clearRect(0, 0, 64, 112); g.fillStyle = 'rgba(0,0,0,.13)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.roundRect(4 + i * 1.6, 4 + i * 1.6, 56 - i * 3.2, 104 - i * 3.2, 12); g.fill(); } }
    blobGeo = new THREE.PlaneGeometry(TW * 1.52, TH * 1.27);
    blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, toneMapped: false });
  }
  const m = new THREE.Mesh(blobGeo, blobMat); m.position.z = 0.012; m.renderOrder = -1;
  return m;
}

export function environment(r: THREE.WebGLRenderer): THREE.Texture {
  const p = new THREE.PMREMGenerator(r), t = p.fromScene(new RoomEnvironment(), 0.04).texture;
  p.dispose();
  return t;
}

export function makeRenderer(canvas?: HTMLCanvasElement, alpha = false): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: 'default' });
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.12;
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}

/** Əldəki daşların şəkilləri: masadakı ilə eyni 3D modeldən çəkilir. 28-ci şəkil arxa üzdür. */
let sprites: string[] | null = null;
export async function tileSprites(): Promise<string[]> {
  if (sprites) return sprites;
  const W = 132, H = 264;
  const r = makeRenderer(undefined, true);
  r.setSize(W, H, false);
  const s = new THREE.Scene();
  s.environment = environment(r); s.environmentIntensity = 0.55;
  const k = new THREE.DirectionalLight('#fff3dc', 2.4); k.position.set(-2, 3, 5); s.add(k);
  const cam = new THREE.PerspectiveCamera(12, W / H, 0.1, 50);
  cam.position.set(0, -1.7, 10.4); cam.lookAt(0, 0.0, 0.1);
  const out: string[] = [];
  for (let i = 0; i <= 28; i++) {
    const m = tileMesh(i === 28 ? 0 : i);
    if (i === 28) { m.rotation.y = Math.PI; m.position.z = TD; }
    s.add(m); r.render(s, cam); s.remove(m);
    out.push(r.domElement.toDataURL('image/png'));
    if (i % 7 === 6) await new Promise((ok) => setTimeout(ok));
  }
  r.dispose(); r.forceContextLoss();
  return (sprites = out);
}
