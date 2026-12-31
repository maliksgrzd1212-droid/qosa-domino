import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import url from '../media/el.glb?url';
import { tier } from '../quality.ts';

const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
/** Bir dünya vahidi 2,6 sm-dir (daşın eni): əl daşlara nisbətən real ölçüdədir */
const SCALE = 36;

/** Dəri: xırda məsamələr və ləkələr, düz plastik kimi görünməsin */
function skin(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!; g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.13)'; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 5); return t;
}

let model: Promise<THREE.Group> | null = null;
/** Əl modelini bir dəfə yükləyir. Tətbiq açılanda çağırılır ki, elə birinci oyunda daşları əl qarışdırsın. */
export function loadHands(): Promise<THREE.Group> {
  return (model ??= new GLTFLoader().loadAsync(url).then((g) => g.scene as THREE.Group, (e) => { model = null; throw e; }));
}

/** Ovuc aşağı, barmaqlar +Y istiqamətində, mərkəz ovucun ortasıdır */
export class Hand {
  root = new THREE.Group();
  private bones = new Map<string, { b: THREE.Object3D; q: THREE.Quaternion }>();
  /** Sağ və sol əl. Sol əl sağın güzgü əksidir. */
  static async pair(): Promise<[Hand, Hand]> {
    const m = await loadHands(), r = new Hand(clone(m) as THREE.Group), l = new Hand(clone(m) as THREE.Group);
    l.root.scale.x = -1; return [r, l];
  }
  constructor(model: THREE.Group) {
    model.updateMatrixWorld(true);
    const at = (n: string) => model.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
    const w = at('wrist'), mid = at('middle-finger-phalanx-proximal');
    const y = mid.clone().sub(w).normalize(), side = at('pinky-finger-phalanx-proximal').sub(at('index-finger-phalanx-proximal'));
    // Sağ əl, ovuc aşağı: çeçələ barmaq sağda, üst tərəf kameraya baxır
    const x = side.sub(y.clone().multiplyScalar(side.dot(y))).normalize(), z = x.clone().cross(y);
    const inv = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).invert();
    const palm = w.clone().lerp(mid, 0.62);
    const inner = new THREE.Group(); inner.quaternion.copy(inv); inner.scale.setScalar(SCALE); inner.position.copy(palm).applyQuaternion(inv).multiplyScalar(-SCALE);
    inner.add(model); this.root.add(inner);
    model.traverse((o) => {
      if (o.name.includes('finger') || o.name.includes('thumb')) this.bones.set(o.name, { b: o, q: o.quaternion.clone() });
      if (!(o instanceof THREE.SkinnedMesh)) return;
      o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
      o.material = tier() ? new THREE.MeshPhysicalMaterial({ color: '#a9704f', roughness: 0.62, bumpMap: skin(), bumpScale: 1.4, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color('#e0563a'), envMapIntensity: 0.45 }) : new THREE.MeshLambertMaterial({ color: '#a9704f' });
      if (tier()) this.detail(o);
    });
    // Dırnaqlar
    const nail = new THREE.MeshPhysicalMaterial({ color: '#b97a60', roughness: 0.42, clearcoat: 0.2 }), ng = new THREE.SphereGeometry(1, 16, 10);
    this.root.updateMatrixWorld(true);
    for (const f of [...FINGERS, 'thumb']) {
      const tip = model.getObjectByName(`${f}-tip`)!, pre = model.getObjectByName(`${f}-phalanx-distal`)!;
      const a = tip.getWorldPosition(new THREE.Vector3()), b = pre.getWorldPosition(new THREE.Vector3()), d = a.clone().sub(b).normalize();
      const up = new THREE.Vector3(f === 'thumb' ? -0.55 : 0, 0, 1); up.sub(d.clone().multiplyScalar(up.dot(d))).normalize();
      const m = new THREE.Mesh(ng, nail), k = f === 'pinky-finger' ? 0.8 : f === 'thumb' ? 1.15 : 1;
      m.position.copy(a).addScaledVector(d, -0.2 * k).addScaledVector(up, 0.2 * k);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(d.clone().cross(up), d, up)); m.scale.set(0.19 * k, 0.27 * k, 0.05);
      m.updateMatrix(); this.root.add(m); m.updateMatrixWorld(true); pre.attach(m);
    }
    // Köynək qolu: ağ manjet və tünd parça
    const wy = w.clone().sub(palm).applyQuaternion(inv).multiplyScalar(SCALE);
    const sleeve = (r0: number, r1: number, len: number, y0: number, color: string) => {
      const g = new THREE.CylinderGeometry(r0, r1, len, 40, 1, true); g.scale(1, 1, 0.74);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide })); m.position.set(wy.x, wy.y + y0 - len / 2, wy.z); m.castShadow = m.receiveShadow = true; this.root.add(m);
    };
    sleeve(1.32, 1.36, 1.3, 0.1, '#efe6d6'); sleeve(1.48, 2.1, 14, -0.55, '#1b2340');
  }
  /** Oynaqlarda büküşlər və qızartı, ovuc üstündə damarlar: sakit pozadakı nöqtəyə görə hesablanır */
  private detail(o: THREE.SkinnedMesh) {
    const inv = o.skeleton.boneInverses, names = o.skeleton.bones.map((b) => b.name);
    const at = (n: string) => new THREE.Vector3().setFromMatrixPosition(inv[names.indexOf(n)].clone().invert()).applyMatrix4(o.bindMatrixInverse);
    const J: THREE.Vector4[] = [], D: THREE.Vector3[] = [];
    for (const [f, parts] of [...FINGERS.map((q) => [q, ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']] as const), ['thumb', ['phalanx-proximal', 'phalanx-distal', 'tip']] as const])
      parts.slice(0, -1).forEach((p, i) => { const a = at(`${f}-${p}`); J.push(new THREE.Vector4(a.x, a.y, a.z, p === 'phalanx-proximal' && f !== 'thumb' ? 0 : 1)); D.push(at(`${f}-${parts[i + 1]}`).sub(a).normalize()); });
    const w = at('wrist'), K = FINGERS.map((f) => at(`${f}-phalanx-proximal`)), n = J.length;
    const m = o.material as THREE.MeshPhysicalMaterial;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { J: { value: J }, D: { value: D }, K: { value: K }, Wr: { value: w } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvB = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vB; uniform vec4 J[${n}]; uniform vec3 D[${n}]; uniform vec3 K[4]; uniform vec3 Wr;
float hh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float nn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(hh(i), hh(i+vec3(1,0,0)), f.x), mix(hh(i+vec3(0,1,0)), hh(i+vec3(1,1,0)), f.x), f.y), mix(mix(hh(i+vec3(0,0,1)), hh(i+vec3(1,0,1)), f.x), mix(hh(i+vec3(0,1,1)), hh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float red = 0., line = 0.; vec3 wob = vB + (nn(vB * 420.) - .5) * .0016;
  for (int i = 0; i < ${n}; i++) { vec3 d = wob - J[i].xyz; float a = dot(d, D[i]), r = length(vB - J[i].xyz); float near = exp(-r * r / .00016);
    red = max(red, near); line = max(line, J[i].w * near * smoothstep(.55, 1., cos(a * 2600.)) * exp(-a * a / .000022)); }
  float vein = 0.;
  for (int i = 0; i < 4; i++) { vec3 e = K[i] - Wr, q = vB - Wr; float t = clamp(dot(q, e) / dot(e, e), 0., 1.); vec3 c = q - e * t; c -= dot(c, normalize(e)) * normalize(e); vein = max(vein, exp(-dot(c, c) / .00011) * smoothstep(.25, .6, t) * (1. - smoothstep(.85, 1., t))); }
  diffuseColor.rgb *= .84 + .3 * nn(vB * 90.) + .08 * nn(vB * 620.);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, .7, .62), red * .55);
  diffuseColor.rgb *= 1. - line * .42; diffuseColor.rgb *= 1. + vein * .16; }`);
    };
  }
  /** Barmaqlar daşların üstündə yüngülcə bükülür və işləyir */
  pose(t: number) {
    const q = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
    FINGERS.forEach((f, i) => {
      const c = 0.13 + Math.sin(t * 7 + i * 0.9) * 0.07;
      for (const [part, k] of [['phalanx-proximal', 1], ['phalanx-intermediate', 1.3], ['phalanx-distal', 0.8]] as const) {
        const e = this.bones.get(`${f}-${part}`); if (!e) continue;
        e.b.quaternion.copy(e.q).multiply(q.setFromAxisAngle(X, -c * k));
        if (k === 1) e.b.quaternion.multiply(q.setFromAxisAngle(Y, (1.4 - i) * 0.055));
      }
    });
  }
}
