import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, createGame, createTournament, newId } from '../../db/db'
import type { GamePlayer } from '../../domain/types'
import { navigate } from '../../App'

const NEW_TOURNAMENT = '__new__'

function today(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export default function GameSetup() {
  const roster = useLiveQuery(() => db.roster.toArray(), [])
  const tournaments = useLiveQuery(() => db.tournaments.toArray(), [])
  const [tournamentSel, setTournamentSel] = useState('')
  const [newTournament, setNewTournament] = useState('')
  const [date, setDate] = useState(today)
  const [opponent, setOpponent] = useState('')
  // Players explicitly unchecked; everyone else is checked by default.
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const [away, setAway] = useState<GamePlayer[]>([])
  const [awayNumber, setAwayNumber] = useState('')
  const [awayName, setAwayName] = useState('')
  const [awayError, setAwayError] = useState('')
  const [starting, setStarting] = useState(false)

  const players = (roster ?? [])
    .filter(p => !p.archived)
    .sort((a, b) => Number(a.number) - Number(b.number) || a.number.localeCompare(b.number))
  const selected = players.filter(p => !unchecked.has(p.id))
  const needsTournamentName = tournamentSel === NEW_TOURNAMENT
  const canStart = !starting && date !== '' && opponent.trim() !== '' && selected.length >= 1
    && (!needsTournamentName || newTournament.trim() !== '')

  const addAway = () => {
    const num = awayNumber.trim()
    if (!num) return
    if (away.some(p => p.number === num)) {
      setAwayError('その背番号はすでに追加されています')
      return
    }
    setAway([...away, { id: newId(), number: num, name: awayName.trim() }])
    setAwayNumber('')
    setAwayName('')
    setAwayError('')
  }

  const start = async () => {
    setStarting(true)
    try {
      let tournamentId: string | null = null
      if (needsTournamentName) tournamentId = (await createTournament(newTournament.trim())).id
      else if (tournamentSel) tournamentId = tournamentSel
      const game = await createGame({
        tournamentId, date, opponentName: opponent.trim(),
        home: selected.map(p => ({ id: p.id, number: p.number, name: p.name })),
        away,
      })
      navigate(`/game/${game.id}/live`)
    } catch {
      alert('試合を開始できませんでした')
    } finally {
      setStarting(false)
    }
  }

  return (
    <div>
      <button className="secondary" onClick={() => navigate('/')}>← ホーム</button>
      <h1>新しい試合</h1>
      <div className="row">
        <label>
          大会{' '}
          <select value={tournamentSel} onChange={e => setTournamentSel(e.target.value)}>
            <option value="">大会なし</option>
            {(tournaments ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value={NEW_TOURNAMENT}>＋新しい大会</option>
          </select>
        </label>
        {needsTournamentName && (
          <label>
            新しい大会名{' '}
            <input type="text" value={newTournament} onChange={e => setNewTournament(e.target.value)} />
          </label>
        )}
        <label>日付 <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>
          相手チーム名{' '}
          <input type="text" value={opponent} onChange={e => setOpponent(e.target.value)} />
        </label>
      </div>

      <section className="card">
        <h2>自チーム出場選手</h2>
        {players.length === 0 && <p>名簿に選手がいません。先に名簿で追加してください。</p>}
        {players.map(p => (
          <label key={p.id} className="check">
            <input
              type="checkbox"
              checked={!unchecked.has(p.id)}
              onChange={() => {
                const next = new Set(unchecked)
                if (next.has(p.id)) next.delete(p.id)
                else next.add(p.id)
                setUnchecked(next)
              }}
            />
            {`#${p.number} ${p.name}`}
          </label>
        ))}
      </section>

      <section className="card">
        <h2>相手チーム選手</h2>
        <div className="row">
          <label>
            相手の背番号{' '}
            <input type="number" value={awayNumber} onChange={e => setAwayNumber(e.target.value)} />
          </label>
          <label>
            名前（任意）{' '}
            <input type="text" value={awayName} onChange={e => setAwayName(e.target.value)} />
          </label>
          <button type="button" onClick={addAway}>追加</button>
        </div>
        {awayError && <p className="error">{awayError}</p>}
        <ul className="plain">
          {away.map(p => (
            <li key={p.id}>
              <strong>{`#${p.number}`}</strong>
              <span>{p.name}</span>
              <button
                className="secondary"
                aria-label={`#${p.number}を削除`}
                onClick={() => setAway(away.filter(a => a.id !== p.id))}
              >×</button>
            </li>
          ))}
        </ul>
      </section>

      <button disabled={!canStart} onClick={() => void start()}>試合開始</button>
    </div>
  )
}
