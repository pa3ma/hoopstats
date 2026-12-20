import { beforeEach, describe, expect, it } from 'vitest';
import {
  db, createDb, createGame, createTournament, addRosterPlayer, updateRosterPlayer,
  recordEvent, undoLastEvent, deleteEvent, updateEvent, setPeriod, setMinutes,
  addAwayPlayer, addHomePlayer, removeLastPeriod, finishGame, reopenGame, getGameEvents, newId,
} from '../../src/db/db';
import type { GamePlayer } from '../../src/domain/types';

const home: GamePlayer[] = [{ id: 'h1', number: '4', name: 'Taro' }];
const away: GamePlayer[] = [{ id: 'a1', number: '7', name: '' }];

async function mkGame() {
  return createGame({ tournamentId: null, date: '2026-12-20', opponentName: 'Opp', home, away });
}

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('db repository', () => {
  it('recordEvent uses current period and persists', async () => {
    const g = await mkGame();
    expect(g.periodCount).toBe(4);
    expect(g.currentPeriod).toBe(1);
    expect(g.status).toBe('live');
    expect(g.minutes).toEqual({});
    await setPeriod(g.id, 2);
    const ev = await recordEvent(g.id, 'home', 'h1', 'FG2_MADE');
    expect(ev.period).toBe(2);

    const other = createDb();
    try {
      const events = await other.events.where('gameId').equals(g.id).toArray();
      expect(events).toHaveLength(1);
      expect(events[0].period).toBe(2);
      expect((await other.games.get(g.id))?.currentPeriod).toBe(2);
    } finally {
      other.close();
    }
  });

  it('keeps event order stable within the same millisecond', async () => {
    const g = await mkGame();
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push((await recordEvent(g.id, 'home', 'h1', 'PF')).id);
    expect((await getGameEvents(g.id)).map(e => e.id)).toEqual(ids);
  });

  it('undoLastEvent removes only the newest event', async () => {
    const g = await mkGame();
    const a = await recordEvent(g.id, 'home', 'h1', 'FG2_MADE');
    const b = await recordEvent(g.id, 'home', 'h1', 'AST');
    const removed = await undoLastEvent(g.id);
    expect(removed?.id).toBe(b.id);
    expect((await getGameEvents(g.id)).map(e => e.id)).toEqual([a.id]);
    await undoLastEvent(g.id);
    expect(await undoLastEvent(g.id)).toBeUndefined();
  });

  it('setPeriod 5 extends periodCount for overtime', async () => {
    const g = await mkGame();
    await setPeriod(g.id, 5);
    const got = (await db.games.get(g.id))!;
    expect(got.periodCount).toBe(5);
    expect(got.currentPeriod).toBe(5);
    await setPeriod(g.id, 2);
    const back = (await db.games.get(g.id))!;
    expect(back.currentPeriod).toBe(2);
    expect(back.periodCount).toBe(5);
    await expect(setPeriod(g.id, 0)).rejects.toThrow(RangeError);
    await expect(setPeriod(g.id, 1.5)).rejects.toThrow(RangeError);
  });

  it('setMinutes rejects out of range', async () => {
    const g = await mkGame();
    await expect(setMinutes(g.id, 'home:h1', 41)).rejects.toThrow(RangeError);
    await expect(setMinutes(g.id, 'home:h1', -1)).rejects.toThrow(RangeError);
    await expect(setMinutes(g.id, 'home:h1', 1.5)).rejects.toThrow(RangeError);
    await setMinutes(g.id, 'home:h1', 40);
    expect((await db.games.get(g.id))!.minutes['home:h1']).toBe(40);
    await setMinutes(g.id, 'home:h1', null);
    expect('home:h1' in (await db.games.get(g.id))!.minutes).toBe(false);
    await setPeriod(g.id, 5);
    await setMinutes(g.id, 'home:h1', 45);
    expect((await db.games.get(g.id))!.minutes['home:h1']).toBe(45);
  });

  it('game keeps roster snapshot after roster edit', async () => {
    const p = await addRosterPlayer('Taro', '4');
    expect(p.archived).toBe(false);
    const g = await createGame({
      tournamentId: null, date: '2026-12-20', opponentName: 'Opp',
      home: [{ id: p.id, number: p.number, name: p.name }], away,
    });
    await updateRosterPlayer({ ...p, name: 'Renamed' });
    expect((await db.roster.get(p.id))!.name).toBe('Renamed');
    expect((await db.games.get(g.id))!.home[0].name).toBe('Taro');
  });

  it('addAwayPlayer, addHomePlayer, removeLastPeriod, finishGame, reopenGame, tournaments, updateEvent, deleteEvent', async () => {
    const t = await createTournament('Cup');
    expect((await db.tournaments.get(t.id))?.name).toBe('Cup');
    const g = await mkGame();
    const ap = await addAwayPlayer(g.id, '9');
    expect(ap.name).toBe('');
    expect((await db.games.get(g.id))!.away.map(p => p.id)).toContain(ap.id);
    const e = await recordEvent(g.id, 'away', ap.id, 'PF');
    await updateEvent(e.id, { type: 'TO', period: 3 });
    expect(await db.events.get(e.id)).toMatchObject({ type: 'TO', period: 3 });
    await deleteEvent(e.id);
    expect(await getGameEvents(g.id)).toEqual([]);
    await finishGame(g.id);
    expect((await db.games.get(g.id))!.status).toBe('final');
    expect(newId()).not.toBe(newId());
  });

  it('throws Game not found for a missing game', async () => {
    await expect(recordEvent('nope', 'home', 'h1', 'PF')).rejects.toThrow('Game not found');
    await expect(setPeriod('nope', 2)).rejects.toThrow('Game not found');
    await expect(setMinutes('nope', 'k', 1)).rejects.toThrow('Game not found');
    await expect(addAwayPlayer('nope', '1')).rejects.toThrow('Game not found');
    await expect(finishGame('nope')).rejects.toThrow('Game not found');
  });

  it('reopenGame sets status back to live and throws for a missing game', async () => {
    const g = await mkGame();
    await finishGame(g.id);
    await reopenGame(g.id);
    expect((await db.games.get(g.id))!.status).toBe('live');
    await expect(reopenGame('nope')).rejects.toThrow('Game not found');
  });

  it('updateEvent validates period against periodCount', async () => {
    const g = await mkGame();
    const e = await recordEvent(g.id, 'home', 'h1', 'PF');
    await expect(updateEvent(e.id, { period: 5 })).rejects.toThrow(RangeError);
    await expect(updateEvent(e.id, { period: 0 })).rejects.toThrow(RangeError);
    await expect(updateEvent(e.id, { period: 2.5 })).rejects.toThrow(RangeError);
    await updateEvent(e.id, { period: 3 });
    expect((await db.events.get(e.id))!.period).toBe(3);
    await setPeriod(g.id, 5);
    await updateEvent(e.id, { period: 5 });
    expect((await db.events.get(e.id))!.period).toBe(5);
  });

  it('removeLastPeriod removes an empty OT and clamps currentPeriod', async () => {
    const g = await mkGame();
    await setPeriod(g.id, 5);
    await removeLastPeriod(g.id);
    const got = (await db.games.get(g.id))!;
    expect(got.periodCount).toBe(4);
    expect(got.currentPeriod).toBe(4);
  });

  it('removeLastPeriod keeps currentPeriod when already lower', async () => {
    const g = await mkGame();
    await setPeriod(g.id, 6);
    await setPeriod(g.id, 2);
    await removeLastPeriod(g.id);
    const got = (await db.games.get(g.id))!;
    expect(got.periodCount).toBe(5);
    expect(got.currentPeriod).toBe(2);
  });

  it('removeLastPeriod refuses when the OT has events or at 4 periods', async () => {
    const g = await mkGame();
    await expect(removeLastPeriod(g.id)).rejects.toThrow(RangeError);
    await setPeriod(g.id, 5);
    await recordEvent(g.id, 'home', 'h1', 'PF');
    await expect(removeLastPeriod(g.id)).rejects.toThrow('この延長にはプレーが記録されています');
    expect((await db.games.get(g.id))!.periodCount).toBe(5);
    await expect(removeLastPeriod('nope')).rejects.toThrow('Game not found');
  });

  it('addHomePlayer appends a snapshot once and throws for a missing game', async () => {
    const g = await mkGame();
    const p = { id: 'h2', number: '9', name: 'Jiro' };
    await addHomePlayer(g.id, p);
    await addHomePlayer(g.id, p);
    expect((await db.games.get(g.id))!.home).toEqual([...home, p]);
    await expect(addHomePlayer('nope', p)).rejects.toThrow('Game not found');
  });
});

describe('foul fields', () => {
  it('recordEvent stores extra fields and updateEvent changes foulType', async () => {
    const g = await createGame({ tournamentId: null, date: '2026-12-20', opponentName: 'O',
      home: [{ id: 'h1', number: '4', name: 'A' }], away: [] });
    const f = await recordEvent(g.id, 'away', 'TEAM', 'PF', { foulType: 'shooting', andOne: true, fouledPlayerId: 'h1' });
    const ft = await recordEvent(g.id, 'home', 'h1', 'FT_MADE', { linkedFoulId: f.id });
    expect((await db.events.get(f.id))).toMatchObject({ foulType: 'shooting', andOne: true, fouledPlayerId: 'h1' });
    expect((await db.events.get(ft.id))?.linkedFoulId).toBe(f.id);
    await updateEvent(f.id, { foulType: 'technical' });
    expect((await db.events.get(f.id))?.foulType).toBe('technical');
  });
});
