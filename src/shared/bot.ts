import { act, applyPlays, canDraw, endsSum, handPips, isDouble, moveScore, movesFor, openEnds, pips, TILES, view, type Action, type Play, type Rng, type State } from './engine.ts';

export type Level = 'easy' | 'medium' | 'hard';

/** Bot yalnız öz əlini və açıq lövhəni görür: rəqibin daşlarına baxmır. */
export function botAction(s: State, seat: number, level: Level, rng: Rng): Action {
  const moves = movesFor(s, seat);
  if (!moves.length)
    return canDraw(s.rules, s.bazar.length, false, !s.board.order.length) ? { a: 'draw' } : { a: 'pass' };
  const pick = (m: Play[]): Action => ({ a: 'play', plays: m });
  if (level === 'easy') return pick(moves[Math.floor(rng() * moves.length)]);

  const hand = s.hands[seat];
  const seen = new Set([...hand, ...s.board.order.map((p) => p.tile)]);
  const unseen = TILES.map((_, i) => i).filter((t) => !seen.has(t));
  let best = moves[0], bestV = -Infinity;
  for (const m of moves) {
    const score = moveScore(view(s), m);
    let v = score * 2 + m.reduce((a, p) => a + pips(p.tile) * 0.35 + (isDouble(p.tile) ? 2 : 0), 0) + rng() * 0.5;
    if (level === 'hard') {
      if (score === 35 && s.rules.knockout35) return pick(m);
      const board = applyPlays(s.board, m, s.rules.game);
      const rest = hand.filter((t) => !m.some((p) => p.tile === t));
      if (!rest.length) v += 40;
      const nv = { ...view(s), board, mustOpen: null };
      // Görünməyən daşlara görə rəqibin gözlənilən cavab xalı
      if (s.rules.game === 'telefon') {
        const replies = unseen.map((t) => Math.max(0, ...openEnds(board)
          .filter((e) => TILES[t].includes(e.value)).map((e) => moveScore(nv, [{ tile: t, end: e.end }]))));
        const avg = replies.reduce((a, b) => a + b, 0) / Math.max(1, replies.length);
        v -= avg * 1.6;
        if (endsSum(board) > 20) v -= 1;
      }
      // Əldə davam üçün seçim saxla
      const vals = new Set(openEnds(board).map((e) => e.value));
      v += rest.filter((t) => vals.has(TILES[t][0]) || vals.has(TILES[t][1])).length * 1.2;
      v -= handPips(rest) * 0.05;
    }
    if (v > bestV) { bestV = v; best = m; }
  }
  return pick(best);
}

/** İki bot arasındakı oyunu dərhal sonuna qədər oynayır (turnir üçün) */
export function playOut(s: State, rng: Rng, next: (s: State, r: Rng) => unknown, level: Level = 'medium') {
  for (let i = 0; i < 100000 && s.phase !== 'gameEnd'; i++)
    if (s.phase === 'handEnd') next(s, rng); else act(s, s.turn, botAction(s, s.turn, level, rng), rng);
  return s;
}
