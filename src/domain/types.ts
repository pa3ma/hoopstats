export type Side = 'home' | 'away';
export type EventType = 'FG2_MADE'|'FG2_MISS'|'FG3_MADE'|'FG3_MISS'|'FT_MADE'|'FT_MISS'
  |'OREB'|'DREB'|'AST'|'STL'|'BLK'|'TO'|'PF';
export type FoulType = 'personal'|'shooting'|'technical'|'unsportsmanlike'|'disqualifying';
export const FOUL_TYPES: readonly FoulType[] = ['personal', 'shooting', 'technical', 'unsportsmanlike', 'disqualifying'];
export const FOUL_TYPE_LABELS: Record<FoulType, string> = {
  personal: 'パーソナル', shooting: 'シューティング', technical: 'テクニカル',
  unsportsmanlike: 'アンスポ', disqualifying: '失格',
};
export const TEAM_PLAYER_ID = 'TEAM';           // "チーム/不明"
export interface RosterPlayer { id: string; name: string; number: string; archived: boolean }
export interface GamePlayer { id: string; number: string; name: string }   // snapshot; away name may be ''
export interface Tournament { id: string; name: string; createdAt: number }
export interface Game {
  id: string; tournamentId: string | null; date: string /* YYYY-MM-DD */; opponentName: string;
  home: GamePlayer[]; away: GamePlayer[];
  periodCount: number /* >=4 */; currentPeriod: number;
  minutes: Record<string, number>;   // key `${side}:${playerId}`, cumulative minutes
  status: 'live' | 'final'; createdAt: number;
  // Player ids on court per side; absent means the first five of each list.
  onCourt?: { home: string[]; away: string[] };
  // Timeouts used per segment: 0 = first half, 1 = second half, 2+ = each overtime.
  timeouts?: { home: number[]; away: number[] };
  // Undo / redo stacks, newest last. Local only: not part of backups.
  undo?: HistoryEntry[]; redo?: HistoryEntry[];
}
export interface GameEvent { id: string; gameId: string; side: Side; playerId: string;
  type: EventType; period: number; createdAt: number;
  // PF only; absent foulType means 'personal' (legacy data).
  foulType?: FoulType; fouledPlayerId?: string; andOne?: boolean;
  // FT_MADE / FT_MISS only: the foul that awarded the free throw.
  linkedFoulId?: string;
  // PF only: most free throws it awards, whether they were ended early, and a shooter chosen afterwards.
  ftMax?: number; ftDone?: boolean; ftShooterId?: string }
/** One undoable operation: the event rows and game fields before and after it. */
export interface HistoryEntry {
  kind: 'record' | 'edit' | 'delete' | 'sub' | 'timeout' | 'ftEnd';
  evBefore: GameEvent[]; evAfter: GameEvent[];
  gameBefore?: Pick<Game, 'onCourt' | 'timeouts'>; gameAfter?: Pick<Game, 'onCourt' | 'timeouts'>;
}
export type EventExtra = Pick<GameEvent, 'foulType' | 'fouledPlayerId' | 'andOne' | 'linkedFoulId' | 'ftMax' | 'ftDone'>;
export interface StatLine {
  fg2m: number; fg2a: number | null; fg3m: number; fg3a: number | null; ftm: number; fta: number | null;
  fgm: number; fga: number | null;
  oreb: number | null; dreb: number | null; reb: number | null; ast: number | null;
  stl: number | null; blk: number | null; to: number | null; pf: number;
  pts: number; min: number | null;
  fgPct: number | null; fg3Pct: number | null; ftPct: number | null;   // 0..1
  eff: number | null; astTo: number | null; dd: boolean; td: boolean;
  techFouls: number; unsportsmanlikeFouls: number; disqualifyingFouls: number;
  ftFoulsGiven: number;   // shooting fouls plus fouls any free throw is linked to
}
export interface PlayerLine { player: GamePlayer; stats: StatLine }
export interface TeamBox { players: PlayerLine[]; teamRow: StatLine; totals: StatLine }
export interface BoxScore { home: TeamBox; away: TeamBox;
  periodScores: { home: number[]; away: number[] }; final: { home: number; away: number } }
