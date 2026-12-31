import * as THREE from 'three';
import photo from '../media/cay.webp?url';

/** Şəklin eni dünya vahidi ilə */
const W = 2.75, H = (W * 849) / 760;

/** Real armudu stəkan fotosu: kameraya baxan müstəvi, altında yumşaq kölgə */
export function teaPhoto(ready: () => void): THREE.Group {
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d')!, q = x.createRadialGradient(64, 64, 20, 64, 64, 63);
  q.addColorStop(0, 'rgba(14,2,6,.92)'); q.addColorStop(0.55, 'rgba(14,2,6,.62)'); q.addColorStop(1, 'rgba(14,2,6,0)'); x.fillStyle = q; x.fillRect(0, 0, 128, 128);
  const flat = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false };
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.28, W * 0.86), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), ...flat }));
  sh.position.set(0.16, 0.45, 0); sh.renderOrder = 5;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ ...flat, color: '#fff3e2' }));
  m.position.y = H / 2 - 0.35; m.renderOrder = 6; g.visible = false; g.add(sh, m);
  new THREE.TextureLoader().load(photo, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; m.material.map = t; m.material.needsUpdate = true; g.visible = true; ready(); });
  return g;
}

/** Buxar: çayın üzündən qalxan, burulan və seyrələn duman (hazır video yox, hər kadrda hesablanır) */
export function steam(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 4.4), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `precision highp float; varying vec2 u; uniform float t;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float f4(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a*n(p); p = p*2.03 + 17.; a *= .5; } return s; }
void main(){
  float y = u.y; vec2 p = vec2(u.x - .5, y);
  // Yuxarı qalxdıqca daha çox burulur və genişlənir
  p.x += (f4(vec2(y*2.2 - t*.42, t*.11)) - .47) * (.08 + y*.75);
  float w = .16 + y*.27, d = abs(p.x) / w;
  float body = smoothstep(1., .0, d);
  vec2 q = vec2(p.x*7./(.6+y), y*3.1 - t*.62); q += (f4(q*.8 + t*.09) - .5) * 1.5;
  float wisps = smoothstep(.28, .66, f4(q)); // ayrı-ayrı lifli zolaqlar
  float a = body * (wisps*.95 + .08) * smoothstep(0., .14, y) * (1. - y);
  gl_FragColor = vec4(1., .95, .89, min(1., a * 1.05));
}` }));
  m.geometry.translate(0, 2.2 + 1.55, 0); m.renderOrder = 7; m.frustumCulled = false;
  return m;
}
