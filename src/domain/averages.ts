import { computeBoxScore } from './stats';
import type { Game, GameEvent } from './types';

export interface AverageRow {
  playerId: string; number: string; name: string;
  gp: number; ppg: number; rpg: number; apg: number;
}

interface Acc {
  number: string; name: string; latestCreatedAt: number;
  gp: number; pts: number; reb: number; ast: number;
}

/** Numeric jersey numbers first (ascending), then non-numeric ones by string. */
function compareNumbers(a: string, b: string): number {
  const na = parseInt(a, 10);
  const nb = parseInt(b, 10);
  const aNum = !Number.isNaN(na);
  const bNum = !Number.isNaN(nb);
  if (aNum && bNum) return na - nb || (a < b ? -1 : a > b ? 1 : 0);
  if (aNum) return -1;
  if (bNum) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Per-game averages for home players over the given games (the caller passes
 * one tournament's games). `events` may span many games.
 */
export function tournamentAverages(games: Game[], events: GameEvent[]): AverageRow[] {
  const eventsByGame = new Map<string, GameEvent[]>();
  for (const e of events) {
    let list = eventsByGame.get(e.gameId);
    if (!list) eventsByGame.set(e.gameId, (list = []));
    list.push(e);
  }

  const acc = new Map<string, Acc>();
  for (const game of games) {
    const gameEvents = eventsByGame.get(game.id) ?? [];
    const withEvents = new Set(gameEvents.filter((e) => e.side === 'home').map((e) => e.playerId));
    const box = computeBoxScore(game, gameEvents);

    for (const { player, stats } of box.home.players) {
      if (!withEvents.has(player.id) && stats.min === null) continue; // did not play
      let a = acc.get(player.id);
      if (!a) {
        a = { number: player.number, name: player.name, latestCreatedAt: -Infinity, gp: 0, pts: 0, reb: 0, ast: 0 };
        acc.set(player.id, a);
      }
      if (game.createdAt > a.latestCreatedAt) {
        a.latestCreatedAt = game.createdAt;
        a.number = player.number;
        a.name = player.name;
      }
      a.gp++;
      a.pts += stats.pts;
      a.reb += stats.reb ?? 0; // never null for home
      a.ast += stats.ast ?? 0;
    }
  }

  return [...acc.entries()]
    .map(([playerId, a]) => ({
      playerId, number: a.number, name: a.name, gp: a.gp,
      ppg: a.pts / a.gp, rpg: a.reb / a.gp, apg: a.ast / a.gp,
    }))
    .sort((x, y) => compareNumbers(x.number, y.number));
}
