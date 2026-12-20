import { periodLabel } from './stats';
import type { FoulType, Game, GameEvent, Side } from './types';

/** Ids of the players on court; legacy games default to the first five of the list. */
export function onCourtIds(game: Game, side: Side): string[] {
  return game.onCourt?.[side] ?? game[side].slice(0, 5).map(p => p.id);
}

export interface FoulMark { id: string; code: 'P' | 'T' | 'U' | 'D'; ft: number; type: FoulType }

const CODE: Record<FoulType, FoulMark['code']> = {
  personal: 'P', shooting: 'P', technical: 'T', unsportsmanlike: 'U', disqualifying: 'D',
};

/** Score-sheet marks for one player's fouls, in order; `ft` is the linked free throw count of shooting fouls. */
export function foulMarks(events: GameEvent[], side: Side, playerId: string): FoulMark[] {
  const fts = new Map<string, number>();
  for (const e of events) if (e.linkedFoulId) fts.set(e.linkedFoulId, (fts.get(e.linkedFoulId) ?? 0) + 1);
  return events
    .filter(e => e.type === 'PF' && e.side === side && e.playerId === playerId)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(e => {
      const type = e.foulType ?? 'personal';
      return { id: e.id, code: CODE[type], ft: type === 'shooting' ? fts.get(e.id) ?? 0 : 0, type };
    });
}

/** Timeout segments shown for a game: first half 2, second half 3, one per overtime. */
export function timeoutSegments(periodCount: number): { label: string; max: number }[] {
  const segs = [{ label: '前半', max: 2 }, { label: '後半', max: 3 }];
  for (let p = 5; p <= periodCount; p++) segs.push({ label: periodLabel(p), max: 1 });
  return segs;
}

/** Timeout segment of a period: 0 first half, 1 second half, 2+ each overtime. */
export function timeoutSegmentOf(period: number): number {
  return period <= 2 ? 0 : period <= 4 ? 1 : period - 3;
}

/** Team fouls of a side in the foul period of `period` (overtimes continue the fourth quarter). */
export function teamFouls(events: GameEvent[], side: Side, period: number): number {
  const inGroup = (p: number) => (period >= 4 ? p >= 4 : p === period);
  return events.filter(e => e.type === 'PF' && e.side === side && inGroup(e.period)).length;
}

/** Most free throws a foul can award; 0 when it awards none. `teamFoulsBefore` excludes this foul. */
export function ftAward(foulType: FoulType, teamFoulsBefore: number): number {
  switch (foulType) {
    case 'shooting': return 3;
    case 'technical': return 1;
    case 'unsportsmanlike':
    case 'disqualifying': return 2;
    default: return teamFoulsBefore >= 4 ? 2 : 0;
  }
}
