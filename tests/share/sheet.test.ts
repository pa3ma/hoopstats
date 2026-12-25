import { describe, it, expect } from 'vitest';
import { sheetRows } from '../../src/share/sheet';
import { gamesSinceBackup } from '../../src/domain/backupDue';
import type { EventType, Game, GameEvent, Side } from '../../src/domain/types';

const game: Game = {
  id: 'g1', tournamentId: null, date: '2026-12-20', opponentName: '=相手\t高校',
  home: [{ id: 'h1', number: '4', name: 'A' }, { id: 'h2', number: '00', name: '+B' },
    { id: 'h3', number: '6', name: 'C' }, { id: 'h4', number: '7', name: 'D' }],
  away: [{ id: 'a1', number: '4', name: '' }],
  periodCount: 4, currentPeriod: 1, minutes: { 'home:h3': 0 }, status: 'final', createdAt: 100,
};
let seq = 0;
const ev = (side: Side, playerId: string, type: EventType, n: number): GameEvent[] =>
  Array.from({ length: n }, () => ({ id: `e${seq++}`, gameId: 'g1', side, playerId, type, period: 1, createdAt: 200 + seq }));

describe('sheetRows', () => {
  it('puts every count in the column order of the season sheet', () => {
    const types: EventType[] = ['FG2_MADE', 'FG2_MISS', 'FG3_MADE', 'FG3_MISS', 'FT_MADE', 'FT_MISS',
      'OREB', 'DREB', 'AST', 'STL', 'TO', 'PF'];
    const events = [
      ...types.flatMap((t, i) => ev('home', 'h1', t, i + 1)),
      ...ev('home', 'h1', 'BLK', 3), ...ev('home', 'TEAM', 'FG2_MADE', 2), ...ev('away', 'h1', 'FG2_MADE', 5),
      ...ev('home', 'h2', 'BLK', 1),
    ];
    const zeros = Array(12).fill('0');
    expect(sheetRows(game, events).split('\n').map(r => r.split('\t'))).toEqual([
      ['2026-12-20', "'=相手 高校", '4', 'A', '1', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
      ['2026-12-20', "'=相手 高校", "'00", "'+B", '1', ...zeros],
      ['2026-12-20', "'=相手 高校", '6', 'C', '1', ...zeros],
      ['2026-12-20', "'=相手 高校", '7', 'D', '', ...zeros],
    ]);
  });
});

describe('gamesSinceBackup', () => {
  const old: Game = { ...game, id: 'g0', createdAt: 50 };
  it('counts new games and older games with new plays', () => {
    const events = ev('home', 'h1', 'AST', 1);
    expect(gamesSinceBackup([old, game], events, null)).toBe(2);
    expect(gamesSinceBackup([old, game], events, 60)).toBe(1);
    expect(gamesSinceBackup([old, game], events, 150)).toBe(1);
    expect(gamesSinceBackup([old, game], events, 1e6)).toBe(0);
  });
});
