import { periodLabel } from './stats';
import type { FoulType, Game, GameEvent, Side, StatLine } from './types';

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

/** Free throws entered for a foul. */
export function linkedFts(events: GameEvent[], foulId: string): GameEvent[] {
  return events.filter(e => (e.type === 'FT_MADE' || e.type === 'FT_MISS') && e.linkedFoulId === foulId);
}

/** Fouled out or ejected. Only shown: the app never blocks input for the player. */
export function isOut(s: Pick<StatLine, 'pf' | 'techFouls' | 'unsportsmanlikeFouls' | 'disqualifyingFouls'> | undefined): boolean {
  return !!s && (s.pf >= 5 || s.techFouls + s.unsportsmanlikeFouls >= 2 || s.disqualifyingFouls >= 1);
}

export interface PendingFt { foulId: string; side: Side; playerId: string | null; max: number; count: number; period: number }

/**
 * Free throws still to be entered, derived from the events so that undo, redo and reloads keep them.
 * The latest foul with unfinished free throws wins.
 */
export function pendingFt(events: GameEvent[]): PendingFt | null {
  let found: PendingFt | null = null;
  let at = -Infinity;
  for (const foul of events) {
    if (foul.type !== 'PF' || !foul.ftMax || foul.ftDone || foul.createdAt < at) continue;
    const taken = linkedFts(events, foul.id);
    if (taken.length >= foul.ftMax) continue;
    at = foul.createdAt;
    found = {
      foulId: foul.id, side: foul.side === 'home' ? 'away' : 'home',
      playerId: foul.ftShooterId ?? taken[0]?.playerId ?? foul.fouledPlayerId ?? null,
      max: foul.ftMax, count: taken.length, period: foul.period,
    };
  }
  return found;
}

export interface FollowUp {
  /** The latest event; identifies this follow-up. */
  eventId: string;
  offer: Partial<Record<Side, 'AST' | 'OREB' | 'DREB' | 'STL'>>;
  /** Player the offer does not apply to (a scorer cannot assist themselves). */
  exceptId?: string;
  andOne: { side: Side; playerId: string } | null;
}

/** Plays that usually come right after the latest event, derived from the events so that undo and reloads keep them. */
export function followUp(events: GameEvent[], period: number): FollowUp | null {
  const [last, prev] = [...events].sort((a, b) => b.createdAt - a.createdAt);
  if (!last || last.period !== period) return null;
  const other: Side = last.side === 'home' ? 'away' : 'home';
  const made = (e: GameEvent | undefined) => e?.type === 'FG2_MADE' || e?.type === 'FG3_MADE';
  const miss = (e: GameEvent | undefined) => e?.type === 'FG2_MISS' || e?.type === 'FG3_MISS';
  const eventId = last.id;
  if (made(last)) {
    return { eventId, offer: { [last.side]: 'AST' }, exceptId: last.playerId, andOne: { side: last.side, playerId: last.playerId } };
  }
  if (last.type === 'AST' && made(prev) && prev.side === last.side && prev.period === period) {
    return { eventId, offer: {}, andOne: { side: prev.side, playerId: prev.playerId } };
  }
  if (miss(last)) return { eventId, offer: { [last.side]: 'OREB', [other]: 'DREB' }, andOne: null };
  // A block leaves the rebound of the blocked shot open.
  if (last.type === 'BLK' && miss(prev) && prev.side === other && prev.period === period) {
    return { eventId, offer: { [other]: 'OREB', [last.side]: 'DREB' }, andOne: null };
  }
  if (last.type === 'TO') return { eventId, offer: { [other]: 'STL' }, andOne: null };
  return null;
}
