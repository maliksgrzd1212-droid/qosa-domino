import '@fontsource-variable/kufam';
import '@fontsource-variable/onest';
import './site.css';
import { renderHero } from './three/scene.ts';
const c = document.querySelector<HTMLCanvasElement>('#hero');
if (c) try { renderHero(c); } catch { c.remove(); }
