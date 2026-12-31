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
  [a, b].forEach((n, i) => { for (const [px, py] of PIPS[n]) pip(S / 2 + px * 31, S / 2 + i * S - py * 31, 12.5); });
  g.fillStyle = 'rgba(255,255,255,.7)'; g.fillRect(15, S + 1.5, S - 30, 2.5);
  g.fillStyle = 'rgba(40,26,24,.85)'; g.fillRect(15, S - 1.8, S - 30, 3.2);
  const q = g.createRadialGradient(S / 2 - 3, S - 3, 1, S / 2, S, 9);
  q.addColorStop(0, '#fff0b8'); q.addColorStop(0.45, '#d79a35'); q.addColorStop(1, '#7c4c12');
  g.beginPath(); g.arc(S / 2, S, 8, 0, 7); g.fillStyle = q; g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

let bodyGeo: THREE.BufferGeometry, faceGeo: THREE.PlaneGeometry;
let ivory: THREE.Material, base: THREE.Material;
const faces: THREE.MeshStandardMaterial[] = [];
export function tileMesh(tile: number): THREE.Group {
  if (!bodyGeo) {
    const top = new RoundedBoxGeometry(TW, TH, 0.26, 4, 0.085), bot = new RoundedBoxGeometry(TW, TH, 0.2, 3, 0.07);
    top.translate(0, 0, TD - 0.13); bot.translate(0, 0, 0.1);
    bodyGeo = mergeGeometries([top, bot], true)!;
    faceGeo = new THREE.PlaneGeometry(TW - 0.06, TH - 0.06);
    ivory = new THREE.MeshPhysicalMaterial({ color: '#efdcb9', roughness: 0.4, clearcoat: 0.45, clearcoatRoughness: 0.28, envMapIntensity: 0.6 });
    base = new THREE.MeshPhysicalMaterial({ color: '#187a74', roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.4 });
  }
  const g = new THREE.Group();
  const m = new THREE.Mesh(bodyGeo, [ivory, base]);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  const [a, b] = TILES[tile];
  faces[tile] ??= new THREE.MeshStandardMaterial({ map: faceTexture(a, b), transparent: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.12 });
  const f = new THREE.Mesh(faceGeo, faces[tile]);
  f.position.z = TD + 0.001; f.receiveShadow = true;
  g.add(f);
  return g;
}

/** Yüngül rejimdə lak qatı (clearcoat) söndürülür: şeyder təxminən iki dəfə ucuzlaşır */
export function tileQuality(high: boolean) {
  if (!bodyGeo) tileMesh(0);
  for (const [m, c] of [[ivory, 0.45], [base, 0.35]] as [THREE.MeshPhysicalMaterial, number][]) { const v = high ? c : 0; if (m.clearcoat !== v) { m.clearcoat = v; m.needsUpdate = true; } }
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

/** Armudu stəkan, nəlbəki və çay */
export function teaGlass(): THREE.Group {
  const g = new THREE.Group();
  const v = (p: number[][]) => p.map(([x, y]) => new THREE.Vector2(x, y));
  const prof = [[0, 0.06], [0.36, 0.06], [0.42, 0.1], [0.5, 0.32], [0.52, 0.52], [0.46, 0.78], [0.37, 1.0], [0.36, 1.14], [0.42, 1.36], [0.5, 1.56], [0.53, 1.66]];
  const curve = new THREE.SplineCurve(v(prof.slice(1))).getPoints(40);
  const glass = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, 0.06), ...curve], 56),
    new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.03, transparent: true, opacity: 0.2, side: THREE.DoubleSide, envMapIntensity: 2.6, depthWrite: false, clearcoat: 1 }));
  const inner = curve.filter((p) => p.y < 1.42).map((p) => new THREE.Vector2(p.x * 0.93, p.y + 0.03));
  const tea = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, 0.1), ...inner, new THREE.Vector2(0, inner.at(-1)!.y)], 48),
    new THREE.MeshPhysicalMaterial({ color: '#a8320a', emissive: '#7a1c02', emissiveIntensity: 0.55, roughness: 0.08, transparent: true, opacity: 0.93, envMapIntensity: 1.1 }));
  const gold = new THREE.MeshStandardMaterial({ color: '#e0a63d', metalness: 1, roughness: 0.22 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.013, 10, 64), gold); rim.rotation.x = Math.PI / 2; rim.position.y = 1.66;
  const china = new THREE.MeshPhysicalMaterial({ color: '#f4ede0', roughness: 0.2, clearcoat: 1, side: THREE.DoubleSide });
  const dish = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(v([[0, 0.03], [0.5, 0.03], [0.78, 0.07], [1.02, 0.2]])).getPoints(20), 64), china);
  const dr = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.018, 8, 80), gold); dr.rotation.x = Math.PI / 2; dr.position.y = 0.2;
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.02, 8, 80), new THREE.MeshStandardMaterial({ color: '#1f8d86', roughness: 0.3 })); band.rotation.x = Math.PI / 2; band.position.y = 0.085;
  g.add(tea, glass, rim, dish, dr, band);
  g.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = o !== glass; o.receiveShadow = o === dish; } });
  g.rotation.x = Math.PI / 2; // Y yuxarı → Z yuxarı
  const wrap = new THREE.Group(); wrap.add(g);
  return wrap;
}
