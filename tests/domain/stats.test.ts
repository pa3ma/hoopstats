import { describe, it, expect } from 'vitest';
import { computeBoxScore, periodLabel } from '../../src/domain/stats';
import { TEAM_PLAYER_ID } from '../../src/domain/types';
import type { EventType, Game, GameEvent, Side } from '../../src/domain/types';

function makeGame(over: Partial<Game> = {}): Game {
  return {
    id: 'g1', tournamentId: null, date: '2026-12-20', opponentName: 'Opp',
    home: [{ id: 'h1', number: '4', name: 'A' }, { id: 'h2', number: '5', name: 'B' }],
    away: [{ id: 'a1', number: '7', name: '' }, { id: 'a2', number: '8', name: '' }],
    periodCount: 4, currentPeriod: 1, minutes: {}, status: 'live', createdAt: 0,
    ...over,
  };
}

let seq = 0;
function ev(side: Side, playerId: string, type: EventType, count = 1, period = 1): GameEvent[] {
  return Array.from({ length: count }, () => ({
    id: `e${seq++}`, gameId: 'g1', side, playerId, type, period, createdAt: seq,
  }));
}

describe('computeBoxScore', () => {
  it('computes points and percentages for home player', () => {
    const events = [
      ...ev('home', 'h1', 'FG2_MADE', 2), ...ev('home', 'h1', 'FG2_MISS'),
      ...ev('home', 'h1', 'FG3_MADE'), ...ev('home', 'h1', 'FT_MADE'), ...ev('home', 'h1', 'FT_MISS'),
    ];
    const s = computeBoxScore(makeGame(), events).home.players[0].stats;
    expect(s.pts).toBe(8);
    expect(s.fg2a).toBe(3);
    expect(s.fga).toBe(4);
    expect(s.fgm).toBe(3);
    expect(s.fgPct).toBe(0.75);
    expect(s.ftPct).toBe(0.5);
    expect(s.fg3Pct).toBe(1);
  });

  it('away categories never recorded are null, not zero', () => {
    const events = [...ev('away', 'a1', 'FG2_MADE'), ...ev('away', 'a1', 'PF')];
    const box = computeBoxScore(makeGame(), events);
    const a = box.away.players[0].stats;
    expect(a.pts).toBe(2);
    expect(a.pf).toBe(1);
    expect(a.reb).toBeNull();
    expect(a.ast).toBeNull();
    expect(a.fg2a).toBeNull();
    expect(a.fga).toBeNull();
    expect(a.fgPct).toBeNull();
    expect(a.eff).toBeNull();
    expect(a.fg2m).toBe(1);
    const h = box.home.players[1].stats;
    expect(h.reb).toBe(0);
    expect(h.ast).toBe(0);
    // totals follow the same null rules
    expect(box.away.totals.reb).toBeNull();
    expect(box.away.totals.pts).toBe(2);
    expect(box.away.teamRow.eff).toBeNull();
  });

  it('away category recorded for one player is zero for teammates', () => {
    const box = computeBoxScore(makeGame(), ev('away', 'a1', 'DREB'));
    const b = box.away.players[1].stats;
    expect(b.dreb).toBe(0);
    expect(b.oreb).toBeNull();
    expect(b.reb).toBeNull();
  });

  it('a TEAM event marks the category as recorded for the side', () => {
    const box = computeBoxScore(makeGame(), ev('away', TEAM_PLAYER_ID, 'OREB'));
    expect(box.away.players[0].stats.oreb).toBe(0);
    expect(box.away.teamRow.oreb).toBe(1);
    expect(box.away.totals.oreb).toBe(1);
  });

  it('eff formula', () => {
    const events = [
      ...ev('home', 'h1', 'FG2_MADE', 3), // 6 pts
      ...ev('home', 'h1', 'FT_MADE', 4),
      ...ev('home', 'h1', 'FG2_MISS', 4),
      ...ev('home', 'h1', 'FT_MISS'),
      ...ev('home', 'h1', 'OREB', 2), ...ev('home', 'h1', 'DREB', 3),
      ...ev('home', 'h1', 'AST', 3), ...ev('home', 'h1', 'STL'), ...ev('home', 'h1', 'BLK'),
      ...ev('home', 'h1', 'TO', 2),
    ];
    const s = computeBoxScore(makeGame(), events).home.players[0].stats;
    expect(s.pts).toBe(10);
    expect(s.reb).toBe(5);
    expect(s.eff).toBe(13);
  });

  it('double double and triple double', () => {
    const base = [...ev('home', 'h1', 'FT_MADE', 12), ...ev('home', 'h1', 'DREB', 10)];
    let s = computeBoxScore(makeGame(), base).home.players[0].stats;
    expect(s.dd).toBe(true);
    expect(s.td).toBe(false);
    s = computeBoxScore(makeGame(), [...base, ...ev('home', 'h1', 'AST', 10)]).home.players[0].stats;
    expect(s.td).toBe(true);
    expect(s.dd).toBe(true);
  });

  it('team row and totals include TEAM events', () => {
    const events = [...ev('home', 'h1', 'FG2_MADE'), ...ev('home', TEAM_PLAYER_ID, 'FG3_MADE')];
    const box = computeBoxScore(makeGame(), events);
    expect(box.home.teamRow.pts).toBe(3);
    expect(box.home.totals.pts).toBe(5);
    expect(box.final.home).toBe(5);
    expect(box.home.totals.min).toBeNull();
    expect(box.home.teamRow.min).toBeNull();
  });

  it('counts events for players not in the roster in the team row', () => {
    const box = computeBoxScore(makeGame(), ev('home', 'ghost', 'FT_MADE', 2));
    expect(box.home.teamRow.pts).toBe(2);
    expect(box.final.home).toBe(2);
  });

  it('period scores including overtime', () => {
    const events = [
      ...ev('home', 'h1', 'FT_MADE', 1, 5), ...ev('home', 'h1', 'FG2_MADE', 1, 1),
      ...ev('away', 'a1', 'FG3_MADE', 1, 2),
    ];
    const box = computeBoxScore(makeGame({ periodCount: 5 }), events);
    expect(box.periodScores.home).toEqual([2, 0, 0, 0, 1]);
    expect(box.periodScores.away).toEqual([0, 3, 0, 0, 0]);
    expect(box.final).toEqual({ home: 3, away: 3 });
  });

  it('minutes null when not entered', () => {
    const box = computeBoxScore(makeGame({ minutes: { 'home:h1': 12.5 } }), []);
    expect(box.home.players[0].stats.min).toBe(12.5);
    expect(box.home.players[1].stats.min).toBeNull();
  });

  it('astTo null when to is 0, ratio otherwise', () => {
    const s0 = computeBoxScore(makeGame(), ev('home', 'h1', 'AST', 3)).home.players[0].stats;
    expect(s0.astTo).toBeNull();
    const s1 = computeBoxScore(makeGame(), [...ev('home', 'h1', 'AST', 3), ...ev('home', 'h1', 'TO', 2)])
      .home.players[0].stats;
    expect(s1.astTo).toBe(1.5);
  });

  it('keeps roster order', () => {
    const box = computeBoxScore(makeGame(), []);
    expect(box.home.players.map((p) => p.player.id)).toEqual(['h1', 'h2']);
    expect(box.away.players.map((p) => p.player.id)).toEqual(['a1', 'a2']);
  });
});

describe('periodLabel', () => {
  it('labels quarters and overtimes', () => {
    expect(periodLabel(1)).toBe('Q1');
    expect(periodLabel(4)).toBe('Q4');
    expect(periodLabel(5)).toBe('OT1');
    expect(periodLabel(6)).toBe('OT2');
  });
});
