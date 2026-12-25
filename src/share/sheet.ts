import type { EventType, Game, GameEvent } from '../domain/types';

/** Count columns of the season sheet, in its order. BLK and MIN have no column there. */
const COUNTS: EventType[] = [
  'FG2_MADE', 'FG2_MISS', 'FG3_MADE', 'FG3_MISS', 'FT_MADE', 'FT_MISS', 'OREB', 'DREB', 'AST', 'STL', 'TO', 'PF',
];

/** One cell. A leading ' keeps a spreadsheet from running a name as a formula or dropping the zero of "00". */
function cell(s: string): string {
  const t = s.replace(/[\t\r\n]+/g, ' ');
  return /^[=+\-@]|^0\d/.test(t) ? `'${t}` : t;
}

/**
 * Tab-separated rows for the 記録 tab of the season sheet: one per home player, no header, no totals.
 * 日付, 相手, 背番号, 名前, 出場 (1 or blank), then COUNTS. Plays of チーム belong to no player and are left out.
 */
export function sheetRows(game: Game, events: GameEvent[]): string {
  return game.home.map(p => {
    const own = events.filter(e => e.side === 'home' && e.playerId === p.id);
    // Same rule as the averages: a recorded play or entered minutes.
    const played = own.length > 0 || game.minutes[`home:${p.id}`] !== undefined;
    return [
      game.date, cell(game.opponentName), cell(p.number), cell(p.name), played ? '1' : '',
      ...COUNTS.map(t => own.filter(e => e.type === t).length),
    ].join('\t');
  }).join('\n');
}
