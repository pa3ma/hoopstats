import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, recordEvent, undoLastEvent, setPeriod, addAwayPlayer, addHomePlayer, removeLastPeriod, finishGame,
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
  const [error, setError] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const roster = useLiveQuery(() => db.roster.toArray(), [])
  const errorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [dialog, setDialog] = useState<'minutes' | 'events' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => {
    clearTimeout(timer.current)
    clearTimeout(errorTimer.current)
  }, [])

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
  const canRemoveOt = game.periodCount > 4 && !events.some(e => e.period === game.periodCount)
  const available = (roster ?? []).filter(p => !p.archived && !game.home.some(h => h.id === p.id))

  function select(side: Side, playerId: string) {
    setSelected(s => (s && s.side === side && s.playerId === playerId ? null : { side, playerId }))
  }

  function showToast(text: string) {
    setToast(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), 1500)
  }

  function showError(text: string) {
    setError(text)
    clearTimeout(errorTimer.current)
    errorTimer.current = setTimeout(() => setError(null), 4000)
  }

  function clearError() {
    clearTimeout(errorTimer.current)
    setError(null)
  }

  /** Run a write; on failure show the banner, on success clear any previous one. */
  async function guarded(action: () => Promise<void>, message = '操作に失敗しました') {
    try {
      await action()
      clearError()
    } catch {
      showError(message)
    }
  }

  async function play(type: (typeof PLAYS)[number]['type']) {
    if (!selected || !game) return
    const { side, playerId } = selected
    setSelected(null)
    await guarded(async () => {
      await recordEvent(game.id, side, playerId, type)
      showToast(`${playerLabel(game, side, playerId)} ${playLabel(type)}`)
    }, '記録できませんでした。もう一度押してください')
  }

  async function undo() {
    if (!game) return
    await guarded(async () => {
      const removed = await undoLastEvent(game.id)
      if (removed) showToast(`取り消し: ${playerLabel(game, removed.side, removed.playerId)} ${playLabel(removed.type)}`)
    })
  }

  async function addOt() {
    if (!game || !confirm(`OT${game.periodCount - 3}を追加しますか？`)) return
    await guarded(() => setPeriod(game.id, game.periodCount + 1))
  }

  async function pickHome(p: GamePlayer) {
    if (!game) return
    setPicker(false)
    await guarded(() => addHomePlayer(game.id, { id: p.id, number: p.number, name: p.name }))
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
    await guarded(async () => { await addAwayPlayer(game.id, number, name) })
  }

  async function finish() {
    if (!game || !confirm('試合を終了しますか？')) return
    try {
      await finishGame(game.id)
    } catch {
      showError('操作に失敗しました')
      return
    }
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
        {side === 'home' && <button className="pbtn secondary" onClick={() => setPicker(true)}>＋選手</button>}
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
              onClick={() => void guarded(() => setPeriod(game.id, p))}
            >
              {periodLabel(p)}
            </button>
          ))}
          <button className="secondary" onClick={() => void addOt()}>OT追加</button>
          {canRemoveOt && (
            <button className="secondary" onClick={() => void guarded(() => removeLastPeriod(game.id))}>OT取消</button>
          )}
        </div>
        <button className="secondary" onClick={() => void undo()}>取り消し</button>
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
      {error && <div className="toast error" role="alert">{error}</div>}
      {picker && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-label="選手を追加">
            <h2>選手を追加</h2>
            <ul className="plain">
              {available.map(p => (
                <li key={p.id}>
                  <button className="pbtn" onClick={() => void pickHome(p)}>{`#${p.number} ${p.name}`.trim()}</button>
                </li>
              ))}
              {available.length === 0 && <li>追加できる選手はいません</li>}
            </ul>
            <button className="secondary" onClick={() => setPicker(false)}>閉じる</button>
          </div>
        </div>
      )}
      {dialog === 'minutes' && <MinutesDialog game={game as Game} onClose={() => setDialog(null)} />}
      {dialog === 'events' && <EventList game={game as Game} onClose={() => setDialog(null)} />}
    </div>
  )
}
