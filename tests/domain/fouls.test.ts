import { describe, it, expect } from 'vitest';
import { computeBoxScore } from '../../src/domain/stats';
import type { Game, GameEvent } from '../../src/domain/types';

const game: Game = {
  id: 'g1', tournamentId: null, date: '2026-12-20', opponentName: 'Opp',
  home: [{ id: 'h1', number: '4', name: 'A' }], away: [{ id: 'a1', number: '7', name: '' }],
  periodCount: 4, currentPeriod: 1, minutes: {}, status: 'live', createdAt: 0,
};
let n = 0;
function e(p: Partial<GameEvent>): GameEvent {
  n++;
  return { id: `e${n}`, gameId: 'g1', side: 'home', playerId: 'h1', type: 'PF', period: 1, createdAt: n, ...p };
}

describe('foul counters', () => {
  it('foul type counters default personal', () => {
    const s = computeBoxScore(game, [e({})]).home.players[0].stats;
    expect(s.pf).toBe(1);
    expect(s.techFouls).toBe(0);
    expect(s.unsportsmanlikeFouls).toBe(0);
    expect(s.disqualifyingFouls).toBe(0);
    expect(s.ftFoulsGiven).toBe(0);
  });

  it('counts technical unsportsmanlike disqualifying', () => {
    const s = computeBoxScore(game, [
      e({ foulType: 'technical' }), e({ foulType: 'technical' }),
      e({ foulType: 'unsportsmanlike' }), e({ foulType: 'disqualifying' }),
    ]).home.players[0].stats;
    expect(s.pf).toBe(4);
    expect(s.techFouls).toBe(2);
    expect(s.unsportsmanlikeFouls).toBe(1);
    expect(s.disqualifyingFouls).toBe(1);
  });

  it('ftFoulsGiven counts shooting and linked fouls once', () => {
    const shooting = e({ id: 'f1', foulType: 'shooting' });
    const personalLinked = e({ id: 'f2' });
    const box = computeBoxScore(game, [
      shooting, personalLinked,
      e({ side: 'away', playerId: 'a1', type: 'FT_MADE', linkedFoulId: 'f1' }),
      e({ side: 'away', playerId: 'a1', type: 'FT_MISS', linkedFoulId: 'f1' }),
      e({ side: 'away', playerId: 'a1', type: 'FT_MADE', linkedFoulId: 'f2' }),
    ]);
    expect(box.home.players[0].stats.ftFoulsGiven).toBe(2);
    expect(box.home.totals.ftFoulsGiven).toBe(2);
  });

  it('dangling linkedFoulId is ignored', () => {
    const box = computeBoxScore(game, [
      e({ side: 'away', playerId: 'a1', type: 'FT_MADE', linkedFoulId: 'gone' }),
    ]);
    expect(box.home.totals.ftFoulsGiven).toBe(0);
    expect(box.away.players[0].stats.ftm).toBe(1);
  });
});
