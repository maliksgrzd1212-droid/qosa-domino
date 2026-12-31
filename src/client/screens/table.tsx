import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { canDraw, endsSum, handPips, isDouble, legalMoves, moveScore, target, teamOf, TILES, type Play } from '../../shared/engine.ts';
import { DEFAULT_RULES } from '../../shared/engine.ts';
import { ENTRY, EMOJI, PHRASES } from '../../shared/proto.ts';
import type { Snap } from '../../shared/table.ts';
import { nth } from '../../shared/az.ts';
import { hooks, lastLocal, set, startLesson, startLocal, table, toggleVoice, useStore, type TableState } from '../store.ts';
import { buzz, clack, prefs, sfx } from '../sound.ts';
import { DEAL, TableScene, type Choice } from '../three/scene.ts';
import { Avatar, Btn, Confirm, GAME, Icon, Sheet, signed, useSprites } from '../ui.tsx';

const name = (t: number) => `${TILES[t][0]}-${TILES[t][1]}`;
const ENDS: Record<string, string> = { L: 'sol uca', R: 'sağ uca', U: 'yuxarı uca', D: 'aşağı uca' };
const keyOf = (p: Play[]) => p.map((x) => x.tile + x.end).join('+');

export function TableScreen({ t }: { t: TableState }) {
  const { snap } = t, me = snap.me, n = snap.seats.length;
  const sprites = useSprites();
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<TableScene | null>(null), root = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ tile: number; x: number; y: number } | null>(null), lift = useRef<HTMLImageElement>(null);
  const [shout, setShout] = useState<'fish' | 'ko' | null>(null);
  const coach = t.coach;
  const [pop, setPop] = useState<{ id: number; x: number; y: number; n: number; tx: number; ty: number } | null>(null);
  const [fly, setFly] = useState<{ id: number; seat: number; n: number } | null>(null);
  const [menu, setMenu] = useState<'say' | 'log' | 'leave' | null>(null);
  const [result, setResult] = useState(false), [hold, setHold] = useState(false);
  const [glOk, setGl] = useState(true), [gen, setGen] = useState(0);
  const bubbles = useStore((s) => s.bubbles), voiceOn = useStore((s) => s.voiceOn), voice = useStore((s) => s.voice), online = useStore((s) => s.status);
  const myTurn = snap.phase === 'play' && snap.turn === me;
  const view = useMemo(() => ({ rules: snap.rules, board: snap.board, mustOpen: snap.mustOpen }), [snap]);
  const moves = useMemo(() => (myTurn ? legalMoves(view, snap.my) : []), [view, myTurn, snap]);
  const live = useMemo(() => new Set(moves.flat().map((p) => p.tile)), [moves]);
  const draw = myTurn && canDraw(snap.rules, snap.bazar, moves.length > 0, !snap.board.order.length);
  const others = Array.from({ length: n - 1 }, (_, i) => (me + 1 + i) % n);
  const choices = useMemo<Choice[]>(() => (sel === null ? [] : moves.filter((m) => m.length === 1 && m[0].tile === sel).map((m) => ({ key: keyOf(m), plays: m, end: m[0].end as Choice['end'] }))), [sel, moves]);
  /** Birlikdə atıla bilən qoşalar: hər dəst üçün ən çox xal yazan yerləşmə, ən yaxşı iki dəst */
  const combos = useMemo(() => {
    const best = new Map<string, { plays: Play[]; score: number }>();
    for (const m of moves) if (m.length > 1) { const k = m.map((p) => p.tile).sort((a, b) => a - b).join(), score = moveScore(view, m); if (score > (best.get(k)?.score ?? 0)) best.set(k, { plays: m, score }); }
    return [...best.values()].sort((a, b) => b.score - a.score || b.plays.length - a.plays.length).slice(0, 2);
  }, [moves, view]);
  const combo = combos[0] ?? null, pair = useMemo(() => new Set(combo?.plays.map((p) => p.tile)), [combo]);

  /* 3D səhnə */
  const inset = useRef(() => {});
  useEffect(() => {
    let sc: TableScene;
    try { sc = new TableScene(canvas.current!, () => { setTimeout(() => setGen((g) => g + 1), 300); }); } catch { setGl(false); return; }
    scene.current = sc;
    const ro = new ResizeObserver(() => sc.resize()); ro.observe(root.current!);
    sc.setBoard(snap.board, null); inset.current();
    return () => { ro.disconnect(); scene.current = null; sc.dispose(); };
  }, [gen]);
  useLayoutEffect(() => {
    const f = inset.current = () => {
      const r = root.current!.getBoundingClientRect(), top = root.current!.querySelector('.rivals')!.getBoundingClientRect(), bot = root.current!.querySelector('.mine')!.getBoundingClientRect();
      scene.current?.setInsets({ top: top.bottom - r.top + 6, bottom: r.bottom - bot.top + 6, side: Math.max(12, r.width * 0.035) });
    };
    f(); const ro = new ResizeObserver(f); ro.observe(root.current!.querySelector('.mine')!); ro.observe(root.current!.querySelector('.rivals')!); return () => ro.disconnect();
  }, [gen, glOk]);

  const seatPoint = (seat: number) => {
    const r = root.current!.getBoundingClientRect();
    if (seat === me) return dropAt.current ?? { x: r.width / 2, y: r.height - 90 };
    const b = root.current!.querySelector(`[data-seat="${seat}"]`)?.getBoundingClientRect();
    return b ? { x: b.left - r.left + b.width / 2, y: b.bottom - r.top - 10 } : { x: r.width / 2, y: 0 };
  };
  const dropAt = useRef<{ x: number; y: number } | null>(null);

  /* Yeni hadisələr */
  const seen = useRef(-1);
  useEffect(() => {
    if (seen.current === t.seq) return;
    const first = seen.current < 0;
    seen.current = t.seq;
    setSel(null);
    const sc = scene.current, play = t.evs.find((e) => e.t === 'play'), scored0 = !!play, dealt = t.evs.some((e) => e.t === 'deal');
    if (sc && dealt && !scored0) { setHold(true); sc.deal(snap.seats.map((_, i) => seatPoint((me + i) % n)), () => { setHold(false); sfx.shuffle(); }); }
    if (sc) {
      const scored = play?.t === 'play' ? play : null;
      sc.setBoard(snap.board, !first && scored ? seatPoint(scored.seat) : null, (i) => {
        if (!scored) return;
        clack(scored.score ? 1 : 0.75); buzz(scored.score >= 15 ? 'heavy' : 'medium');
        if (i === snap.board.order.length - 1 && scored.score) {
          const p = sc.slotAt(i); sfx.score(scored.score);
          if (p) {
            // Xal əvvəl daşın üstündə böyüyür, sonra öz sahibinin hesabına uçur
            const id = Date.now(), r = root.current!.getBoundingClientRect(), mine = teamOf(snap.rules.mode, scored.seat) === teamOf(snap.rules.mode, me);
            const q = (mine ? root.current!.querySelector('.pt.me') : root.current!.querySelector('.pt:not(.me)') ?? root.current!.querySelector(`[data-seat="${scored.seat}"] .own`))?.getBoundingClientRect();
            setPop({ id, ...p, n: scored.score, tx: q ? q.left - r.left + q.width / 2 - p.x : 0, ty: q ? q.top - r.top + q.height / 2 - p.y : -90 }); setTimeout(() => setPop((x) => (x?.id === id ? null : x)), 1300);
          }
          sc.celebrate(Object.values(snap.board.tips).filter((x, k, a) => x >= 0 && a.indexOf(x) === k));
        }
      });
    }
    dropAt.current = null;
    if (dealt) setResult(false);
    const d = t.evs.find((e) => e.t === 'draw');
    if (d?.t === 'draw') { clack(0.35); const id = Date.now(); setFly({ id, seat: d.seat, n: d.n }); setTimeout(() => setFly((x) => (x?.id === id ? null : x)), 700); }
    if (snap.phase !== 'play') {
      const w = snap.result?.team === teamOf(snap.rules.mode, me);
      const end = snap.phase === 'gameEnd', iWon = end && snap.winner === teamOf(snap.rules.mode, me), kind = snap.result?.kind;
      if (first || !play) { const h = setTimeout(() => setResult(true), first ? 0 : 1300); return () => clearTimeout(h); }
      // Səhnə: daş düşür → nokaut / balıq / qələbə → nəticə kartı
      const big = kind === 'knockout' ? 'ko' : kind === 'blocked' || kind === 'tie' ? 'fish' : null, a = big ? 2300 : 700;
      const hs = [
        setTimeout(() => { if (big === 'ko') { sc?.knockout(); sfx.knockout(); buzz('heavy'); } else if (big === 'fish') { sc?.fish(); sfx.fish(); } setShout(big); }, 520),
        setTimeout(() => { if (iWon) { sc?.win(); sfx.win(); buzz('heavy'); } else if (end) sfx.lose(); else if (w) { sc?.hop(); sfx.hand(); } }, a),
        setTimeout(() => { setShout(null); setResult(true); }, a + (iWon ? 1500 : w ? 900 : 500)),
      ];
      return () => { hs.forEach(clearTimeout); setShout(null); };
    }
    if (snap.turn === me && play && !dealt) setTimeout(() => sfx.turn(), 380);
  }, [t.seq]);
  useEffect(() => { scene.current?.setChoices(snap.board.order.length ? choices : [], snap.rules.game); const c = canvas.current!; delete c.dataset.choices; if (!choices.length) return; const h = setTimeout(() => { c.dataset.choices = JSON.stringify(scene.current?.choicesAt() ?? []); }, 450); return () => clearTimeout(h); }, [choices, gen]);
  // Avtomatik çəkim ayarı
  useEffect(() => { if (draw && !moves.length && prefs.autoDraw && !coach) { const h = setTimeout(() => table.act({ a: 'draw' }), 650); return () => clearTimeout(h); } }, [draw, moves, t.seq]);
  useEffect(() => { hooks.leaveAsk = () => (snap.phase === 'gameEnd' ? table.close() : setMenu('leave')); return () => { hooks.leaveAsk = () => {}; }; }, [snap.phase]);

  const commit = (p: Play[], at?: { x: number; y: number }) => { dropAt.current = at ?? null; setSel(null); buzz(); table.act({ a: 'play', plays: p }); };
  const tap = (tile: number, el: HTMLElement) => {
    if (!live.has(tile)) return;
    const o = moves.filter((m) => m.length === 1 && m[0].tile === tile), b = el.getBoundingClientRect(), r = root.current!.getBoundingClientRect();
    if (o.length === 1 && (sel === tile || !combo)) return commit(o[0], { x: b.left - r.left + b.width / 2, y: b.top - r.top + b.height / 2 });
    setSel(sel === tile ? null : tile); sfx.tap();
  };
  /* Daşı sürükləmək */
  const press = useRef<{ tile: number; x: number; y: number; on: boolean; el: HTMLElement; px?: number } | null>(null);
  // Sürüklənən daş React-siz, birbaşa transform ilə gedir: barmaqdan geri qalmır
  const lean = useRef(0);
  const glide = (x: number, y: number, dx = 0) => { lean.current = lean.current * 0.8 + Math.max(-16, Math.min(16, dx * 1.6)) * 0.2; if (lift.current) lift.current.style.transform = `translate3d(${x}px,${y - 46}px,0) translate(-50%,-50%) scale(1.12) rotate(${lean.current}deg)`; };
  const down = (tile: number) => (e: React.PointerEvent<HTMLButtonElement>) => { if (live.has(tile)) { press.current = { tile, x: e.clientX, y: e.clientY, on: false, el: e.currentTarget }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } } };
  const move = (e: React.PointerEvent) => {
    const p = press.current; if (!p) return;
    if (!p.on && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) { p.on = true; setSel(p.tile); }
    if (p.on) { const r = root.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; glide(x, y, e.clientX - (p.px ?? e.clientX)); p.px = e.clientX; if (drag?.tile !== p.tile) setDrag({ tile: p.tile, x, y }); scene.current?.hover(scene.current.pick(x, y - 46, 70)); }
  };
  const up = (e: React.PointerEvent) => {
    const p = press.current; press.current = null; if (!p) return;
    if (!p.on) return;
    dragged.current = true; setTimeout(() => { dragged.current = false; }, 50);
    setDrag(null); scene.current?.hover(null);
    if (e.type === 'pointercancel') return setSel(null);
    const r = root.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top - 46;
    const o = moves.filter((m) => m.length === 1 && m[0].tile === p.tile), k = scene.current?.pick(x, y, 70);
    const hit = o.find((m) => keyOf(m) === k) ?? (o.length === 1 && y < r.height * 0.66 ? o[0] : null);
    if (hit) commit(hit, { x, y }); else setSel(null);
  };
  const dragged = useRef(false);

  const myTeam = teamOf(snap.rules.mode, me);
  const word = t.local || online === 'online' ? status(snap, moves.length > 0, draw, sel, combo !== null) : 'Bağlantı bərpa olunur…';
  const cnt = snap.my.length, rows = cnt > 9 ? 2 : 1, per = Math.ceil(cnt / rows);
  const sum = endsSum(snap.board), dealing = t.evs.some((e) => e.t === 'deal') && !scene.current?.reduced;

  return <div className={'table' + (n > 2 ? ' many' : '')} ref={root}>
    <canvas ref={canvas} key={gen} onPointerDown={(e) => { const r = root.current!.getBoundingClientRect(), k = scene.current?.pick(e.clientX - r.left, e.clientY - r.top); const c = choices.find((x) => x.key === k); if (c) commit(c.plays); else setSel(null); }} />
    <div className="lamp" />
    {choices.length > 0 && <div className="sr">{choices.map((c) => <button type="button" key={c.key} onClick={() => commit(c.plays)}>{name(c.plays[0].tile)} daşını {ENDS[c.plays[0].end as string] ?? 'masaya'} qoy</button>)}</div>}
    {!glOk && <div className="nogl">Bu cihazda 3D qrafika açılmadı. Brauzeri yeniləyin və ya başqa cihazdan girin.</div>}
    <div className="top">
      <button type="button" className="round" aria-label="Masadan çıx" onClick={() => hooks.leaveAsk()}><Icon n="exit" s={20} /></button>
      <div className="score" aria-label="Hesab">
        {snap.scores.length === 2 ? <><Score v={snap.scores[myTeam]} p={snap.pending[myTeam]} l={n > 2 ? 'Biz' : 'Siz'} me /><span className="goal"><b>{target(snap.rules)}</b><small>{nth(snap.hand)} əl</small></span><Score v={snap.scores[1 - myTeam]} p={snap.pending[1 - myTeam]} l={n > 2 ? 'Onlar' : 'Rəqib'} /></>
          : <><Score v={snap.scores[me]} p={snap.pending[me]} l="Siz" me /><span className="goal"><b>{target(snap.rules)}</b><small>{nth(snap.hand)} əl</small></span></>}
      </div>
      <button type="button" className="round" aria-label="Gedişlər" onClick={() => setMenu('log')}><Icon n="clock" s={20} /></button>
    </div>
    {coach && !coach.done && <button type="button" className="skip" onClick={() => hooks.leaveAsk()}>Dərsi keç</button>}
    <div className="rivals">
      {others.map((s) => <Plate key={s} snap={snap} s={s} deadline={t.deadline} seq={t.seq} back={sprites?.[28]} voice={voiceOn[s]} score={snap.scores.length > 2 ? snap.scores[s] : null} bubble={bubbles.find((b) => b.seat === s)} />)}
    </div>
    {pop && <div className="pop" key={pop.id} style={{ left: pop.x, top: pop.y, '--tx': `${pop.tx}px`, '--ty': `${pop.ty}px` } as CSSProperties}>+{pop.n}</div>}
    {shout && <Shout k={shout} />}
    {fly && sprites && <div className={'fly ' + (fly.seat === me ? 'me' : 'them')} key={fly.id}><img src={sprites[28]} alt="" />{fly.n > 1 && <img src={sprites[28]} alt="" />}</div>}
    <div className="mine">
      {coach && <div className={'coach' + (coach.wait ? ' wait' : '')} role="status"><p key={coach.text}>{coach.text}</p><span className="steps" aria-label={`${coach.i + 1} / ${coach.n}`}>{Array.from({ length: coach.n }, (_, i) => <i key={i} className={i < coach.i ? 'ok' : i === coach.i ? 'now' : ''} />)}</span></div>}
      <div className="tools">
        <button type="button" className={'bazar' + (draw ? ' hot' : '')} disabled={!draw} style={snap.rules.mode === '4' || snap.rules.mode === '2x2' ? { visibility: 'hidden' } : undefined} onClick={() => { buzz(); table.act({ a: 'draw' }); }} aria-label={`Bazardan çək, ${snap.bazar} daş qalıb`}>
          <span className="pile">{sprites && [0, 1, 2].slice(0, Math.min(3, snap.bazar)).map((i) => <img key={i} src={sprites[28]} alt="" />)}</span><span>{snap.bazar ? <>Bazar <b>{snap.bazar}</b></> : 'Bazar boş'}</span>
        </button>
        <div className="say">
          {snap.rules.game === 'telefon' && snap.rules.hints && snap.board.order.length > 0 && <span className={'sum' + (sum % 5 === 0 && sum ? ' hit' : '')}>Uclar <b>{sum}</b></span>}
          {snap.bank > 0 && <span className="sum">Bank <b>{snap.bank}</b></span>}
          {snap.voice && <button type="button" className={'round' + (voice ? ' on' : '')} aria-pressed={voice} aria-label={voice ? 'Mikrofonu söndür' : 'Səsli danışığa qoşul'} onClick={() => void toggleVoice()}><Icon n={voice ? 'mic' : 'micoff'} s={20} /></button>}
          <button type="button" className="round" aria-label="İfadə göndər" onClick={() => setMenu('say')}><Icon n="chat" s={20} /></button>
        </div>
      </div>
      <div className={'turn' + (myTurn ? ' go' : '')} role="status" style={dealing ? { animation: `fade .25s ${DEAL - 200}ms both`, animationPlayState: hold ? 'paused' : undefined } : undefined}>
        {myTurn && <i key={t.seq} style={{ animationDuration: `${snap.turnMs}ms`, animationDelay: `${-(snap.turnMs - Math.max(0, t.deadline - Date.now()))}ms` }} />}
        <span>{word}</span>
        {bubbles.filter((b) => b.seat === me).map((b) => <Bub key={b.id} b={b} />)}
      </div>
      {myTurn && combos.length > 0 && <div className="combos">{combos.map((c, i) => <button type="button" className={'combo' + (i ? ' alt' : '') + (coach?.combo ? ' tip' : '')} key={c.plays.map((p) => p.tile).join()} aria-label={`${c.plays.map((p) => name(p.tile)).join(' və ')} birlikdə at, ${c.score} xal`} onClick={() => { buzz('heavy'); commit(c.plays); }}>{sprites && <span>{c.plays.map((p) => <img key={p.tile} src={sprites[p.tile]} alt="" />)}</span>}{c.plays.length} qoşa at <b>+{c.score}</b></button>)}</div>}
      <div className="hand" style={{ '--n': per } as CSSProperties}>
        {snap.my.map((x, i) => {
          const ok = live.has(x), dim = myTurn && !ok && snap.rules.hints;
          return <button type="button" key={`${snap.hand}-${x}`} className={`dom${ok && snap.rules.hints ? ' ok' : ''}${dim ? ' dim' : ''}${sel === x ? ' sel' : ''}${drag?.tile === x ? ' gone' : ''}${coach?.tile === x ? ' tip' : ''}${myTurn && pair.has(x) ? ' pair' : ''}`} style={{ animationDelay: `${(dealing ? DEAL - 520 : 0) + Math.min(i, 9) * 55}ms`, animationPlayState: hold ? 'paused' : undefined }}
            aria-label={`${name(x)}${ok ? ', oynamaq olar' : ''}`} aria-disabled={!ok} onPointerDown={down(x)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={(e) => { if (!dragged.current) tap(x, e.currentTarget); }}>
            {sprites ? <img src={sprites[x]} alt="" draggable={false} /> : <span className="ph" />}</button>;
        })}
      </div>
    </div>
    {drag && sprites && <img className="lift" ref={lift} src={sprites[drag.tile]} style={{ transform: `translate3d(${drag.x}px,${drag.y - 46}px,0) translate(-50%,-50%) scale(1.12)` }} alt="" />}
    {menu === 'say' && <Sheet close={() => setMenu(null)} title="Masaya de"><div className="emo">{EMOJI.map((e, i) => <button type="button" key={e} onClick={() => { table.say({ emoji: i }); setMenu(null); }}>{e}</button>)}</div><div className="phr">{PHRASES.map((p, i) => <button type="button" key={p} onClick={() => { table.say({ phrase: i }); setMenu(null); }}>{p}</button>)}</div></Sheet>}
    {menu === 'log' && <Sheet close={() => setMenu(null)} title="Gedişlər"><ol className="log">{t.log.slice().reverse().map(({ hand, ev }, i) => { const x = line(snap, ev); return x && <li key={t.log.length - i}><small>{hand}</small><span>{x[0]}</span>{x[1] && <b>{x[1]}</b>}</li>; })}</ol></Sheet>}
    {menu === 'leave' && <Confirm title={coach ? 'Dərsi keçirsiniz?' : 'Masadan çıxırsınız?'} text={coach ? 'Dərsi sonra ana səhifədən yenidən aça bilərsiniz.' : t.local ? 'Botla oyun dayanacaq.' : 'Yerinizə bot oynayacaq, 250 gümüş geri qaytarılmayacaq və reytinqiniz azala bilər.'} yes="Çıx" onYes={() => void table.leave()} close={() => setMenu(null)} />}
    {result && snap.phase !== 'play' && sprites && (coach ? coach.done && <Lesson /> : <Result t={t} sprites={sprites} />)}
  </div>;
}

function status(s: Snap, can: boolean, draw: boolean, sel: number | null, combo: boolean): string {
  if (s.phase !== 'play') return 'Əl bitdi';
  if (s.turn !== s.me) { const x = s.seats[s.turn]; return x.away ? `${x.name} masada deyil, bot oynayır` : `${x.name} düşünür`; }
  if (!s.board.order.length) return s.mustOpen !== null ? `Əli siz açırsınız: ${name(s.mustOpen)}` : 'Əli istədiyiniz daşla açın';
  if (sel !== null) return 'Daşın yerini seçin';
  if (can) return combo ? 'Növbə sizdədir, qoşalarınız birlikdə gedir' : 'Növbə sizdədir';
  return draw ? 'Uyğun daş yoxdur, bazardan çəkin' : 'Gedişiniz yoxdur, pas';
}
/** Rəqəm yeni hesaba sayılaraq çatır. Uçan xal çatana qədər gözləyir. */
function useCount(v: number) {
  const [x, setX] = useState(v), cur = useRef(v);
  useEffect(() => {
    const from = cur.current; if (from === v) return;
    if (v < from || matchMedia('(prefers-reduced-motion: reduce)').matches) { cur.current = v; setX(v); return; }
    let raf = 0; const t0 = performance.now() + 1150;
    const f = (now: number) => { const k = Math.min(1, Math.max(0, (now - t0) / 420)); cur.current = Math.round(from + (v - from) * k); setX(cur.current); if (k < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => { cancelAnimationFrame(raf); };
  }, [v]);
  return x;
}
function Shout({ k }: { k: 'fish' | 'ko' }) {
  return <div className={'shout ' + k} role="status"><strong>{k === 'fish' ? 'Balıq!' : 'Nokaut!'}</strong><span>{k === 'fish' ? 'Heç kimin gedişi qalmadı' : 'Bir gedişdə düz 35 xal'}</span>
    {k === 'fish' && <svg viewBox="0 0 120 60" aria-hidden="true"><path className="tail" d="M34 30 6 10q9 20 0 40z" /><path d="M28 30C44 6 84 4 112 30 84 56 44 54 28 30z" /><circle cx="93" cy="25" r="4" /><path className="scale" d="M52 18q8 12 0 24M64 14q10 16 0 32M76 13q10 17 0 34" /></svg>}</div>;
}
function Lesson() {
  return <div className="result won" role="dialog" aria-label="Dərs bitdi"><div className="card"><h2>Artıq oynaya bilirsiniz</h2>
    <ul className="know"><li><b>365 xal</b> yığan oyunu qazanır.</li><li><b>Balıq:</b> heç kimin gedişi qalmasa, əlində ən az xalı olan tərəf alır.</li><li><b>Nokaut:</b> bir gedişdə düz 35 xal oyunu dərhal bitirir.</li></ul>
    <Btn kind="tile" cls="wide" onClick={() => { table.close(); startLocal({ ...DEFAULT_RULES, game: 'telefon', mode: '2' }, 'easy'); }}>Asan botla ilk oyun</Btn>
    <div className="row2"><Btn onClick={() => table.close()}>Ana səhifə</Btn><Btn onClick={() => { table.close(); startLesson(); }}>Dərsi təkrarla</Btn></div></div></div>;
}
function Score({ v: real, p, l, me }: { v: number; p: number; l: string; me?: boolean }) { const v = useCount(real); return <span className={'pt' + (me ? ' me' : '')} data-score={real}><small>{l}</small><b key={real}>{v}</b>{p > 0 && <em>{p}/13</em>}</span>; }
function Bub({ b }: { b: { phrase?: number; emoji?: number } }) { return <span className={'bub' + (b.emoji !== undefined ? ' big' : '')}>{b.emoji !== undefined ? EMOJI[b.emoji] : PHRASES[b.phrase!]}</span>; }

function Plate({ snap, s, deadline, seq, back, voice, score, bubble }: { snap: Snap; s: number; deadline: number; seq: number; back?: string; voice?: boolean; score: number | null; bubble?: { id: number; phrase?: number; emoji?: number } }) {
  const x = snap.seats[s], on = snap.phase === 'play' && snap.turn === s, mate = snap.rules.mode === '2x2' && s % 2 === snap.me % 2, c = snap.counts[s];
  return <div className={`plate${on ? ' on' : ''}${x.away ? ' away' : ''}${mate ? ' mate' : ''}`} data-seat={s}>
    <span className="av"><Avatar i={x.avatar} s={44} />{on && <svg className="ring" viewBox="0 0 52 52" key={seq}><rect x="2" y="2" width="48" height="48" rx="15" pathLength={100} style={{ animationDuration: `${snap.turnMs}ms`, animationDelay: `${-(snap.turnMs - Math.max(0, deadline - Date.now()))}ms` }} /></svg>}{voice && <i className="mic"><Icon n="mic" s={12} /></i>}</span>
    <span className="who"><b>{x.name}</b><small>{mate ? 'Yoldaşınız' : x.bot ? 'Bot' : x.away ? 'Masada deyil' : x.rating}</small></span>
    {score !== null && <span className="own">{score}</span>}
    <span className="held" aria-label={`${c} daş`}>{back && Array.from({ length: Math.min(c, 10) }, (_, i) => <img key={i} src={back} alt="" />)}<b>{c}</b></span>
    {bubble && <Bub b={bubble} key={bubble.id} />}
  </div>;
}

function line(s: Snap, e: TableState['log'][number]['ev']): [string, string?] | null {
  const w = (i: number) => (i === s.me ? 'Siz' : s.seats[i].name);
  if (e.t === 'play') return [`${w(e.seat)}: ${e.plays.map((p) => name(p.tile)).join(' + ')}`, e.score ? `+${e.score}` : undefined];
  if (e.t === 'draw') return [`${w(e.seat)}: bazardan ${e.n} daş`];
  if (e.t === 'pass') return [`${w(e.seat)}: pas`];
  if (e.t === 'handEnd') return ['Əlin sonu', e.result.bonus ? `+${e.result.bonus}` : undefined];
  if (e.t === 'deal') return [e.redeal ? 'Daşlar yenidən paylandı' : 'Daşlar paylandı'];
  return null;
}

function Result({ t, sprites }: { t: TableState; sprites: string[] }) {
  const { snap } = t, r = snap.result!, my = teamOf(snap.rules.mode, snap.me), end = snap.phase === 'gameEnd';
  const [ready, setReady] = useState(false), silver = useStore((s) => s.me?.silver ?? 0), uid = useStore((s) => s.me?.id), g = t.again;
  const asked = !!g && g.want.includes(uid ?? ''), other = g?.want.find((x) => x !== uid), otherName = snap.seats.find((x) => x.uid === other)?.name;
  const won = end ? snap.winner === my : r.team === my;
  const nameT = (k: number) => (k === my ? (snap.rules.mode === '2x2' ? 'Siz və yoldaşınız' : 'Siz') : snap.seats.filter((_, i) => teamOf(snap.rules.mode, i) === k).map((x) => x.name).join(' və '));
  const title = end ? (won ? (snap.dominantWin ? 'Dominant qələbə!' : 'Qələbə sizindir') : `${nameT(snap.winner)} qazandı`) : r.kind === 'tie' ? 'Heç-heçə' : r.team === my ? 'Əl sizindir' : `Əl: ${nameT(r.team)}`;
  const why = r.kind === 'knockout' ? 'Bir gedişdə düz 35 xal: nokaut.' : r.kind === 'tie' ? (snap.rules.game === 'd101' ? `Masa bağlandı, xallar bərabərdir. Bankda ${snap.bank} xal gözləyir.` : 'Masa bağlandı, xallar bərabərdir. Heç kimə xal yazılmır.')
    : r.note === 'over300' ? '300-ü keçən tərəfə əl bonusu yazılmır.' : r.note === 'pending' ? `${r.bonus} xal yığıldı. Hesab 13-də açılır.` : r.note === 'opened' ? `${r.bonus} xal. Hesab açıldı!` : r.kind === 'blocked' ? `Balıq! Əlində ən az xal qalan +${r.bonus} alır.` : `Rəqiblərin əlindən +${r.bonus} xal.`;
  return <div className={'result' + (end ? ' end' : '') + (won ? ' won' : '')} role="dialog" aria-label={title}><div className="card">
    <h2>{title}</h2><p>{why}</p>
    <div className="hands">{r.hands.map((h, i) => <div key={i}><span><Avatar i={snap.seats[i].avatar} s={26} />{i === snap.me ? 'Siz' : snap.seats[i].name}</span><span className="left">{h.length ? <>{h.map((x) => <img key={x} src={sprites[x]} alt={name(x)} />)}<b>{handPips(h) || (h.length === 1 && isDouble(h[0]) && snap.rules.game === 'd101' ? 10 : 0)}</b></> : <em>daş qalmadı</em>}</span></div>)}</div>
    <div className="final">{snap.scores.map((v, k) => <div key={k} className={k === my ? 'me' : ''}><small>{nameT(k)}</small><b>{v}</b><i style={{ width: `${Math.min(100, (v / target(snap.rules)) * 100)}%` }} /></div>)}</div>
    {end && t.reward && <ul className="reward"><li>+{t.reward.xp} XP</li>{t.reward.silver > 0 && <li>+{t.reward.silver} gümüş</li>}{snap.ranked && <li>{signed(t.reward.delta)} reytinq</li>}{!snap.ranked && !snap.tournament && snap.seats.filter((x) => x.uid).length > 1 && snap.rules.mode !== '2x2' && <li>Reytinqsiz: bu rəqiblə günlük hədd dolub</li>}{t.reward.achievements.map((a) => <li key={a} className="ach">Nailiyyət: {a}</li>)}</ul>}
    {end && g && !t.local && (g.off ? <p className="again">{g.off === 'Vaxt bitdi' ? 'Revanş vaxtı bitdi' : `${g.off} masadan qalxdı`}</p>
      : <><Btn kind="tile" cls="wide" disabled={asked || silver < ENTRY} onClick={() => void table.rematch(true)}>{asked ? `Razılıq gözlənilir (${g.want.length}/${g.need})` : other ? 'Razıyam, bir də oynayaq' : 'Revanş'}</Btn><p className="again">{silver < ENTRY ? `Giriş ${ENTRY} gümüşdür, gümüşünüz çatmır` : other && !asked ? `${otherName} revanş istəyir` : `Eyni rəqiblər, eyni qaydalar. Giriş ${ENTRY} gümüş`}</p></>)}
    {end ? <div className="row2"><Btn onClick={() => table.close()}>{snap.tournament ? 'Turnirə qayıt' : 'Ana səhifə'}</Btn>{t.local ? <Btn kind="tile" onClick={() => { const l = lastLocal!; table.close(); startLocal(l.rules, l.level); }}>Yenə oyna</Btn> : !snap.tournament && <Btn kind={g && !g.off ? 'ghost' : 'tile'} onClick={() => { table.close(); set({ stack: [{ n: 'home' }, { n: 'create' }] }); }}>Yeni masa</Btn>}</div>
      : <Btn kind="tile" cls="wide" disabled={ready} onClick={() => { setReady(true); table.ready(); }}>{ready ? 'Rəqib gözlənilir' : 'Növbəti əl'}</Btn>}
    <small className="meta">{GAME[snap.rules.game]}, {nth(snap.hand)} əl</small>
  </div></div>;
}
