import { describe, it, expect } from 'vitest';
import { tournamentAverages } from '../../src/domain/averages';
import type { Game, GameEvent, EventType } from '../../src/domain/types';

const A = { id: 'a', number: '10', name: 'Alice' };
const B = { id: 'b', number: '4', name: 'Bob' };

function game(id: string, createdAt: number, over: Partial<Game> = {}): Game {
  return {
    id, tournamentId: 't1', date: '2026-12-20', opponentName: 'X',
    home: [A, B], away: [], periodCount: 4, currentPeriod: 1,
    minutes: {}, status: 'final', createdAt, ...over,
  };
}

let seq = 0;
function ev(gameId: string, playerId: string, type: EventType, side: 'home' | 'away' = 'home'): GameEvent {
  return { id: `e${seq++}`, gameId, side, playerId, type, period: 1, createdAt: seq };
}
function times(n: number, f: () => GameEvent): GameEvent[] { return Array.from({ length: n }, f); }

describe('tournamentAverages', () => {
  it('averages over games played only', () => {
    const games = [game('g1', 1), game('g2', 2)];
    const events = [
      ...times(5, () => ev('g1', 'a', 'FG2_MADE')),   // 10 pts
      ...times(10, () => ev('g2', 'a', 'FG2_MADE')),  // 20 pts
      ...times(2, () => ev('g1', 'b', 'FG2_MADE')),   // 4 pts
    ];
    const rows = tournamentAverages(games, events);
    const a = rows.find((r) => r.playerId === 'a')!;
    const b = rows.find((r) => r.playerId === 'b')!;
    expect(a).toMatchObject({ gp: 2, ppg: 15 });
    expect(b).toMatchObject({ gp: 1, ppg: 4 });
  });

  it('minutes alone counts as played', () => {
    const rows = tournamentAverages([game('g1', 1, { minutes: { 'home:a': 5 } })], []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ playerId: 'a', gp: 1, ppg: 0, rpg: 0, apg: 0 });
  });

  it('player without events or minutes excluded', () => {
    const rows = tournamentAverages([game('g1', 1)], [ev('g1', 'a', 'FG3_MADE')]);
    expect(rows.map((r) => r.playerId)).toEqual(['a']);
  });

  it('averages rebounds and assists, ignores away and TEAM events and other games', () => {
    const games = [game('g1', 1), game('g2', 2)];
    const events = [
      ev('g1', 'a', 'OREB'), ev('g1', 'a', 'DREB'), ev('g1', 'a', 'AST'),
      ev('g2', 'a', 'DREB'),
      ev('g1', 'TEAM', 'DREB'),
      ev('g1', 'a', 'FG2_MADE', 'away'),
      ev('other', 'b', 'FG2_MADE'),
    ];
    const rows = tournamentAverages(games, events);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ playerId: 'a', gp: 2, rpg: 1.5, apg: 0.5, ppg: 0 });
  });

  it('sorts by numeric jersey number, non-numeric last, and uses latest game snapshot', () => {
    const c = { id: 'c', number: '#', name: 'Cy' };
    const d = { id: 'd', number: '2', name: 'Dee' };
    const old = game('g1', 1, { home: [A, B, c, d] });
    const latest = game('g2', 5, { home: [{ ...A, number: '7', name: 'Alice2' }, B, c, d] });
    const mid = game('g3', 3, { home: [{ ...A, number: '99', name: 'Old' }, B, c, d] });
    const events = ['a', 'b', 'c', 'd'].flatMap((p) => [ev('g1', p, 'AST'), ev('g2', p, 'AST'), ev('g3', p, 'AST')]);
    const rows = tournamentAverages([old, latest, mid], events);
    expect(rows.map((r) => [r.number, r.name])).toEqual([
      ['2', 'Dee'], ['4', 'Bob'], ['7', 'Alice2'], ['#', 'Cy'],
    ]);
  });

  it('returns empty for no games', () => {
    expect(tournamentAverages([], [])).toEqual([]);
  });
});
