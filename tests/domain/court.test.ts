import { beforeEach, describe, expect, it } from 'vitest';
import { onCourtIds, foulMarks, timeoutSegments } from '../../src/domain/court';
import { db, createGame, substitute, toggleTimeout } from '../../src/db/db';
import type { Game, GameEvent, GamePlayer } from '../../src/domain/types';

const P = (n: number): GamePlayer => ({ id: `h${n}`, number: String(n), name: '' });
const base = { id: 'g', tournamentId: null, date: '2026-12-20', opponentName: 'O',
  periodCount: 4, currentPeriod: 1, minutes: {}, status: 'live', createdAt: 0 } as const;
let t = 0;
const ev = (e: Partial<GameEvent>): GameEvent =>
  ({ id: `e${++t}`, gameId: 'g', side: 'home', playerId: 'h1', type: 'PF', period: 1, createdAt: t, ...e }) as GameEvent;

beforeEach(async () => { await db.delete(); await db.open(); });

describe('onCourtIds', () => {
  it('defaults to the first five players', () => {
    const g = { ...base, home: [1, 2, 3, 4, 5, 6].map(P), away: [P(9)] } as Game;
    expect(onCourtIds(g, 'home')).toEqual(['h1', 'h2', 'h3', 'h4', 'h5']);
    expect(onCourtIds(g, 'away')).toEqual(['h9']);
  });
  it('uses stored onCourt', () => {
    const g = { ...base, home: [1, 2].map(P), away: [], onCourt: { home: ['h2'], away: [] } } as Game;
    expect(onCourtIds(g, 'home')).toEqual(['h2']);
  });
});

describe('foulMarks', () => {
  it('maps fouls in order with linked FT counts', () => {
    const p = ev({});
    const s = ev({ foulType: 'shooting' });
    const evs = [
      p, s,
      ev({ side: 'away', playerId: 'a1', type: 'FT_MADE', linkedFoulId: s.id }),
      ev({ side: 'away', playerId: 'a1', type: 'FT_MISS', linkedFoulId: s.id }),
      ev({ foulType: 'technical' }), ev({ foulType: 'unsportsmanlike' }), ev({ foulType: 'disqualifying' }),
    ];
    const a1 = ev({ foulType: 'shooting', andOne: true });
    evs.push(a1, ev({ side: 'away', playerId: 'a1', type: 'FT_MADE', linkedFoulId: a1.id }),
      ev({ playerId: 'h2' }), ev({ type: 'AST' }));
    expect(foulMarks(evs, 'home', 'h1').map(m => `${m.code}${m.ft || ''}`))
      .toEqual(['P', 'P2', 'T', 'U', 'D', 'P1']);
  });
});

describe('timeoutSegments', () => {
  it('2 / 3 / 1 per OT', () => {
    expect(timeoutSegments(4)).toEqual([{ label: '前半', max: 2 }, { label: '後半', max: 3 }]);
    expect(timeoutSegments(6).map(s => s.label)).toEqual(['前半', '後半', 'OT1', 'OT2']);
  });
});

describe('substitute / toggleTimeout', () => {
  it('swaps a bench player in and fills an empty court', async () => {
    const g = await createGame({ tournamentId: null, date: 'd', opponentName: 'O', home: [1, 2, 3, 4, 5, 6].map(P), away: [P(9)] });
    await substitute(g.id, 'home', 'h6', 'h2');
    expect((await db.games.get(g.id))!.onCourt!.home).toEqual(['h1', 'h6', 'h3', 'h4', 'h5']);
    await substitute(g.id, 'away', 'h9', null);   // already on court: no duplicate
    expect((await db.games.get(g.id))!.onCourt!.away).toEqual(['h9']);
  });
  it('toggles timeouts within 0..max', async () => {
    const g = await createGame({ tournamentId: null, date: 'd', opponentName: 'O', home: [P(1)], away: [] });
    await toggleTimeout(g.id, 'home', 0, false);
    await toggleTimeout(g.id, 'home', 0, false);
    await toggleTimeout(g.id, 'home', 0, false);
    expect((await db.games.get(g.id))!.timeouts!.home[0]).toBe(2);
    await toggleTimeout(g.id, 'home', 0, true);
    expect((await db.games.get(g.id))!.timeouts).toEqual({ home: [1], away: [] });
  });
});
