export type Side = 'home' | 'away';
export type EventType = 'FG2_MADE'|'FG2_MISS'|'FG3_MADE'|'FG3_MISS'|'FT_MADE'|'FT_MISS'
  |'OREB'|'DREB'|'AST'|'STL'|'BLK'|'TO'|'PF';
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
}
export interface GameEvent { id: string; gameId: string; side: Side; playerId: string;
  type: EventType; period: number; createdAt: number }
export interface StatLine {
  fg2m: number; fg2a: number | null; fg3m: number; fg3a: number | null; ftm: number; fta: number | null;
  fgm: number; fga: number | null;
  oreb: number | null; dreb: number | null; reb: number | null; ast: number | null;
  stl: number | null; blk: number | null; to: number | null; pf: number;
  pts: number; min: number | null;
  fgPct: number | null; fg3Pct: number | null; ftPct: number | null;   // 0..1
  eff: number | null; astTo: number | null; dd: boolean; td: boolean;
}
export interface PlayerLine { player: GamePlayer; stats: StatLine }
export interface TeamBox { players: PlayerLine[]; teamRow: StatLine; totals: StatLine }
export interface BoxScore { home: TeamBox; away: TeamBox;
  periodScores: { home: number[]; away: number[] }; final: { home: number; away: number } }
