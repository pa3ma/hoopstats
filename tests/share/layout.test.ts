import { describe, it, expect } from 'vitest';
import { buildImageLayout, splitForImages, IMAGE_COLUMNS } from '../../src/share/layout';
import { computeBoxScore } from '../../src/domain/stats';
import type { Game, GameEvent, GamePlayer, EventType } from '../../src/domain/types';

function players(prefix: string, n: number, name = ''): GamePlayer[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, number: String(i + 4), name: name || `${prefix}選手${i}` }));
}
function mkGame(home: GamePlayer[], away: GamePlayer[], periodCount = 4): Game {
  return {
    id: 'g', tournamentId: null, date: '2026-12-20', opponentName: '相手FC', home, away,
    periodCount, currentPeriod: 1, minutes: {}, status: 'final', createdAt: 0,
  };
}
let n = 0;
function ev(side: 'home' | 'away', playerId: string, type: EventType, period = 1): GameEvent {
  return { id: `e${n++}`, gameId: 'g', side, playerId, type, period, createdAt: n };
}

describe('layout', () => {
  it('shows dash for unrecorded away stats', () => {
    const game = mkGame(players('h', 2), [{ id: 'a0', number: '7', name: '' }]);
    const box = computeBoxScore(game, [ev('away', 'a0', 'FG2_MADE'), ev('away', 'a0', 'PF')]);
    const layout = buildImageLayout(game, box, '自チーム');
    const away = layout.sections[1];
    expect(away.title).toBe('相手FC');
    const row = away.rows[0];
    expect(row).toHaveLength(IMAGE_COLUMNS.length);
    expect(row[0]).toBe('7');
    expect(row[1]).toBe('');
    expect(row[IMAGE_COLUMNS.indexOf('REB')]).toBe('\u2212');
    expect(row[IMAGE_COLUMNS.indexOf('FG')]).toBe('1-\u2212');
    expect(layout.header).toEqual({ date: '2026-12-20', homeName: '自チーム', awayName: '相手FC', score: '0 - 2' });
  });

  it('has team and totals rows with dash minutes for team', () => {
    const game = mkGame(players('h', 1), players('a', 1));
    const layout = buildImageLayout(game, computeBoxScore(game, []), '自チーム');
    const rows = layout.sections[0].rows;
    expect(rows).toHaveLength(3);
    expect(rows[1].slice(0, 3)).toEqual(['', 'チーム', '\u2212']);
    expect(rows[2].slice(0, 2)).toEqual(['', '合計']);
  });

  it('period header includes overtime', () => {
    const game = mkGame(players('h', 1), players('a', 1), 5);
    const layout = buildImageLayout(game, computeBoxScore(game, [ev('home', 'h0', 'FT_MADE', 5)]), '自チーム');
    expect(layout.periodHeader).toEqual(['', 'Q1', 'Q2', 'Q3', 'Q4', 'OT1', '計']);
    expect(layout.periodRows[0]).toEqual(['自チーム', '0', '0', '0', '0', '1', '1']);
    expect(layout.periodRows[1][0]).toBe('相手FC');
  });

  it('long names truncated', () => {
    const game = mkGame(
      [{ id: 'h0', number: '1', name: '12345678' }, { id: 'h1', number: '2', name: '123456789' }],
      players('a', 1),
    );
    const layout = buildImageLayout(game, computeBoxScore(game, []), '自チーム');
    expect(layout.sections[0].rows[0][1]).toBe('12345678');
    expect(layout.sections[0].rows[1][1]).toBe('1234567…');
  });

  it('split into two images when rows exceed 22', () => {
    const game = mkGame(players('h', 12), players('a', 12));
    const layout = buildImageLayout(game, computeBoxScore(game, []), '自チーム');
    const parts = splitForImages(layout);
    expect(parts).toHaveLength(2);
    expect(parts[0].sections).toHaveLength(1);
    expect(parts[1].sections[0].title).toBe('相手FC');
    expect(parts[1].header).toEqual(layout.header);
    expect(parts[1].periodRows).toEqual(layout.periodRows);
  });

  it('keeps one image when rows fit', () => {
    const game = mkGame(players('h', 8), players('a', 8));
    const layout = buildImageLayout(game, computeBoxScore(game, []), '自チーム');
    expect(splitForImages(layout)).toEqual([layout]);
  });
});
