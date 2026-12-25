import type { Game, GameEvent } from './types';

/** Number of games created or played on after the last backup (ms), or all games when there was none. */
export function gamesSinceBackup(games: Game[], events: GameEvent[], last: number | null): number {
  if (last === null) return games.length;
  const newer = new Set(events.filter(e => e.createdAt > last).map(e => e.gameId));
  return games.filter(g => g.createdAt > last || newer.has(g.id)).length;
}
