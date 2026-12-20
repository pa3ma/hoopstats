import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { tournamentAverages } from '../../domain/averages'
import { navigate } from '../../App'

export default function Averages() {
  const tournaments = useLiveQuery(
    async () => (await db.tournaments.toArray()).sort((a, b) => b.createdAt - a.createdAt), [])
  const games = useLiveQuery(() => db.games.toArray(), [])
  const events = useLiveQuery(() => db.events.toArray(), [])
  const [selected, setSelected] = useState<string | null>(null)

  if (!tournaments || !games || !events) return <p>読み込み中…</p>

  // Default: newest tournament, or 大会なし ('') when there are none.
  const value = selected ?? tournaments[0]?.id ?? ''
  const tid = value === '' ? null : value
  const sel = games.filter(g => g.tournamentId === tid)
  const ids = new Set(sel.map(g => g.id))
  const rows = tournamentAverages(sel, events.filter(e => ids.has(e.gameId)))

  return (
    <div>
      <h1>大会別平均</h1>
      <div className="row">
        <label>
          大会{' '}
          <select value={value} onChange={e => setSelected(e.target.value)}>
            {tournaments.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="">大会なし</option>
          </select>
        </label>
        <button className="secondary" onClick={() => navigate('/')}>ホーム</button>
      </div>
      {rows.length === 0 ? (
        <p>記録がありません</p>
      ) : (
        <table>
          <thead>
            <tr><th>#</th><th>名前</th><th>試合数</th><th>PPG</th><th>RPG</th><th>APG</th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.playerId}>
                <td>{r.number}</td><td>{r.name}</td><td>{r.gp}</td>
                <td>{r.ppg.toFixed(1)}</td><td>{r.rpg.toFixed(1)}</td><td>{r.apg.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
