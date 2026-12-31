import { describe, expect, it } from 'vitest';
import { act, DEFAULT_RULES, movesFor, newGame, nextHand, type Game, type Mode, type Rng } from '../src/shared/engine.ts';
import { botAction } from '../src/shared/bot.ts';
import { layoutBoard } from '../src/shared/layout.ts';

const rngOf = (seed: number): Rng => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
describe('Simulyasiya: tam oyunlar (telefon)', () => {
  const game: Game = 'telefon';
  for (const mode of ['2', '3', '4', '2x2'] as Mode[]) for (const draw of [1, 2] as const)
    it(`${game} ${mode} çəkim ${draw}`, () => {
      const N = 40; let px = 99, tight = 0;
      for (let g = 0; g < N; g++) {
        const rng = rngOf(g * 977 + draw);
        const { state: s } = newGame({ ...DEFAULT_RULES, game, mode, draw, drawAnytime: g % 2 === 0 }, rng);
        let steps = 0;
        while (s.phase !== 'gameEnd') {
          if (++steps > 20000) throw new Error('oyun bitmir');
          if (s.phase === 'handEnd') {
            const { slots } = layoutBoard(s.board);
            const span = (k: 'x' | 'y', w: 'w' | 'h') => Math.max(...slots.map((q) => q[k] + q[w] / 2)) - Math.min(...slots.map((q) => q[k] - q[w] / 2));
            px = Math.min(px, 378 / (span('x', 'w') + 0.4), 470 / (span('y', 'h') + 0.4));
            for (let i = 0; i < slots.length; i++) for (let j = 0; j < i; j++) {
              const a = slots[i], b = slots[j];
              if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.01 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 0.01) tight++;
            }
            nextHand(s, rng); continue;
          }
          const all = [...s.hands.flat(), ...s.bazar, ...s.board.order.map((p) => p.tile)];
          if (new Set(all).size !== 28 || all.length !== 28) throw new Error('daş itdi');
          // Növbədəki oyunçunun həmişə qanuni hərəkəti olmalıdır
          act(s, s.turn, botAction(s, s.turn, (['easy', 'medium', 'hard'] as const)[(g + s.turn) % 3], rng), rng);
          if (s.phase === 'play') movesFor(s, s.turn);
          for (let i = 0; i < s.board.order.length; i++) {
            const p = s.board.order[i];
            if (p.double && p.inner !== p.outer) throw new Error('qoşa səhvi');
          }
        }
        expect(s.winner).toBeGreaterThanOrEqual(0);
      }
      expect(tight).toBe(0);
      // 390px enli telefonda daşın eni ən pis halda belə oxunaqlı qalır
      expect(px).toBeGreaterThan(15);
    }, 60000);

  it('çətin bot asan botu udur', () => {
    let hard = 0; const N = 80;
    for (let g = 0; g < N; g++) {
      const rng = rngOf(g + 5000); const { state: s } = newGame(DEFAULT_RULES, rng); const h = g % 2;
      while (s.phase !== 'gameEnd') s.phase === 'handEnd' ? nextHand(s, rng) : act(s, s.turn, botAction(s, s.turn, s.turn === h ? 'hard' : 'easy', rng), rng);
      if (s.winner === h) hard++;
    }
    expect(hard / N).toBeGreaterThan(0.7);
  });
});
