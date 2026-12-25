import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, reopenGame } from '../../db/db'
import { computeBoxScore, periodLabel } from '../../domain/stats'
import { fmtMadeAtt, fmtNum, fmtPct } from '../../domain/format'
import { buildImageLayout, splitForImages } from '../../share/layout'
import { renderLayoutToPng } from '../../share/render'
import { shareImages } from '../../share/share'
import { sheetRows } from '../../share/sheet'
import type { Game, GameEvent, StatLine, TeamBox } from '../../domain/types'
import EventList from '../components/EventList'
import MinutesDialog from '../components/MinutesDialog'
import { navigate } from '../../App'
import { getTeamName } from './Home'
import { APP_NAME } from '../../appName'

const COLUMNS = ['#', '名前', 'MIN', 'PTS', 'FG', 'FG%', '3P', '3P%', 'FT', 'FT%',
  'OR', 'DR', 'REB', 'AST', 'STL', 'BLK', 'TO', 'PF', 'FT与', 'EFF', 'AST/TO']

function statCells(s: StatLine) {
  return [
    fmtNum(s.min), String(s.pts),
    fmtMadeAtt(s.fgm, s.fga), fmtPct(s.fgPct),
    fmtMadeAtt(s.fg3m, s.fg3a), fmtPct(s.fg3Pct),
    fmtMadeAtt(s.ftm, s.fta), fmtPct(s.ftPct),
    fmtNum(s.oreb), fmtNum(s.dreb), fmtNum(s.reb), fmtNum(s.ast),
    fmtNum(s.stl), fmtNum(s.blk), fmtNum(s.to), String(s.pf), String(s.ftFoulsGiven),
    fmtNum(s.eff), fmtNum(s.astTo),
  ]
}

/** Column indexes (in COLUMNS) that start a new stat group; they get a divider line. */
const GROUP_START = new Set(['MIN', 'FG', 'OR', 'PF', 'EFF'].map(c => COLUMNS.indexOf(c)))
const cellClass = (i: number) => [GROUP_START.has(i) ? 'grp' : '', COLUMNS[i] === 'PTS' ? 'pts' : ''].join(' ').trim() || undefined

function TeamTable({ title, box }: { title: string; box: TeamBox }) {
  const [hl, setHl] = useState<string | null>(null)
  const summary = (label: string, s: StatLine) => (
    <tr key={label} className="sum">
      <td></td><td>{label}</td>{statCells(s).map((c, i) => <td key={i} className={cellClass(i + 2)}>{c}</td>)}
    </tr>
  )
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="box-wrap">
      <table className="box-table">
        <thead><tr>{COLUMNS.map((c, i) => <th key={c} className={cellClass(i)}>{c}</th>)}</tr></thead>
        <tbody>
          {box.players.map(({ player, stats }) => (
            <tr key={player.id} className={hl === player.id ? 'hl' : undefined} aria-selected={hl === player.id}
              onClick={() => setHl(h => (h === player.id ? null : player.id))}>
              <td>{player.number}</td>
              <td>
                {player.name}
                {stats.dd && <span className="badge">DD</span>}
                {stats.td && <span className="badge">TD</span>}
              </td>
              {statCells(stats).map((c, i) => <td key={i} className={cellClass(i + 2)}>{c}</td>)}
            </tr>
          ))}
          {summary('チーム', box.teamRow)}
          {summary('合計', box.totals)}
        </tbody>
      </table>
      </div>
    </section>
  )
}

/** Make an opponent name safe for use in a file name. */
export function safeName(name: string): string {
  return name.replace(/[/\\:*?"<>|\s]+/g, '_')
}

export default function GameResult({ gameId }: { gameId: string }) {
  const game = useLiveQuery(async () => (await db.games.get(gameId)) ?? null, [gameId])
  const events = useLiveQuery(() => db.events.where('gameId').equals(gameId).toArray(), [gameId])
  const [dialog, setDialog] = useState<'minutes' | 'events' | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  if (game === undefined || events === undefined) return <p>読み込み中…</p>
  if (game === null) {
    return (
      <div>
        <p>この試合は見つかりません</p>
        <a href="#/">ホーム</a>
      </div>
    )
  }
  const teamName = getTeamName()
  const box = computeBoxScore(game, events)
  const labels = Array.from({ length: game.periodCount }, (_, i) => periodLabel(i + 1))

  async function share(g: Game) {
    setBusy(true)
    setMessage('')
    try {
      const layouts = splitForImages(buildImageLayout(g, box, teamName))
      const files: File[] = []
      for (let i = 0; i < layouts.length; i++) {
        const blob = await renderLayoutToPng(layouts[i])
        files.push(new File([blob], `${APP_NAME}-${g.date.replace(/-/g, '')}-${safeName(g.opponentName)}-${i + 1}.png`, { type: 'image/png' }))
      }
      if ((await shareImages(files)) === 'downloaded') setMessage('画像を保存しました')
    } catch {
      alert('画像の共有に失敗しました')
    } finally {
      setBusy(false)
    }
  }

  async function copyForSheet(g: Game, evs: GameEvent[]) {
    setMessage('')
    try {
      await navigator.clipboard.writeText(sheetRows(g, evs))
      setMessage('コピーしました。集計シートの「記録」に貼り付けてください')
    } catch {
      alert('コピーに失敗しました')
    }
  }

  async function reopen(g: Game) {
    await reopenGame(g.id)
    navigate(`/game/${g.id}/live`)
  }

  return (
    <div>
      <h1>{`${game.date} ${teamName} vs ${game.opponentName}`}</h1>
      <h2>{`${box.final.home} - ${box.final.away}`}</h2>
      <table className="box-table score-table">
        <thead><tr><th></th>{labels.map(l => <th key={l}>{l}</th>)}<th>計</th></tr></thead>
        <tbody>
          <tr><td>{teamName}</td>{box.periodScores.home.map((n, i) => <td key={i}>{n}</td>)}<td>{box.final.home}</td></tr>
          <tr><td>{game.opponentName}</td>{box.periodScores.away.map((n, i) => <td key={i}>{n}</td>)}<td>{box.final.away}</td></tr>
        </tbody>
      </table>
      <div className="nav">
        <button disabled={busy} onClick={() => void share(game)}>画像で共有</button>
        <button className="secondary" onClick={() => void copyForSheet(game, events)}>集計シート用にコピー</button>
        <button className="secondary" onClick={() => setDialog('events')}>プレーを修正</button>
        <button className="secondary" onClick={() => setDialog('minutes')}>MIN を修正</button>
        <button className="secondary" onClick={() => void reopen(game)}>入力に戻す</button>
        <button className="secondary" onClick={() => navigate('/')}>ホーム</button>
      </div>
      {message && <p role="status">{message}</p>}
      <TeamTable title={teamName} box={box.home} />
      <TeamTable title={game.opponentName} box={box.away} />
      {dialog === 'minutes' && <MinutesDialog game={game} onClose={() => setDialog(null)} />}
      {dialog === 'events' && <EventList game={game} onClose={() => setDialog(null)} />}
    </div>
  )
}
