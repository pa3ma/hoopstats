import Dexie, { type Table } from 'dexie';
import { ftAward, linkedFts, onCourtIds, pendingFt, teamFouls, timeoutSegments } from '../domain/court';
import type {
  EventExtra,
  EventType, Game, GameEvent, GamePlayer, HistoryEntry, RosterPlayer, Side, Tournament,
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
const HISTORY_MAX = 50;

/** Write one side of a history entry. Must run inside a transaction on games and events. */
async function applyEntry(game: Game, e: HistoryEntry, dir: 'undo' | 'redo'): Promise<Partial<Game>> {
  const [from, to] = dir === 'undo' ? [e.evAfter, e.evBefore] : [e.evBefore, e.evAfter];
  await db.events.bulkDelete(from.filter(x => !to.some(y => y.id === x.id)).map(x => x.id));
  await db.events.bulkPut(to);
  return {
    ...(dir === 'undo' ? e.gameBefore : e.gameAfter),
    // A restored event may belong to an overtime that was removed meanwhile.
    periodCount: Math.max(game.periodCount, ...to.map(x => x.period)),
  };
}

/** Apply an operation and remember it for undo. Must run inside a transaction on games and events. */
async function commit(game: Game, e: HistoryEntry): Promise<void> {
  const patch = await applyEntry(game, e, 'redo');
  await db.games.update(game.id, { ...patch, undo: [...(game.undo ?? []), e].slice(-HISTORY_MAX), redo: [] });
}

/** Undo the last operation; games without history (older data) lose their newest event instead. */
export async function undoLast(gameId: string): Promise<HistoryEntry | undefined> {
  return db.transaction('rw', db.games, db.events, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    let entry = game.undo?.[game.undo.length - 1];
    if (!entry) {
      const last = (await getGameEvents(gameId)).pop();
      if (!last) return undefined;
      entry = { kind: 'record', evBefore: [], evAfter: [last] };
    }
    const patch = await applyEntry(game, entry, 'undo');
    await db.games.update(gameId, { ...patch, undo: (game.undo ?? []).slice(0, -1), redo: [...(game.redo ?? []), entry] });
    return entry;
  });
}

/** Re-apply the operation undone last. */
export async function redoLast(gameId: string): Promise<HistoryEntry | undefined> {
  return db.transaction('rw', db.games, db.events, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const entry = game.redo?.[game.redo.length - 1];
    if (!entry) return undefined;
    const patch = await applyEntry(game, entry, 'redo');
    await db.games.update(gameId, { ...patch, undo: [...(game.undo ?? []), entry], redo: game.redo!.slice(0, -1) });
    return entry;
  });
}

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
  gameId: string, side: Side, playerId: string, type: EventType, extra: EventExtra & { period?: number } = {},
): Promise<GameEvent> {
  return db.transaction('rw', db.games, db.events, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const last = await db.events.where('[gameId+createdAt]')
      .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).last();
    // Strictly increasing so undo / ordering are stable within one millisecond.
    const createdAt = Math.max(Date.now(), last ? last.createdAt + 1 : 0);
    const ev: GameEvent = { period: game.currentPeriod, ...extra, id: newId(), gameId, side, playerId, type, createdAt };
    await commit(game, { kind: 'record', evBefore: [], evAfter: [ev] });
    return ev;
  });
}

export async function getGameEvents(gameId: string): Promise<GameEvent[]> {
  return db.events.where('[gameId+createdAt]')
    .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey]).toArray();
}

/** Record a throw of the pending free throws; undefined when none are left (e.g. a double tap). */
export async function recordFreeThrow(
  gameId: string, foulId: string, playerId: string, type: 'FT_MADE' | 'FT_MISS',
): Promise<GameEvent | undefined> {
  return db.transaction('rw', db.games, db.events, async () => {
    const ft = pendingFt(await getGameEvents(gameId));
    if (!ft || ft.foulId !== foulId) return undefined;
    // Free throws count in the period of their foul, also when it is corrected later.
    return recordEvent(gameId, ft.side, playerId, type, { linkedFoulId: foulId, period: ft.period });
  });
}

/** Choose who shoots the pending free throws. */
export async function setFtShooter(foulId: string, playerId: string): Promise<void> {
  await db.events.update(foulId, { ftShooterId: playerId });
}

/** Stop waiting for the remaining free throws of a foul. */
export async function endFreeThrows(foulId: string): Promise<void> {
  await changeEvent(foulId, 'ftEnd', async ev => ({ ...ev, ftDone: true }));
}

async function changeEvent(
  id: string, kind: HistoryEntry['kind'], change: (ev: GameEvent, game: Game) => Promise<GameEvent>,
): Promise<void> {
  await db.transaction('rw', db.games, db.events, async () => {
    const ev = await db.events.get(id);
    if (!ev) return;
    const game = await db.games.get(ev.gameId);
    if (!game) throw new Error(NOT_FOUND);
    await commit(game, { kind, evBefore: [ev], evAfter: [await change(ev, game)] });
  });
}

/** Delete an event; a foul takes the free throws it awarded with it. */
export async function deleteEvent(id: string): Promise<void> {
  await db.transaction('rw', db.games, db.events, async () => {
    const ev = await db.events.get(id);
    if (!ev) return;
    const game = await db.games.get(ev.gameId);
    if (!game) throw new Error(NOT_FOUND);
    const linked = linkedFts(await getGameEvents(ev.gameId), id);
    await commit(game, { kind: 'delete', evBefore: [ev, ...linked], evAfter: [] });
  });
}

export async function updateEvent(
  id: string, patch: Partial<Pick<GameEvent, 'side' | 'playerId' | 'type' | 'period' | 'foulType' | 'fouledPlayerId' | 'ftMax'>>,
): Promise<void> {
  await changeEvent(id, 'edit', async (ev, game) => {
    if (patch.period !== undefined
      && (!Number.isInteger(patch.period) || patch.period < 1 || patch.period > game.periodCount)) {
      throw new RangeError(`period must be an integer between 1 and ${game.periodCount}`);
    }
    const next: GameEvent = { ...ev, ...patch };
    if (patch.ftMax !== undefined) {
      // An explicit number of throws: ask for whatever is still missing.
      next.ftDone = false;
    } else if (patch.foulType !== undefined && patch.foulType !== (ev.foulType ?? 'personal')) {
      // The corrected type may award free throws; ask for them unless some were already entered.
      const all = await getGameEvents(ev.gameId);
      const before = teamFouls(all.filter(e => e.createdAt < ev.createdAt), ev.side, ev.period);
      next.ftMax = ev.andOne && patch.foulType === 'shooting' ? 1 : ftAward(patch.foulType, before);
      next.ftDone = all.some(e => e.linkedFoulId === id);
    }
    return next;
  });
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

/**
 * Put `inId` on court in place of `outId`, or into a free spot when `outId` is null (max five).
 * The substitute takes over free throws pending for the player going out.
 */
export async function substitute(gameId: string, side: Side, inId: string, outId: string | null): Promise<void> {
  await db.transaction('rw', db.games, db.events, async () => {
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
    const events = await getGameEvents(gameId);
    const ft = pendingFt(events);
    const foul = ft && ft.side === side && ft.playerId === outId ? events.find(e => e.id === ft.foulId) : undefined;
    await commit(game, {
      kind: 'sub', gameBefore: { onCourt: game.onCourt }, gameAfter: { onCourt },
      evBefore: foul ? [foul] : [], evAfter: foul ? [{ ...foul, ftShooterId: inId }] : [],
    });
  });
}

/** Add (filled=false) or remove (filled=true) one timeout in a segment, clamped to the segment's max. */
export async function toggleTimeout(gameId: string, side: Side, segment: number, filled: boolean): Promise<void> {
  await db.transaction('rw', db.games, db.events, async () => {
    const game = await db.games.get(gameId);
    if (!game) throw new Error(NOT_FOUND);
    const max = timeoutSegments(Math.max(game.periodCount, segment + 3))[segment]?.max ?? 0;
    const t = { home: [...(game.timeouts?.home ?? [])], away: [...(game.timeouts?.away ?? [])] };
    const cur = t[side][segment] ?? 0;
    for (let i = t[side].length; i < segment; i++) t[side][i] = 0;
    t[side][segment] = Math.min(max, Math.max(0, cur + (filled ? -1 : 1)));
    await commit(game, {
      kind: 'timeout', gameBefore: { timeouts: game.timeouts }, gameAfter: { timeouts: t }, evBefore: [], evAfter: [],
    });
  });
}
