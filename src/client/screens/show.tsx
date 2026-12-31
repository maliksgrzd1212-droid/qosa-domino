import { useEffect, useRef, useState } from 'react';
import { applyPlays, emptyBoard, endsSum, tileId, type Board, type End } from '../../shared/engine.ts';
import { back } from '../store.ts';
import { buzz, clack, sfx } from '../sound.ts';
import { TableScene } from '../three/scene.ts';
import { Icon } from '../ui.tsx';

/** Nümayiş zənciri: sonda 6-6 və 4-4 uclardadır */
const CHAIN: [number, number, End | 'O'][] = [[5, 5, 'O'], [5, 6, 'R'], [4, 5, 'L'], [5, 0, 'U'], [5, 3, 'D'], [6, 6, 'R'], [4, 4, 'L']];
export function chain(n: number): Board {
  let b = emptyBoard();
  for (const [x, y, end] of CHAIN.slice(0, n)) b = applyPlays(b, [{ tile: tileId(Math.min(x, y), Math.max(x, y)), end }], 'telefon');
  return b;
}
const FX = [['deal', 'Paylama'], ['play', 'Gediş'], ['fish', 'Balıq'], ['ko', 'Nokaut'], ['win', 'Qələbə']] as const;
type Fx = (typeof FX)[number][0];

/** Bütün masa səhnələrinə oyun oynamadan baxmaq üçün */
export function Show() {
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<TableScene | null>(null), n = useRef(CHAIN.length), root = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<Fx | null>(null), [bad, setBad] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    let sc: TableScene;
    try { sc = new TableScene(canvas.current!, () => setBad(true)); } catch { setBad(true); return; }
    scene.current = sc;
    const ro = new ResizeObserver(() => { sc.resize(); sc.setInsets({ top: 80, bottom: 170, side: 18 }); }); ro.observe(root.current!);
    sc.setBoard(chain(n.current), null);
    return () => { timers.current.forEach(clearTimeout); ro.disconnect(); scene.current = null; sc.dispose(); };
  }, []);
  const go = (k: Fx) => {
    const sc = scene.current; if (!sc || busy) return;
    const { width: w, height: h } = root.current!.getBoundingClientRect(), later = (ms: number, f: () => void) => timers.current.push(setTimeout(f, ms));
    setBusy(k); buzz(k === 'ko' || k === 'win' ? 'heavy' : 'light');
    if (k === 'deal') { sc.deal([{ x: w / 2, y: h - 60 }, { x: w / 2, y: 60 }], () => sfx.shuffle()); n.current = 0; sc.setBoard(emptyBoard(), null); }
    else if (k === 'play') {
      if (n.current >= CHAIN.length) { n.current = 0; sc.setBoard(emptyBoard(), null); }
      const b = chain(++n.current), s = n.current > 1 && endsSum(b) % 5 === 0;
      sc.setBoard(b, { x: w / 2, y: h - 120 }, () => { clack(1); if (s) { sfx.score(endsSum(b)); sc.celebrate([...new Set(Object.values(b.tips))].filter((i) => i >= 0)); } });
    } else {
      if (n.current < CHAIN.length) { n.current = CHAIN.length; sc.setBoard(chain(CHAIN.length), null); }
      if (k === 'fish') { sc.fish(); sfx.fish(); } else if (k === 'ko') { sc.knockout(); sfx.knockout(); } else { sc.win(); sfx.win(); }
    }
    later({ deal: 3300, play: 600, fish: 2000, ko: 1500, win: 2200 }[k], () => setBusy(null));
  };
  return <div className="table show" ref={root}><canvas ref={canvas} /><div className="lamp" />
    <div className="top"><button type="button" className="round" aria-label="Geri" onClick={back}><Icon n="exit" s={20} /></button></div>
    {bad && <div className="nogl">Bu cihazda 3D qrafika açılmadı.</div>}
    <div className="fx">{FX.map(([k, t]) => <button type="button" key={k} className={busy === k ? 'on' : ''} disabled={!!busy && busy !== k} onClick={() => go(k)}>{t}</button>)}</div></div>;
}
