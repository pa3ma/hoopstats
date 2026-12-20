import { useState } from 'react'
import { setMinutes } from '../../db/db'
import type { Game, GamePlayer, Side } from '../../domain/types'

const keyOf = (side: Side, id: string) => `${side}:${id}`

export default function MinutesDialog({ game, onClose }: { game: Game; onClose: () => void }) {
  const cap = 40 + 5 * (game.periodCount - 4)
  const [values, setValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const side of ['home', 'away'] as const) {
      for (const p of game[side]) {
        const m = game.minutes[keyOf(side, p.id)]
        init[keyOf(side, p.id)] = m === undefined ? '' : String(m)
      }
    }
    return init
  })
  const [errors, setErrors] = useState<Record<string, boolean>>({})

  async function save() {
    const errs: Record<string, boolean> = {}
    const next: Record<string, number | null> = {}
    for (const [key, raw] of Object.entries(values)) {
      const t = raw.trim()
      if (t === '') { next[key] = null; continue }
      const n = Number(t)
      if (!/^\d+$/.test(t) || !Number.isInteger(n) || n < 0 || n > cap) errs[key] = true
      else next[key] = n
    }
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    for (const [key, v] of Object.entries(next)) {
      const before = game.minutes[key] ?? null
      if (before !== v) await setMinutes(game.id, key, v)
    }
    onClose()
  }

  const renderTeam = (side: Side, title: string, players: GamePlayer[]) => (
    <div className="dialog-col">
      <h3>{title}</h3>
      {players.map(p => {
        const key = keyOf(side, p.id)
        const label = `#${p.number} ${p.name}`.trim()
        return (
          <div key={key} className="minutes-row">
            <label>
              <span>{label}</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label={`${side === 'home' ? '自' : '相手'} ${label} 出場時間`}
                value={values[key] ?? ''}
                onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))}
              />
            </label>
            {errors[key] && <div className="error">{`0〜${cap}の整数で入力してください`}</div>}
          </div>
        )
      })}
    </div>
  )

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-label="出場時間">
        <h2>出場時間（分）</h2>
        <div className="dialog-cols">
          {renderTeam('home', '自チーム', game.home)}
          {renderTeam('away', '相手チーム', game.away)}
        </div>
        <div className="row">
          <button onClick={save}>保存</button>
          <button className="secondary" onClick={onClose}>キャンセル</button>
        </div>
      </div>
    </div>
  )
}
