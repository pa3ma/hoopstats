import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, deleteEvent, updateEvent } from '../../db/db'
import { linkedFts } from '../../domain/court'
import { periodLabel } from '../../domain/stats'
import { FOUL_TYPES, FOUL_TYPE_LABELS, TEAM_PLAYER_ID } from '../../domain/types'
import type { EventType, FoulType, Game, GameEvent, Side } from '../../domain/types'

export const PLAYS: { type: EventType; label: string }[] = [
  { type: 'FG2_MADE', label: '2P○' }, { type: 'FG2_MISS', label: '2P×' },
  { type: 'FG3_MADE', label: '3P○' }, { type: 'FG3_MISS', label: '3P×' },
  { type: 'FT_MADE', label: 'FT○' }, { type: 'FT_MISS', label: 'FT×' },
  { type: 'OREB', label: 'OREB' }, { type: 'DREB', label: 'DREB' },
  { type: 'AST', label: 'AST' }, { type: 'STL', label: 'STL' },
  { type: 'BLK', label: 'BLK' }, { type: 'TO', label: 'TO' }, { type: 'PF', label: 'PF' },
]

export const playLabel = (t: EventType) => PLAYS.find(p => p.type === t)?.label ?? t

/** Deleting a foul also deletes the free throws it awarded; say so on the button. */
export const deleteLabel = (fts: number) => (fts > 0 ? `削除（FT ${fts}本も消えます）` : '削除')

export function playerLabel(game: Game, side: Side, playerId: string): string {
  if (playerId === TEAM_PLAYER_ID) return side === 'home' ? 'チーム' : '不明'
  const p = game[side].find(x => x.id === playerId)
  return p ? `#${p.number} ${p.name}`.trim() : '?'
}

export default function EventList({ game, player, eventId, onClose }: {
  game: Game; player?: { side: Side; playerId: string }; eventId?: string; onClose: () => void
}) {
  // Opened for one play: show only that play, and close once it is deleted.
  const [one, setOne] = useState(eventId ?? null)
  // Opened for one player: show that player's plays across all periods.
  const [only, setOnly] = useState(player ?? null)
  const [filter, setFilter] = useState<string>(player || eventId ? 'all' : String(game.currentPeriod))
  const events = useLiveQuery(() => db.events.where('gameId').equals(game.id).toArray(), [game.id])
  const rows = (events ?? [])
    .filter((e: GameEvent) => filter === 'all' || e.period === Number(filter))
    .filter((e: GameEvent) => !one || e.id === one)
    .filter((e: GameEvent) => !only || (e.side === only.side && e.playerId === only.playerId))
    .sort((a, b) => b.createdAt - a.createdAt)

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-label="プレー一覧">
        <h2>{only ? `プレー一覧: ${playerLabel(game, only.side, only.playerId)}` : 'プレー一覧'}</h2>
        <div className="row">
          <select aria-label="ピリオド絞り込み" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">すべて</option>
            {Array.from({ length: game.periodCount }, (_, i) => i + 1).map(p => (
              <option key={p} value={String(p)}>{periodLabel(p)}</option>
            ))}
          </select>
          {(only || one) && <button className="secondary" onClick={() => { setOnly(null); setOne(null) }}>全員を表示</button>}
          <button className="secondary" onClick={onClose}>閉じる</button>
        </div>
        <ul className="plain event-list">
          {rows.map(e => (
            <li key={e.id} data-testid="event-row">
              <span>{periodLabel(e.period)}</span>
              <span>{playerLabel(game, e.side, e.playerId)}</span>
              <span>{playLabel(e.type)}{e.andOne ? '（カウント）' : ''}</span>
              {e.type === 'PF' && (
                <select
                  aria-label="ファウルの種類を変更"
                  value={e.foulType ?? 'personal'}
                  onChange={ev => void updateEvent(e.id, { foulType: ev.target.value as FoulType })}
                >
                  {FOUL_TYPES.map(t => <option key={t} value={t}>{FOUL_TYPE_LABELS[t]}</option>)}
                </select>
              )}
              <select
                aria-label="ピリオドを変更"
                value={e.period}
                onChange={ev => void updateEvent(e.id, { period: Number(ev.target.value) })}
              >
                {Array.from({ length: game.periodCount }, (_, i) => i + 1).map(p => (
                  <option key={p} value={p}>{periodLabel(p)}</option>
                ))}
              </select>
              <select
                aria-label="プレーを変更"
                value={e.type}
                onChange={ev => updateEvent(e.id, { type: ev.target.value as EventType })}
              >
                {PLAYS.map(p => <option key={p.type} value={p.type}>{p.label}</option>)}
              </select>
              <select
                aria-label="選手を変更"
                value={e.playerId}
                onChange={ev => updateEvent(e.id, { playerId: ev.target.value })}
              >
                <option value={TEAM_PLAYER_ID}>{e.side === 'home' ? 'チーム' : '不明'}</option>
                {game[e.side].map(p => <option key={p.id} value={p.id}>{`#${p.number} ${p.name}`.trim()}</option>)}
              </select>
              <button className="secondary" onClick={() => void deleteEvent(e.id).then(() => { if (one) onClose() })}>{deleteLabel(linkedFts(events ?? [], e.id).length)}</button>
            </li>
          ))}
          {rows.length === 0 && <li>プレーはありません</li>}
        </ul>
      </div>
    </div>
  )
}
