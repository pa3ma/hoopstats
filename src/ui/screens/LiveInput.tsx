import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, recordEvent, undoLastEvent, setPeriod, addAwayPlayer, finishGame,
} from '../../db/db'
import { computeBoxScore, periodLabel } from '../../domain/stats'
import { TEAM_PLAYER_ID } from '../../domain/types'
import type { Game, GamePlayer, Side } from '../../domain/types'
import { navigate } from '../../App'
import MinutesDialog from '../components/MinutesDialog'
import EventList, { PLAYS, playLabel, playerLabel } from '../components/EventList'

type Selection = { side: Side; playerId: string } | null

export default function LiveInput({ gameId }: { gameId: string }) {
  const game = useLiveQuery(async () => (await db.games.get(gameId)) ?? null, [gameId])
  const events = useLiveQuery(() => db.events.where('gameId').equals(gameId).toArray(), [gameId])
  const [selected, setSelected] = useState<Selection>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'minutes' | 'events' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  if (game === undefined || events === undefined) return null
  if (game === null) {
    return (
      <div>
        <p>この試合は見つかりません</p>
        <a href="#/">ホーム</a>
      </div>
    )
  }

  const box = computeBoxScore(game, events)

  function select(side: Side, playerId: string) {
    setSelected(s => (s && s.side === side && s.playerId === playerId ? null : { side, playerId }))
  }

  async function play(type: (typeof PLAYS)[number]['type']) {
    if (!selected || !game) return
    const { side, playerId } = selected
    setSelected(null)
    await recordEvent(game.id, side, playerId, type)
    setToast(`${playerLabel(game, side, playerId)} ${playLabel(type)}`)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), 1500)
  }

  async function addAway() {
    if (!game) return
    const number = prompt('背番号')?.trim()
    if (!number) return
    if (game.away.some(p => p.number === number)) {
      alert('その背番号はすでに追加されています')
      return
    }
    const name = prompt('名前（任意）')?.trim() ?? ''
    await addAwayPlayer(game.id, number, name)
  }

  async function finish() {
    if (!game || !confirm('試合を終了しますか？')) return
    await finishGame(game.id)
    navigate(`/game/${game.id}/result`)
  }

  const renderTeam = (side: Side, players: GamePlayer[], lines: typeof box.home.players) => (
    <section className={`team-col ${side}`}>
      <h3>{side === 'home' ? '自チーム' : `相手: ${game.opponentName}`}</h3>
      <div className="players">
        {players.map(p => {
          const st = lines.find(l => l.player.id === p.id)?.stats
          const pf = st?.pf ?? 0
          const on = selected?.side === side && selected.playerId === p.id
          return (
            <button
              key={p.id}
              className={`pbtn${on ? ' selected' : ''}${pf >= 5 ? ' foul-warn' : ''}`}
              aria-pressed={on}
              onClick={() => select(side, p.id)}
            >
              <span className="pname">{`#${p.number} ${p.name}`.trim()}</span>
              <small>{`PTS ${st?.pts ?? 0} / F ${pf}`}</small>
            </button>
          )
        })}
        <button
          className={`pbtn team${selected?.side === side && selected.playerId === TEAM_PLAYER_ID ? ' selected' : ''}`}
          aria-pressed={selected?.side === side && selected.playerId === TEAM_PLAYER_ID}
          onClick={() => select(side, TEAM_PLAYER_ID)}
        >
          {side === 'home' ? 'チーム' : '不明'}
        </button>
        {side === 'away' && <button className="pbtn secondary" onClick={addAway}>＋背番号</button>}
      </div>
    </section>
  )

  return (
    <div className="live">
      <header className="live-top">
        <strong className="live-period">{periodLabel(game.currentPeriod)}</strong>
        <strong className="live-score">{`${box.final.home} - ${box.final.away}`}</strong>
        <div className="period-switch">
          {Array.from({ length: game.periodCount }, (_, i) => i + 1).map(p => (
            <button
              key={p}
              className={p === game.currentPeriod ? 'current' : 'secondary'}
              aria-pressed={p === game.currentPeriod}
              onClick={() => setPeriod(game.id, p)}
            >
              {periodLabel(p)}
            </button>
          ))}
          <button className="secondary" onClick={() => setPeriod(game.id, game.periodCount + 1)}>OT追加</button>
        </div>
        <button className="secondary" onClick={() => undoLastEvent(game.id)}>取り消し</button>
        <button className="secondary" onClick={() => setDialog('minutes')}>MIN</button>
        <button className="secondary" onClick={() => setDialog('events')}>プレー一覧</button>
        <button onClick={finish}>試合終了</button>
      </header>
      <div className="live-teams">
        {renderTeam('home', game.home, box.home.players)}
        {renderTeam('away', game.away, box.away.players)}
      </div>
      <footer className={`live-plays${selected ? '' : ' idle'}`}>
        {PLAYS.map(p => (
          <button key={p.type} className="playbtn" onClick={() => play(p.type)}>{p.label}</button>
        ))}
      </footer>
      {toast && <div className="toast" role="status">{toast}</div>}
      {dialog === 'minutes' && <MinutesDialog game={game as Game} onClose={() => setDialog(null)} />}
      {dialog === 'events' && <EventList game={game as Game} onClose={() => setDialog(null)} />}
    </div>
  )
}
