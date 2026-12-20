import type {
  BoxScore, EventType, Game, GameEvent, GamePlayer, PlayerLine, Side, StatLine, TeamBox,
} from './types';

type Counts = Record<EventType, number>;

const EVENT_TYPES: EventType[] = [
  'FG2_MADE', 'FG2_MISS', 'FG3_MADE', 'FG3_MISS', 'FT_MADE', 'FT_MISS',
  'OREB', 'DREB', 'AST', 'STL', 'BLK', 'TO', 'PF',
];

function emptyCounts(): Counts {
  const c = {} as Counts;
  for (const t of EVENT_TYPES) c[t] = 0;
  return c;
}

function addCounts(a: Counts, b: Counts): Counts {
  const c = emptyCounts();
  for (const t of EVENT_TYPES) c[t] = a[t] + b[t];
  return c;
}

export function periodLabel(period: number): string {
  return period <= 4 ? `Q${period}` : `OT${period - 4}`;
}

/** Ratio, or null when the denominator is unknown or zero. */
function ratio(made: number, att: number | null): number | null {
  return att === null || att === 0 ? null : made / att;
}

/**
 * Builds one stat line from raw counts. `recorded` says which event types the
 * side recorded at all; unrecorded categories become null instead of 0.
 */
function buildLine(c: Counts, recorded: Set<EventType>, min: number | null): StatLine {
  const rec = (t: EventType): number | null => (recorded.has(t) ? c[t] : null);

  const fg2m = c.FG2_MADE;
  const fg3m = c.FG3_MADE;
  const ftm = c.FT_MADE;
  const fg2a = recorded.has('FG2_MISS') ? fg2m + c.FG2_MISS : null;
  const fg3a = recorded.has('FG3_MISS') ? fg3m + c.FG3_MISS : null;
  const fta = recorded.has('FT_MISS') ? ftm + c.FT_MISS : null;
  const fgm = fg2m + fg3m;
  const fga = fg2a === null || fg3a === null ? null : fg2a + fg3a;

  const oreb = rec('OREB');
  const dreb = rec('DREB');
  const reb = oreb === null || dreb === null ? null : oreb + dreb;
  const ast = rec('AST');
  const stl = rec('STL');
  const blk = rec('BLK');
  const to = rec('TO');
  const pf = c.PF;
  const pts = fg2m * 2 + fg3m * 3 + ftm;

  let eff: number | null = null;
  if (fga !== null && fta !== null && reb !== null && ast !== null && stl !== null
    && blk !== null && to !== null) {
    eff = pts + reb + ast + stl + blk - (fga - fgm) - (fta - ftm) - to;
  }

  const astTo = ast === null || to === null || to === 0 ? null : ast / to;

  const big = [pts, reb, ast, stl, blk].filter((v): v is number => v !== null && v >= 10).length;

  return {
    fg2m, fg2a, fg3m, fg3a, ftm, fta, fgm, fga,
    oreb, dreb, reb, ast, stl, blk, to, pf, pts, min,
    fgPct: ratio(fgm, fga), fg3Pct: ratio(fg3m, fg3a), ftPct: ratio(ftm, fta),
    eff, astTo, dd: big >= 2, td: big >= 3,
  };
}

function buildTeam(game: Game, side: Side, events: GameEvent[]): TeamBox {
  const roster: GamePlayer[] = side === 'home' ? game.home : game.away;
  const rosterIds = new Set(roster.map((p) => p.id));
  const sideEvents = events.filter((e) => e.side === side);

  // Home is always considered fully recorded; away only for types that appear at all.
  const recorded = new Set<EventType>(side === 'home' ? EVENT_TYPES : sideEvents.map((e) => e.type));

  const byPlayer = new Map<string, Counts>();
  const teamCounts = emptyCounts();
  for (const e of sideEvents) {
    if (rosterIds.has(e.playerId)) {
      let c = byPlayer.get(e.playerId);
      if (!c) byPlayer.set(e.playerId, (c = emptyCounts()));
      c[e.type]++;
    } else {
      // TEAM events and unknown players (defensive) both go to the team row.
      teamCounts[e.type]++;
    }
  }

  let total = teamCounts;
  const players: PlayerLine[] = roster.map((player) => {
    const c = byPlayer.get(player.id) ?? emptyCounts();
    total = addCounts(total, c);
    const min = game.minutes[`${side}:${player.id}`] ?? null;
    return { player, stats: buildLine(c, recorded, min) };
  });

  return {
    players,
    teamRow: buildLine(teamCounts, recorded, null),
    totals: buildLine(total, recorded, null),
  };
}

function pointValue(type: EventType): number {
  if (type === 'FG2_MADE') return 2;
  if (type === 'FG3_MADE') return 3;
  if (type === 'FT_MADE') return 1;
  return 0;
}

export function computeBoxScore(game: Game, events: GameEvent[]): BoxScore {
  const home = buildTeam(game, 'home', events);
  const away = buildTeam(game, 'away', events);

  const periodScores = {
    home: new Array<number>(game.periodCount).fill(0),
    away: new Array<number>(game.periodCount).fill(0),
  };
  for (const e of events) {
    const idx = e.period - 1;
    if (idx >= 0 && idx < game.periodCount) periodScores[e.side][idx] += pointValue(e.type);
  }

  return {
    home, away, periodScores,
    final: { home: home.totals.pts, away: away.totals.pts },
  };
}
