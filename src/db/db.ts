import Dexie, { type Table } from 'dexie';
import { onCourtIds, timeoutSegments } from '../domain/court';
import type {
  EventExtra,
  EventType, Game, GameEvent, GamePlayer, RosterPlayer, Side, Tournament,
} from '../domain/types';

export type HoopDb = Dexie & {
  roster: Table<RosterPlayer, string>;
  tournaments: Table<Tournament, string>;
  games: Table<Game, string>;
  events: Table<GameEvent, string>;
};

/** Create a Dexie instance with the app schema (also used by tests to open a second connection). */
export function createDb(name = 'hoopstats'): HoopDb {
  const d = new Dexie(name) as HoopDb;
  d.version(1).stores({
    roster: 'id',
    tournaments: 'id,createdAt',
    games: 'id,tournamentId,createdAt',
    events: 'id,gameId,[gameId+createdAt]',
  });
  return d;
}

export const db: HoopDb = createDb();

export function newId(): string {
  return crypto.randomUUID();
}

const NOT_FOUND = 'Game not found';

export async function addRosterPlayer(name: string, number: string): Promise<RosterPlayer> {
  const p: RosterPlayer = { id: newId(), name, number, archived: false };
  await db.roster.add(p);
  return p;
}

export async function updateRosterPlayer(p: RosterPlayer): Promise<void> {
  await db.roster.put(p);
}

export async function createTournament(name: string): Promise<Tournament> {
  const t: Tournament = { id: newId(), name, createdAt: Date.now() };
  await db.tournaments.add(t);
  return t;
}

export async function createGame(input: {
  tournamentId: string | null; date: string; opponentName: string;
  home: GamePlayer[]; away: GamePlayer[];
}): Promise<Game> {
  const g: Game = {
    id: newId(),
    tournamentId: input.tournamentId,
    date: input.date,
    opponentName: input.opponentName,
    home: input.home.map(p => ({ ...p })),
    away: input.away.map(p => ({ ...p })),
    periodCount: 4,
    currentPeriod: 1,
    minutes: {},
    status: 'live',
    createdAt: Date.now(),
  };
  await db.games.add(g);
  return g;
}

export async function recordEvent(
  gameId: string, side: Side, playerId: string, type: EventType, extra: EventExtra = {},
): Promise<GameEvent> {
  return db.transaction('rw', db.games, db.events, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const last = await db.events.where('[gameId+createdAt]')
      .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).last();
    // Strictly increasing so undo / ordering are stable within one millisecond.
    const createdAt = Math.max(Date.now(), last ? last.createdAt + 1 : 0);
    const ev: GameEvent = { ...extra, id: newId(), gameId, side, playerId, type, period: game.currentPeriod, createdAt };
    await db.events.add(ev);
    return ev;
  });
}

export async function getGameEvents(gameId: string): Promise<GameEvent[]> {
  return db.events.where('[gameId+createdAt]')
    .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).toArray();
}

export async function undoLastEvent(gameId: string): Promise<GameEvent | undefined> {
  return db.transaction('rw', db.events, async () => {
    const last = await db.events.where('[gameId+createdAt]')
      .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).last();
    if (last) await db.events.delete(last.id);
    return last;
  });
}

export async function deleteEvent(id: string): Promise<void> {
  await db.events.delete(id);
}

export async function updateEvent(
  id: string, patch: Partial<Pick<GameEvent, 'side' | 'playerId' | 'type' | 'period' | 'foulType' | 'fouledPlayerId'>>,
): Promise<void> {
  if (patch.period !== undefined) {
    const ev = await db.events.get(id);
    if (!ev) return;
    const game = await db.games.get(ev.gameId);
    if (!game) throw new Error(NOT_FOUND);
    if (!Number.isInteger(patch.period) || patch.period < 1 || patch.period > game.periodCount) {
      throw new RangeError(`period must be an integer between 1 and ${game.periodCount}`);
    }
  }
  await db.events.update(id, patch);
}

export async function setPeriod(gameId: string, period: number): Promise<void> {
  if (!Number.isInteger(period) || period < 1) throw new RangeError('period must be an integer >= 1');
  await db.transaction('rw', db.games, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    await db.games.update(gameId, {
      currentPeriod: period,
      periodCount: Math.max(game.periodCount, period),
    });
  });
}

/** Remove the last overtime period; only when it has no recorded events. */
export async function removeLastPeriod(gameId: string): Promise<void> {
  await db.transaction('rw', db.games, db.events, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    if (game.periodCount <= 4) throw new RangeError('regulation periods cannot be removed');
    const used = await db.events.where('gameId').equals(gameId)
      .filter(e => e.period === game.periodCount).count();
    if (used > 0) throw new Error('この延長にはプレーが記録されています');
    const periodCount = game.periodCount - 1;
    await db.games.update(gameId, {
      periodCount,
      currentPeriod: Math.min(game.currentPeriod, periodCount),
    });
  });
}

export async function addHomePlayer(gameId: string, player: GamePlayer): Promise<void> {
  await db.transaction('rw', db.games, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    if (game.home.some(p => p.id === player.id)) return;
    await db.games.update(gameId, { home: [...game.home, { ...player }] });
  });
}

export async function setMinutes(gameId: string, key: string, minutes: number | null): Promise<void> {
  await db.transaction('rw', db.games, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const next = { ...game.minutes };
    if (minutes === null) {
      delete next[key];
    } else {
      const max = 40 + 5 * (game.periodCount - 4);
      if (!Number.isInteger(minutes) || minutes < 0 || minutes > max) {
        throw new RangeError(`minutes must be an integer between 0 and ${max}`);
      }
      next[key] = minutes;
    }
    await db.games.update(gameId, { minutes: next });
  });
}

export async function addAwayPlayer(gameId: string, number: string, name = ''): Promise<GamePlayer> {
  return db.transaction('rw', db.games, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const p: GamePlayer = { id: newId(), number, name };
    await db.games.update(gameId, { away: [...game.away, p] });
    return p;
  });
}

export async function finishGame(gameId: string): Promise<void> {
  await db.transaction('rw', db.games, async () => {
    if (!(await db.games.get(gameId))) throw new Error(NOT_FOUND);
    await db.games.update(gameId, { status: 'final' });
  });
}

export async function reopenGame(gameId: string): Promise<void> {
  await db.transaction('rw', db.games, async () => {
    if (!(await db.games.get(gameId))) throw new Error(NOT_FOUND);
    await db.games.update(gameId, { status: 'live' });
  });
}

/** Put `inId` on court in place of `outId`, or into a free spot when `outId` is null (max five). */
export async function substitute(gameId: string, side: Side, inId: string, outId: string | null): Promise<void> {
  await db.transaction('rw', db.games, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const court = onCourtIds(game, side).filter(id => id !== inId || outId === null);
    let next: string[];
    if (outId === null) {
      if (court.includes(inId) || court.length >= 5) return;
      next = [...court, inId];
    } else {
      const i = court.indexOf(outId);
      if (i < 0) return;
      next = court.map(id => (id === outId ? inId : id));
    }
    const other = side === 'home' ? 'away' : 'home';
    const onCourt = { [side]: next, [other]: onCourtIds(game, other) } as { home: string[]; away: string[] };
    await db.games.update(gameId, { onCourt });
  });
}

/** Add (filled=false) or remove (filled=true) one timeout in a segment, clamped to the segment's max. */
export async function toggleTimeout(gameId: string, side: Side, segment: number, filled: boolean): Promise<void> {
  await db.transaction('rw', db.games, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const max = timeoutSegments(Math.max(game.periodCount, segment + 3))[segment]?.max ?? 0;
    const t = { home: [...(game.timeouts?.home ?? [])], away: [...(game.timeouts?.away ?? [])] };
    const cur = t[side][segment] ?? 0;
    for (let i = t[side].length; i < segment; i++) t[side][i] = 0;
    t[side][segment] = Math.min(max, Math.max(0, cur + (filled ? -1 : 1)));
    await db.games.update(gameId, { timeouts: t });
  });
}

/** Put back an event removed by undo (same id and fields). */
export async function restoreEvent(ev: GameEvent): Promise<void> {
  await db.events.put(ev);
}
