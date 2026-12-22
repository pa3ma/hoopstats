import { beforeEach, describe, expect, it } from 'vitest';
import {
  db, createGame, createTournament, addRosterPlayer, recordEvent, setMinutes,
} from '../../src/db/db';
import { exportAll, importAll, backupFileName, BackupFormatError } from '../../src/db/backup';
import type { GamePlayer } from '../../src/domain/types';

const home: GamePlayer[] = [{ id: 'h1', number: '4', name: 'Taro' }];
const away: GamePlayer[] = [{ id: 'a1', number: '7', name: '' }];

async function seed() {
  await addRosterPlayer('Taro', '4');
  const t = await createTournament('Cup');
  const g = await createGame({ tournamentId: t.id, date: '2026-12-20', opponentName: 'Opp', home, away });
  await recordEvent(g.id, 'home', 'h1', 'FG3_MADE');
  await setMinutes(g.id, 'home:h1', 12);
  return g;
}

async function snapshot() {
  return {
    roster: await db.roster.toArray(), tournaments: await db.tournaments.toArray(),
    games: await db.games.toArray(), events: await db.events.toArray(),
  };
}

beforeEach(async () => {
  localStorage.clear();
  await db.delete();
  await db.open();
});

describe('backup', () => {
  it('round trip restores all tables', async () => {
    await seed();
    // Undo history stays on the device.
    await db.games.toCollection().modify(g => { delete g.undo; delete g.redo; });
    const before = await snapshot();
    await db.games.toCollection().modify({ undo: [], redo: [] });
    const file = await exportAll();
    expect(file.app).toBe('hoopstats');
    expect(file.version).toBe(1);
    expect(() => new Date(file.exportedAt).toISOString()).not.toThrow();
    await db.delete();
    await db.open();
    const res = await importAll(JSON.stringify(file));
    expect(res).toEqual({ games: 1 });
    expect(await snapshot()).toEqual(before);
  });

  it('import replaces existing data', async () => {
    await seed();
    const file = await exportAll();
    await createGame({ tournamentId: null, date: '2026-12-21', opponentName: 'X', home, away });
    expect(await db.games.count()).toBe(2);
    await importAll(JSON.stringify(file));
    expect(await db.games.count()).toBe(1);
  });

  it('invalid json leaves data untouched', async () => {
    await seed();
    const before = await snapshot();
    await expect(importAll('{bad')).rejects.toBeInstanceOf(BackupFormatError);
    expect(await snapshot()).toEqual(before);
  });

  it('wrong app or version rejected', async () => {
    await seed();
    const before = await snapshot();
    await expect(importAll('{"app":"other"}')).rejects.toBeInstanceOf(BackupFormatError);
    const file = await exportAll();
    await expect(importAll(JSON.stringify({ ...file, version: 2 }))).rejects.toBeInstanceOf(BackupFormatError);
    expect(await snapshot()).toEqual(before);
  });

  it('malformed records are rejected without changing data', async () => {
    await seed();
    const before = await snapshot();
    const file = await exportAll();
    const bad = [
      { ...file, roster: 'x' },
      { ...file, games: [{ id: 'g' }] },
      { ...file, games: [{ ...file.games[0], minutes: null }] },
      { ...file, events: [{ ...file.events[0], type: 'NOPE' }] },
      { ...file, events: [{ ...file.events[0], gameId: 1 }] },
      { ...file, tournaments: [null] },
    ];
    for (const b of bad) {
      await expect(importAll(JSON.stringify(b))).rejects.toBeInstanceOf(BackupFormatError);
    }
    expect(await snapshot()).toEqual(before);
  });

  it('rolls back when a write fails mid-import', async () => {
    await seed();
    const before = await snapshot();
    const file = await exportAll();
    // Duplicate ids pass validation but make bulkAdd fail after clear().
    const dup = { ...file, events: [file.events[0], file.events[0]] };
    await expect(importAll(JSON.stringify(dup))).rejects.toBeDefined();
    expect(await snapshot()).toEqual(before);
  });

  it('backupFileName uses zero-padded local time', () => {
    expect(backupFileName(new Date(2026, 0, 5, 3, 7))).toBe('hoopstats-backup-20260105-0307.json');
  });

  it('team name round trips through localStorage', async () => {
    await seed();
    localStorage.setItem('hoopstats.teamName', 'Tigers');
    const file = await exportAll();
    expect(file.teamName).toBe('Tigers');
    localStorage.clear();
    await importAll(JSON.stringify(file));
    expect(localStorage.getItem('hoopstats.teamName')).toBe('Tigers');
  });

  it('import without teamName keeps the current one; non-string is rejected', async () => {
    await seed();
    const file = await exportAll();
    localStorage.setItem('hoopstats.teamName', 'Keep');
    const { teamName: _t, ...old } = file;
    await importAll(JSON.stringify(old));
    expect(localStorage.getItem('hoopstats.teamName')).toBe('Keep');
    await expect(importAll(JSON.stringify({ ...file, teamName: 5 }))).rejects.toBeInstanceOf(BackupFormatError);
  });
});

describe('backup foul fields', () => {
  async function withEvent(extra: Record<string, unknown>) {
    await seed();
    const b = await exportAll();
    b.events[0] = { ...b.events[0], type: 'PF', ...extra } as never;
    return JSON.stringify(b);
  }
  it('accepts events with valid foul fields', async () => {
    await expect(importAll(await withEvent({ foulType: 'shooting', andOne: true, fouledPlayerId: 'a1' }))).resolves.toEqual({ games: 1 });
  });
  it('rejects invalid foulType', async () => {
    await expect(importAll(await withEvent({ foulType: 'flagrant' }))).rejects.toBeInstanceOf(BackupFormatError);
  });
  it('rejects non-boolean andOne', async () => {
    await expect(importAll(await withEvent({ andOne: 'yes' }))).rejects.toBeInstanceOf(BackupFormatError);
  });
  it('accepts legacy events without foul fields', async () => {
    await expect(importAll(await withEvent({}))).resolves.toEqual({ games: 1 });
  });
});
