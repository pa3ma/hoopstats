import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { exportAll, importAll, backupFileName, BackupFormatError } from '../../db/backup'
import { computeBoxScore } from '../../domain/stats'
import { gamesSinceBackup } from '../../domain/backupDue'
import type { Game, GameEvent } from '../../domain/types'
import { shareImages } from '../../share/share'
import { navigate } from '../../App'

const TEAM_KEY = 'hoopstats.teamName'
// Device-local time (ms) of the last backup saved from or loaded into this device.
const BACKUP_KEY = 'hoopstats.lastBackup'

/** Home team name from localStorage; falls back to 自チーム when empty. */
export function getTeamName(): string {
  return (localStorage.getItem(TEAM_KEY) ?? '').trim() || '自チーム'
}

function GameRow({ game, events }: { game: Game; events: GameEvent[] }) {
  const { final } = computeBoxScore(game, events)
  return (
    <button
      className="game-row"
      onClick={() => navigate(`/game/${game.id}/${game.status === 'live' ? 'live' : 'result'}`)}
    >
      <span>{game.date}</span>
      <span>{`vs ${game.opponentName}`}</span>
      <span>{`${final.home} - ${final.away}`}</span>
      {game.status === 'live' && <span className="badge">進行中</span>}
    </button>
  )
}

/** Returns whether a file was handed over; a cancelled share is not a backup. */
async function saveBackup(): Promise<boolean> {
  try {
    const data = await exportAll()
    const file = new File([JSON.stringify(data)], backupFileName(new Date()), { type: 'application/json' })
    return (await shareImages([file])) !== 'cancelled'
  } catch {
    alert('バックアップの保存に失敗しました')
    return false
  }
}

async function loadBackup(file: File): Promise<boolean> {
  if (!confirm('現在のデータはすべて置き換えられます。よろしいですか？')) return false
  try {
    const { games } = await importAll(await file.text())
    alert(`${games}試合を読み込みました`)
    return true
  } catch (e) {
    alert(e instanceof BackupFormatError ? e.message : 'バックアップの読み込みに失敗しました')
    return false
  }
}

export default function Home() {
  const [teamName, setTeamName] = useState(() => localStorage.getItem(TEAM_KEY) ?? '')
  const [lastBackup, setLastBackup] = useState(() => Number(localStorage.getItem(BACKUP_KEY)) || null)
  const fileRef = useRef<HTMLInputElement>(null)
  const tournaments = useLiveQuery(() => db.tournaments.toArray(), [])
  const games = useLiveQuery(() => db.games.toArray(), [])
  const events = useLiveQuery(() => db.events.toArray(), [])

  const onTeamName = (v: string) => {
    setTeamName(v)
    localStorage.setItem(TEAM_KEY, v)
  }

  /** Remember the backup by its start, so that plays entered meanwhile still count as new. */
  const backup = async (run: () => Promise<boolean>) => {
    const at = Date.now()
    if (!await run()) return
    localStorage.setItem(BACKUP_KEY, String(at))
    setLastBackup(at)
  }
  const due = games && events ? gamesSinceBackup(games, events, lastBackup) : 0

  const groups: { key: string; title: string; games: Game[] }[] = []
  if (tournaments && games) {
    const sorted = [...tournaments].sort((a, b) => b.createdAt - a.createdAt)
    const byDate = (a: Game, b: Game) => b.createdAt - a.createdAt
    for (const t of sorted) {
      groups.push({ key: t.id, title: t.name, games: games.filter(g => g.tournamentId === t.id).sort(byDate) })
    }
    groups.push({ key: 'none', title: '大会なし', games: games.filter(g => g.tournamentId === null).sort(byDate) })
  }

  const eventsByGame = new Map<string, GameEvent[]>()
  for (const e of events ?? []) {
    const list = eventsByGame.get(e.gameId)
    if (list) list.push(e)
    else eventsByGame.set(e.gameId, [e])
  }

  return (
    <div>
      <h1>{teamName.trim() || '自チーム'}</h1>
      <div className="row">
        <label>
          自チーム名{' '}
          <input type="text" value={teamName} placeholder="自チーム" onChange={e => onTeamName(e.target.value)} />
        </label>
      </div>
      <div className="nav">
        <button onClick={() => navigate('/setup')}>新しい試合</button>
        <button onClick={() => navigate('/roster')}>名簿</button>
        <button onClick={() => navigate('/averages')}>大会別平均</button>
        <button className="secondary" onClick={() => void backup(saveBackup)}>バックアップを保存</button>
        <button className="secondary" onClick={() => fileRef.current?.click()}>バックアップを読み込む</button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="バックアップファイル"
          hidden
          onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void backup(() => loadBackup(f))
          }}
        />
      </div>
      {due > 0 && (
        <p>
          {lastBackup === null
            ? 'バックアップの日時がまだ記録されていません。一度「バックアップを保存」を押してください。'
            : `前回のバックアップ（${new Date(lastBackup).toLocaleDateString('ja-JP')}）のあとに入力した試合が${due}試合あります。`}
        </p>
      )}
      {groups.filter(g => g.games.length > 0).map(g => (
        <section key={g.key} className="card">
          <h2>{g.title}</h2>
          {g.games.map(game => <GameRow key={game.id} game={game} events={eventsByGame.get(game.id) ?? []} />)}
        </section>
      ))}
      <button className="secondary" onClick={() => navigate('/licenses')}>オープンソースライセンス</button>
    </div>
  )
}
