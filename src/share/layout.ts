import type { BoxScore, Game, StatLine } from '../domain/types';
import { periodLabel } from '../domain/stats';
import { fmtMadeAtt, fmtNum } from '../domain/format';

export const IMAGE_COLUMNS = ['#', '名前', 'MIN', 'PTS', 'FG', '3P', 'FT', 'OR', 'DR', 'REB', 'AST', 'STL', 'BLK', 'TO', 'PF', 'EFF'] as const;

export interface ImageSection { title: string; rows: string[][] }
export interface ImageLayout {
  header: { date: string; homeName: string; awayName: string; score: string };
  periodHeader: string[];
  periodRows: string[][];
  sections: ImageSection[];
}

const MAX_NAME = 8;
const MAX_ROWS_PER_IMAGE = 22;

function truncateName(name: string): string {
  const chars = Array.from(name);
  return chars.length > MAX_NAME ? chars.slice(0, MAX_NAME - 1).join('') + '…' : name;
}

function statCells(s: StatLine): string[] {
  return [
    fmtNum(s.min), fmtNum(s.pts),
    fmtMadeAtt(s.fgm, s.fga), fmtMadeAtt(s.fg3m, s.fg3a), fmtMadeAtt(s.ftm, s.fta),
    fmtNum(s.oreb), fmtNum(s.dreb), fmtNum(s.reb), fmtNum(s.ast), fmtNum(s.stl),
    fmtNum(s.blk), fmtNum(s.to), fmtNum(s.pf), fmtNum(s.eff),
  ];
}

function buildSection(title: string, team: BoxScore['home']): ImageSection {
  return {
    title,
    rows: [
      ...team.players.map((p) => [p.player.number, truncateName(p.player.name), ...statCells(p.stats)]),
      ['', 'チーム', ...statCells(team.teamRow)],
      ['', '合計', ...statCells(team.totals)],
    ],
  };
}

export function buildImageLayout(game: Game, box: BoxScore, homeName: string): ImageLayout {
  const periodRow = (name: string, scores: number[], total: number) =>
    [name, ...scores.map(String), String(total)];
  const labels = Array.from({ length: game.periodCount }, (_, i) => periodLabel(i + 1));
  return {
    header: {
      date: game.date,
      homeName,
      awayName: game.opponentName,
      score: `${box.final.home} - ${box.final.away}`,
    },
    periodHeader: ['', ...labels, '計'],
    periodRows: [
      periodRow(homeName, box.periodScores.home, box.final.home),
      periodRow(game.opponentName, box.periodScores.away, box.final.away),
    ],
    sections: [buildSection(homeName, box.home), buildSection(game.opponentName, box.away)],
  };
}

export function splitForImages(layout: ImageLayout): ImageLayout[] {
  const total = layout.sections.reduce((n, s) => n + s.rows.length, 0);
  if (total <= MAX_ROWS_PER_IMAGE) return [layout];
  return layout.sections.map((s) => ({ ...layout, sections: [s] }));
}
