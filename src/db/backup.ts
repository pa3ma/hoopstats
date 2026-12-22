import { db } from './db';
import { FOUL_TYPES } from '../domain/types';
import type { EventType, FoulType, Game, GameEvent, RosterPlayer, Tournament } from '../domain/types';
import { APP_NAME } from '../appName';

export interface BackupFile {
  app: 'hoopstats'; version: 1; exportedAt: string;
  roster: RosterPlayer[]; tournaments: Tournament[]; games: Game[]; events: GameEvent[];
  teamName?: string;
}

const TEAM_KEY = 'hoopstats.teamName';

export class BackupFormatError extends Error {
  constructor(message = 'バックアップファイルの形式が正しくありません') {
    super(message);
    this.name = 'BackupFormatError';
  }
}

const EVENT_TYPES: readonly EventType[] = [
  'FG2_MADE', 'FG2_MISS', 'FG3_MADE', 'FG3_MISS', 'FT_MADE', 'FT_MISS',
  'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'PF',
];

/** Undo history is a device-local convenience and never travels with a backup. */
function withoutHistory(g: Game): Game {
  const copy = { ...g };
  delete copy.undo;
  delete copy.redo;
  return copy;
}

export async function exportAll(): Promise<BackupFile> {
  return db.transaction('r', db.roster, db.tournaments, db.games, db.events, async () => ({
    app: 'hoopstats' as const,
    version: 1 as const,
    exportedAt: new Date().toISOString(),
    roster: await db.roster.toArray(),
    tournaments: await db.tournaments.toArray(),
    games: (await db.games.toArray()).map(withoutHistory),
    events: await db.events.toArray(),
    teamName: localStorage.getItem(TEAM_KEY) ?? '',
  }));
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** File name based on local time: バスタッツ-backup-YYYYMMDD-HHmm.json */
export function backupFileName(d: Date): string {
  const date = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return `${APP_NAME}-backup-${date}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function records(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) throw new BackupFormatError();
  for (const e of v) {
    if (!isObject(e) || typeof e.id !== 'string') throw new BackupFormatError();
  }
  return v as Record<string, unknown>[];
}

function parseBackup(json: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new BackupFormatError();
  }
  if (!isObject(data) || data.app !== 'hoopstats' || data.version !== 1) throw new BackupFormatError();
  const roster = records(data.roster);
  const tournaments = records(data.tournaments);
  const games = records(data.games);
  const events = records(data.events);
  if (data.teamName !== undefined && typeof data.teamName !== 'string') throw new BackupFormatError();
  for (const g of games) {
    if (!Array.isArray(g.home) || !Array.isArray(g.away) || !isObject(g.minutes)) throw new BackupFormatError();
    for (const k of ['onCourt', 'timeouts'] as const) {
      const v = g[k];
      if (v !== undefined && !(isObject(v) && Array.isArray(v.home) && Array.isArray(v.away))) throw new BackupFormatError();
    }
  }
  for (const e of events) {
    if (typeof e.gameId !== 'string' || !EVENT_TYPES.includes(e.type as EventType)) throw new BackupFormatError();
    if (e.foulType !== undefined && !FOUL_TYPES.includes(e.foulType as FoulType)) throw new BackupFormatError();
    if (e.andOne !== undefined && typeof e.andOne !== 'boolean') throw new BackupFormatError();
    if (e.ftMax !== undefined && typeof e.ftMax !== 'number') throw new BackupFormatError();
    if (e.ftDone !== undefined && typeof e.ftDone !== 'boolean') throw new BackupFormatError();
    for (const k of ['fouledPlayerId', 'linkedFoulId', 'ftShooterId'] as const) {
      if (e[k] !== undefined && typeof e[k] !== 'string') throw new BackupFormatError();
    }
  }
  return {
    app: 'hoopstats', version: 1,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    roster: roster as unknown as RosterPlayer[],
    tournaments: tournaments as unknown as Tournament[],
    games: (games as unknown as Game[]).map(withoutHistory),
    events: events as unknown as GameEvent[],
    ...(typeof data.teamName === 'string' ? { teamName: data.teamName } : {}),
  };
}

/** Replace all data with the backup. Validation happens before any write; the write is one transaction. */
export async function importAll(json: string): Promise<{ games: number }> {
  const b = parseBackup(json);
  await db.transaction('rw', db.roster, db.tournaments, db.games, db.events, async () => {
    await Promise.all([db.roster.clear(), db.tournaments.clear(), db.games.clear(), db.events.clear()]);
    await db.roster.bulkAdd(b.roster);
    await db.tournaments.bulkAdd(b.tournaments);
    await db.games.bulkAdd(b.games);
    await db.events.bulkAdd(b.events);
  });
  if (b.teamName !== undefined) localStorage.setItem(TEAM_KEY, b.teamName);
  return { games: b.games.length };
}
