import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { canDraw, endsSum, handPips, isDouble, legalMoves, moveScore, target, teamOf, TILES, type Play } from '../../shared/engine.ts';
import { EMOJI, PHRASES } from '../../shared/proto.ts';
import type { Snap } from '../../shared/table.ts';
import { hooks, lastLocal, set, startLocal, table, toggleVoice, useStore, type TableState } from '../store.ts';
import { buzz, clack, prefs, sfx } from '../sound.ts';
import { TableScene, type Choice } from '../three/scene.ts';
import { Avatar, Btn, Confirm, GAME, Icon, Sheet, signed, useSprites } from '../ui.tsx';

const name = (t: number) => `${TILES[t][0]}-${TILES[t][1]}`;
const ENDS: Record<string, string> = { L: 'sol uca', R: 'sağ uca', U: 'yuxarı uca', D: 'aşağı uca' };
const keyOf = (p: Play[]) => p.map((x) => x.tile + x.end).join('+');

export function TableScreen({ t }: { t: TableState }) {
  const { snap } = t, me = snap.me, n = snap.seats.length;
  const sprites = useSprites();
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<TableScene | null>(null), root = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ tile: number; x: number; y: number } | null>(null);
  const [pop, setPop] = useState<{ id: number; x: number; y: number; n: number } | null>(null);
  const [fly, setFly] = useState<{ id: number; seat: number; n: number } | null>(null);
  const [menu, setMenu] = useState<'say' | 'log' | 'leave' | null>(null);
  const [result, setResult] = useState(false);
  const [glOk, setGl] = useState(true), [gen, setGen] = useState(0);
  const bubbles = useStore((s) => s.bubbles), voiceOn = useStore((s) => s.voiceOn), voice = useStore((s) => s.voice), online = useStore((s) => s.status);
  const myTurn = snap.phase === 'play' && snap.turn === me;
  const view = useMemo(() => ({ rules: snap.rules, board: snap.board, mustOpen: snap.mustOpen }), [snap]);
  const moves = useMemo(() => (myTurn ? legalMoves(view, snap.my) : []), [view, myTurn, snap]);
  const live = useMemo(() => new Set(moves.flat().map((p) => p.tile)), [moves]);
  const draw = myTurn && canDraw(snap.rules, snap.bazar, moves.length > 0, !snap.board.order.length);
  const others = Array.from({ length: n - 1 }, (_, i) => (me + 1 + i) % n);
  const choices = useMemo<Choice[]>(() => (sel === null ? [] : moves.filter((m) => m.length === 1 && m[0].tile === sel).map((m) => ({ key: keyOf(m), plays: m, end: m[0].end as Choice['end'] }))), [sel, moves]);
  const combo = useMemo(() => {
    const c = moves.filter((m) => m.length > 1 && (sel === null || m.some((p) => p.tile === sel)));
    return c.sort((a, b) => b.length - a.length || moveScore(view, b) - moveScore(view, a))[0] ?? null;
  }, [moves, sel, view]);

  /* 3D səhnə */
  useEffect(() => {
    let sc: TableScene;
    try { sc = new TableScene(canvas.current!, () => { setTimeout(() => setGen((g) => g + 1), 300); }); } catch { setGl(false); return; }
    scene.current = sc;
    const ro = new ResizeObserver(() => sc.resize()); ro.observe(root.current!);
    sc.setBoard(snap.board, null);
    return () => { ro.disconnect(); scene.current = null; sc.dispose(); };
  }, [gen]);
  useLayoutEffect(() => {
    const f = () => {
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
    const sc = scene.current, play = t.evs.find((e) => e.t === 'play'), dealt = t.evs.some((e) => e.t === 'deal');
    if (sc) {
      const scored = play?.t === 'play' ? play : null;
      sc.setBoard(snap.board, !first && scored ? seatPoint(scored.seat) : null, (i) => {
        if (!scored) return;
        clack(scored.score ? 1 : 0.75); buzz(scored.score >= 15 ? 'heavy' : 'medium');
        if (i === snap.board.order.length - 1 && scored.score) {
          const p = sc.slotAt(i); sfx.score(scored.score);
          if (p) { const id = Date.now(); setPop({ id, ...p, n: scored.score }); setTimeout(() => setPop((x) => (x?.id === id ? null : x)), 1500); }
          sc.celebrate(Object.values(snap.board.tips).filter((x, k, a) => x >= 0 && a.indexOf(x) === k));
        }
      });
    }
    dropAt.current = null;
    if (dealt) { sfx.shuffle(); setResult(false); }
    const d = t.evs.find((e) => e.t === 'draw');
    if (d?.t === 'draw') { clack(0.35); const id = Date.now(); setFly({ id, seat: d.seat, n: d.n }); setTimeout(() => setFly((x) => (x?.id === id ? null : x)), 700); }
    if (snap.phase !== 'play') {
      const w = snap.result?.team === teamOf(snap.rules.mode, me);
      const h = setTimeout(() => { setResult(true); if (snap.phase === 'gameEnd') { if (snap.winner === teamOf(snap.rules.mode, me)) sfx.win(); else sfx.lose(); } else if (w) sfx.score(20); }, first ? 0 : 1300);
      return () => clearTimeout(h);
    }
    if (snap.turn === me && play && !dealt) setTimeout(() => sfx.turn(), 380);
  }, [t.seq]);
  useEffect(() => { scene.current?.setChoices(snap.board.order.length ? choices : [], snap.rules.game); const c = canvas.current!; delete c.dataset.choices; if (!choices.length) return; const h = setTimeout(() => { c.dataset.choices = JSON.stringify(scene.current?.choicesAt() ?? []); }, 450); return () => clearTimeout(h); }, [choices, gen]);
  // Avtomatik çəkim ayarı
  useEffect(() => { if (draw && !moves.length && prefs.autoDraw) { const h = setTimeout(() => table.act({ a: 'draw' }), 650); return () => clearTimeout(h); } }, [draw, moves, t.seq]);
  useEffect(() => { hooks.leaveAsk = () => (snap.phase === 'gameEnd' ? table.close() : setMenu('leave')); return () => { hooks.leaveAsk = () => {}; }; }, [snap.phase]);

  const commit = (p: Play[], at?: { x: number; y: number }) => { dropAt.current = at ?? null; setSel(null); buzz(); table.act({ a: 'play', plays: p }); };
  const tap = (tile: number, el: HTMLElement) => {
    if (!live.has(tile)) return;
    const o = moves.filter((m) => m.length === 1 && m[0].tile === tile), b = el.getBoundingClientRect(), r = root.current!.getBoundingClientRect();
    if (o.length === 1 && (sel === tile || !combo)) return commit(o[0], { x: b.left - r.left + b.width / 2, y: b.top - r.top + b.height / 2 });
    setSel(sel === tile ? null : tile); sfx.tap();
  };
  /* Daşı sürükləmək */
  const press = useRef<{ tile: number; x: number; y: number; on: boolean; el: HTMLElement } | null>(null);
  const down = (tile: number) => (e: React.PointerEvent<HTMLButtonElement>) => { if (live.has(tile)) { press.current = { tile, x: e.clientX, y: e.clientY, on: false, el: e.currentTarget }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } } };
  const move = (e: React.PointerEvent) => {
    const p = press.current; if (!p) return;
    if (!p.on && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) { p.on = true; setSel(p.tile); }
    if (p.on) { const r = root.current!.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; setDrag({ tile: p.tile, x, y }); scene.current?.hover(scene.current.pick(x, y - 46, 70)); }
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
  const sum = endsSum(snap.board);

  return <div className={'table' + (n > 2 ? ' many' : '')} ref={root}>
    <canvas ref={canvas} key={gen} onPointerDown={(e) => { const r = root.current!.getBoundingClientRect(), k = scene.current?.pick(e.clientX - r.left, e.clientY - r.top); const c = choices.find((x) => x.key === k); if (c) commit(c.plays); else setSel(null); }} />
    {choices.length > 0 && <div className="sr">{choices.map((c) => <button type="button" key={c.key} onClick={() => commit(c.plays)}>{name(c.plays[0].tile)} daşını {ENDS[c.plays[0].end as string] ?? 'masaya'} qoy</button>)}</div>}
    {!glOk && <div className="nogl">Bu cihazda 3D qrafika açılmadı. Brauzeri yeniləyin və ya başqa cihazdan girin.</div>}
    <div className="top">
      <button type="button" className="round" aria-label="Masadan çıx" onClick={() => hooks.leaveAsk()}><Icon n="exit" s={20} /></button>
      <div className="score" aria-label="Hesab">
        {snap.scores.length === 2 ? <><Score v={snap.scores[myTeam]} p={snap.pending[myTeam]} l={n > 2 ? 'Biz' : 'Siz'} me /><span className="goal"><b>{target(snap.rules)}</b><small>{snap.hand}-ci əl</small></span><Score v={snap.scores[1 - myTeam]} p={snap.pending[1 - myTeam]} l={n > 2 ? 'Onlar' : 'Rəqib'} /></>
          : <><Score v={snap.scores[me]} p={snap.pending[me]} l="Siz" me /><span className="goal"><b>{target(snap.rules)}</b><small>{snap.hand}-ci əl</small></span></>}
      </div>
      <button type="button" className="round" aria-label="Gedişlər" onClick={() => setMenu('log')}><Icon n="clock" s={20} /></button>
    </div>
    <div className="rivals">
      {others.map((s) => <Plate key={s} snap={snap} s={s} deadline={t.deadline} seq={t.seq} back={sprites?.[28]} voice={voiceOn[s]} score={snap.scores.length > 2 ? snap.scores[s] : null} bubble={bubbles.find((b) => b.seat === s)} />)}
    </div>
    {pop && <div className="pop" key={pop.id} style={{ left: pop.x, top: pop.y }}>+{pop.n}</div>}
    {fly && sprites && <div className={'fly ' + (fly.seat === me ? 'me' : 'them')} key={fly.id}><img src={sprites[28]} alt="" />{fly.n > 1 && <img src={sprites[28]} alt="" />}</div>}
    <div className="mine">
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
      <div className={'turn' + (myTurn ? ' go' : '')} role="status">
        {myTurn && <i key={t.seq} style={{ animationDuration: `${snap.turnMs}ms`, animationDelay: `${-(snap.turnMs - Math.max(0, t.deadline - Date.now()))}ms` }} />}
        <span>{word}</span>
        {bubbles.filter((b) => b.seat === me).map((b) => <Bub key={b.id} b={b} />)}
      </div>
      {combo && myTurn && <Btn kind="teal" cls="combo" onClick={() => commit(combo)}>Qoşaları birlikdə at: +{moveScore(view, combo)}</Btn>}
      <div className="hand" style={{ '--n': per } as CSSProperties}>
        {snap.my.map((x, i) => {
          const ok = live.has(x), dim = myTurn && !ok && snap.rules.hints;
          return <button type="button" key={`${snap.hand}-${x}`} className={`dom${ok && snap.rules.hints ? ' ok' : ''}${dim ? ' dim' : ''}${sel === x ? ' sel' : ''}${drag?.tile === x ? ' gone' : ''}`} style={{ animationDelay: `${Math.min(i, 9) * 45}ms` }}
            aria-label={`${name(x)}${ok ? ', oynamaq olar' : ''}`} aria-disabled={!ok} onPointerDown={down(x)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={(e) => { if (!dragged.current) tap(x, e.currentTarget); }}>
            {sprites ? <img src={sprites[x]} alt="" draggable={false} /> : <span className="ph" />}</button>;
        })}
      </div>
    </div>
    {drag && sprites && <img className="lift" src={sprites[drag.tile]} style={{ left: drag.x, top: drag.y - 46 }} alt="" />}
    {menu === 'say' && <Sheet close={() => setMenu(null)} title="Masaya de"><div className="emo">{EMOJI.map((e, i) => <button type="button" key={e} onClick={() => { table.say({ emoji: i }); setMenu(null); }}>{e}</button>)}</div><div className="phr">{PHRASES.map((p, i) => <button type="button" key={p} onClick={() => { table.say({ phrase: i }); setMenu(null); }}>{p}</button>)}</div></Sheet>}
    {menu === 'log' && <Sheet close={() => setMenu(null)} title="Gedişlər"><ol className="log">{t.log.slice().reverse().map(({ hand, ev }, i) => { const x = line(snap, ev); return x && <li key={t.log.length - i}><small>{hand}</small><span>{x[0]}</span>{x[1] && <b>{x[1]}</b>}</li>; })}</ol></Sheet>}
    {menu === 'leave' && <Confirm title="Masadan çıxırsınız?" text={t.local ? 'Botla oyun dayanacaq.' : 'Yerinizə bot oynayacaq, 250 gümüş geri qaytarılmayacaq və reytinqiniz azala bilər.'} yes="Çıx" onYes={() => void table.leave()} close={() => setMenu(null)} />}
    {result && snap.phase !== 'play' && sprites && <Result t={t} sprites={sprites} />}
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
function Score({ v, p, l, me }: { v: number; p: number; l: string; me?: boolean }) { return <span className={'pt' + (me ? ' me' : '')}><small>{l}</small><b key={v}>{v}</b>{p > 0 && <em>{p}/13</em>}</span>; }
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
  const [ready, setReady] = useState(false);
  const won = end ? snap.winner === my : r.team === my;
  const nameT = (k: number) => (k === my ? (snap.rules.mode === '2x2' ? 'Siz və yoldaşınız' : 'Siz') : snap.seats.filter((_, i) => teamOf(snap.rules.mode, i) === k).map((x) => x.name).join(' və '));
  const title = end ? (won ? (snap.dominantWin ? 'Dominant qələbə!' : 'Qələbə sizindir') : `${nameT(snap.winner)} qazandı`) : r.kind === 'tie' ? 'Heç-heçə' : r.team === my ? 'Əl sizindir' : `Əl: ${nameT(r.team)}`;
  const why = r.kind === 'knockout' ? 'Bir gedişdə düz 35 xal: nokaut.' : r.kind === 'tie' ? (snap.rules.game === 'd101' ? `Masa bağlandı, xallar bərabərdir. Bankda ${snap.bank} xal gözləyir.` : 'Masa bağlandı, xallar bərabərdir. Heç kimə xal yazılmır.')
    : r.note === 'over300' ? '300-ü keçən tərəfə əl bonusu yazılmır.' : r.note === 'pending' ? `${r.bonus} xal yığıldı. Hesab 13-də açılır.` : r.note === 'opened' ? `${r.bonus} xal. Hesab açıldı!` : r.kind === 'blocked' ? `Balıq! Əlində ən az xal qalan +${r.bonus} alır.` : `Rəqiblərin əlindən +${r.bonus} xal.`;
  return <div className={'result' + (end ? ' end' : '') + (won ? ' won' : '')} role="dialog" aria-label={title}><div className="card">
    <h2>{title}</h2><p>{why}</p>
    <div className="hands">{r.hands.map((h, i) => <div key={i}><span><Avatar i={snap.seats[i].avatar} s={26} />{i === snap.me ? 'Siz' : snap.seats[i].name}</span><span className="left">{h.length ? <>{h.map((x) => <img key={x} src={sprites[x]} alt={name(x)} />)}<b>{handPips(h) || (h.length === 1 && isDouble(h[0]) && snap.rules.game === 'd101' ? 10 : 0)}</b></> : <em>daş qalmadı</em>}</span></div>)}</div>
    <div className="final">{snap.scores.map((v, k) => <div key={k} className={k === my ? 'me' : ''}><small>{nameT(k)}</small><b>{v}</b><i style={{ width: `${Math.min(100, (v / target(snap.rules)) * 100)}%` }} /></div>)}</div>
    {end && t.reward && <ul className="reward"><li>+{t.reward.xp} XP</li>{t.reward.silver > 0 && <li>+{t.reward.silver} gümüş</li>}{snap.ranked && <li>{signed(t.reward.delta)} reytinq</li>}{t.reward.achievements.map((a) => <li key={a} className="ach">Nailiyyət: {a}</li>)}</ul>}
    {end ? <div className="row2"><Btn onClick={() => table.close()}>{snap.tournament ? 'Turnirə qayıt' : 'Ana səhifə'}</Btn>{t.local ? <Btn kind="tile" onClick={() => { const l = lastLocal!; table.close(); startLocal(l.rules, l.level); }}>Yenə oyna</Btn> : !snap.tournament && <Btn kind="tile" onClick={() => { table.close(); set({ stack: [{ n: 'home' }, { n: 'create' }] }); }}>Yeni masa</Btn>}</div>
      : <Btn kind="tile" cls="wide" disabled={ready} onClick={() => { setReady(true); table.ready(); }}>{ready ? 'Rəqib gözlənilir' : 'Növbəti əl'}</Btn>}
    <small className="meta">{GAME[snap.rules.game]}, {snap.hand}-ci əl</small>
  </div></div>;
}
