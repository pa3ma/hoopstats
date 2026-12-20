import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, addRosterPlayer, updateRosterPlayer } from '../../db/db'
import type { RosterPlayer } from '../../domain/types'
import { navigate } from '../../App'

const byNumber = (a: RosterPlayer, b: RosterPlayer) =>
  Number(a.number) - Number(b.number) || a.number.localeCompare(b.number)

function Row({ p }: { p: RosterPlayer }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(p.name)
  const [number, setNumber] = useState(p.number)
  if (editing) {
    return (
      <li>
        <input aria-label="背番号を編集" type="number" value={number} onChange={e => setNumber(e.target.value)} />
        <input aria-label="名前を編集" type="text" value={name} onChange={e => setName(e.target.value)} />
        <button
          disabled={!name.trim() || !number.trim()}
          onClick={async () => {
            await updateRosterPlayer({ ...p, name: name.trim(), number: number.trim() })
            setEditing(false)
          }}
        >保存</button>
        <button className="secondary" onClick={() => { setName(p.name); setNumber(p.number); setEditing(false) }}>
          キャンセル
        </button>
      </li>
    )
  }
  return (
    <li>
      <strong>{`#${p.number}`}</strong>
      <span>{p.name}</span>
      <button className="secondary" onClick={() => setEditing(true)}>編集</button>
      {p.archived
        ? <button onClick={() => void updateRosterPlayer({ ...p, archived: false })}>戻す</button>
        : <button className="secondary" onClick={() => void updateRosterPlayer({ ...p, archived: true })}>アーカイブ</button>}
    </li>
  )
}

export default function Roster() {
  const roster = useLiveQuery(() => db.roster.toArray(), [])
  const [name, setName] = useState('')
  const [number, setNumber] = useState('')
  const active = (roster ?? []).filter(p => !p.archived).sort(byNumber)
  const archived = (roster ?? []).filter(p => p.archived).sort(byNumber)

  return (
    <div>
      <button className="secondary" onClick={() => navigate('/')}>← ホーム</button>
      <h1>名簿</h1>
      <form
        className="row"
        onSubmit={async e => {
          e.preventDefault()
          if (!name.trim() || !number.trim()) return
          await addRosterPlayer(name.trim(), number.trim())
          setName('')
          setNumber('')
        }}
      >
        <label>背番号 <input type="number" value={number} onChange={e => setNumber(e.target.value)} /></label>
        <label>名前 <input type="text" value={name} onChange={e => setName(e.target.value)} /></label>
        <button type="submit" disabled={!name.trim() || !number.trim()}>追加</button>
      </form>
      <ul className="plain card">{active.map(p => <Row key={p.id} p={p} />)}</ul>
      {archived.length > 0 && (
        <details className="card">
          <summary>{`アーカイブ済み (${archived.length})`}</summary>
          <ul className="plain">{archived.map(p => <Row key={p.id} p={p} />)}</ul>
        </details>
      )}
    </div>
  )
}
