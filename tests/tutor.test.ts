import { describe, expect, it, vi } from 'vitest';
import type { Ev } from '../src/shared/engine.ts';
import { movesFor } from '../src/shared/engine.ts';
import type { Snap } from '../src/shared/table.ts';
import { STEPS, Tutor, type Coach } from '../src/client/tutor.ts';

describe('Dərs', () => {
  // Qolu yuxarı da, aşağı da seçmək olar: hər iki yolda dərs sona çatmalıdır
  for (const last of [false, true]) it(`ssenari əsl qaydalarla sona qədər gedir (${last ? 'aşağı' : 'yuxarı'} qol)`, () => {
    vi.useFakeTimers();
    const got: { evs: Ev[]; snap: Snap; c: Coach }[] = [];
    const t = new Tutor({ name: 'Siz', avatar: 0 }, (evs, snap, c) => got.push({ evs, snap, c }));
    const scores: number[] = [];
    for (const st of STEPS) {
      const c = got.at(-1)!.c; expect(c.text).toBe(st.say); expect(c.wait).toBe(false);
      if (st.draw) { expect(t.play({ a: 'play', plays: [] })).toBeTruthy(); expect(t.play({ a: 'draw' })).toBeNull(); }
      else if (st.combo) { expect(t.play({ a: 'play', plays: movesFor(t.s, 0).find((x) => x.length === 1)! })).toBeTruthy(); expect(t.play({ a: 'play', plays: movesFor(t.s, 0).find((x) => x.length === 2)! })).toBeNull(); }
      else { const m = movesFor(t.s, 0).filter((x) => x.length === 1 && x[0].tile === c.tile); expect(m.length, st.say).toBeGreaterThan(0); t.play({ a: 'play', plays: m.at(last ? -1 : 0)! }); }
      const e = got.at(-1)!.evs[0]; scores.push(e.t === 'play' ? e.score : -1);
      vi.runAllTimers();
    }
    // 30 birinci əldən, 20 iki qoşadan, 15 rəqibin əlindən
    // Mətnlərdə vəd olunan xallar
    expect(scores).toEqual([0, 10, 0, 5, -1, -1, 5, 0, 0, 20]);
    // Rəqib heç bir gedişdə xal yazmır
    expect(got.flatMap((g) => g.evs).filter((e) => e.t === 'play' && e.seat === 1 && e.score)).toEqual([]);
    const end = got.at(-1)!; expect(end.c.done).toBe(true); expect(end.snap.result?.kind).toBe('out'); expect(end.snap.scores[0]).toBe(65);
    vi.useRealTimers();
  });
});
