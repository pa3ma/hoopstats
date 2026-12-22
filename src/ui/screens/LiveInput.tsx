import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, recordEvent, recordFreeThrow, setFtShooter, endFreeThrows, undoLast, redoLast, updateEvent, deleteEvent,
  setPeriod, addAwayPlayer, addHomePlayer, removeLastPeriod, finishGame,
  substitute, toggleTimeout,
} from '../../db/db'
import {
  followUp, ftAward, foulMarks, isOut, linkedFts, onCourtIds, pendingFt, teamFouls, timeoutSegmentOf, timeoutSegments,
} from '../../domain/court'
import { computeBoxScore, periodLabel } from '../../domain/stats'
import { FOUL_TYPE_LABELS, TEAM_PLAYER_ID } from '../../domain/types'
import type { EventType, FoulType, Game, GameEvent, GamePlayer, HistoryEntry, Side } from '../../domain/types'
import { navigate } from '../../App'
import MinutesDialog from '../components/MinutesDialog'
import EventList, { PLAYS, deleteLabel, playLabel, playerLabel } from '../components/EventList'
import FoulPanel from '../components/FoulPanel'

// `foul`: selected with the F button, so only a foul can follow.
type Selection = { side: Side; playerId: string; foul?: boolean } | null

// Device preference: 'simple' (default) lists every opponent with one-tap buttons, 'detail' uses court and bench.
const AWAY_INPUT_KEY = 'hoopstats.awayInput'
// A second tap on the same one-tap button within this time is a double tap, not another play.
const DOUBLE_TAP_MS = 500
const LATEST = 6
const OFFER_NAME = { AST: 'アシスト', OREB: 'リバウンド', DREB: 'リバウンド', STL: 'スティール' }
const FOUL_BUTTONS = [
  { label: '通常', type: 'personal' }, { label: 'シュート2本', type: 'shooting', ftMax: 2 },
  { label: 'シュート3本', type: 'shooting', ftMax: 3 }, { label: 'その他', type: null },
] as const

/** Choices of the foul correction dialog. */
function foulChoices(ev: GameEvent): { label: string; type: FoulType; ftMax?: number }[] {
  const plain = (type: FoulType) => ({ label: FOUL_TYPE_LABELS[type], type })
  return [
    plain('personal'),
    ...(ev.andOne ? [{ label: 'カウント（1本）', type: 'shooting' as const, ftMax: 1 }]
      : [2, 3].map(n => ({ label: `シュート${n}本`, type: 'shooting' as const, ftMax: n }))),
    plain('technical'), plain('unsportsmanlike'), plain('disqualifying'),
  ]
}

/** "made/att pct%" for the live court; − when there are no attempts or they are not recorded. */
function shot(m: number, a: number | null): string {
  if (a === null) return `${m}/−`
  return a === 0 ? '0/0 −' : `${m}/${a} ${Math.round((m / a) * 100)}%`
}

const other = (side: Side): Side => (side === 'home' ? 'away' : 'home')

/** Color group of a play button; misses get an outline style. */
function playClass(type: string): string {
  const group = /^(FG2|FG3|FT)_/.test(type) ? 'play-score'
    : type === 'OREB' || type === 'DREB' ? 'play-reb'
      : type === 'TO' ? 'play-to'
        : type === 'PF' ? 'play-foul' : 'play-def'
  return type.endsWith('_MISS') ? `${group} play-miss` : group
}

export default function LiveInput({ gameId }: { gameId: string }) {
  const game = useLiveQuery(async () => (await db.games.get(gameId)) ?? null, [gameId])
  const events = useLiveQuery(() => db.events.where('gameId').equals(gameId).toArray(), [gameId])
  const [picked, setSelected] = useState<Selection>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const roster = useLiveQuery(() => db.roster.toArray(), [])
  const errorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [dialog, setDialog] = useState<'minutes' | 'events' | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [foulBy, setFoulBy] = useState<Selection>(null)
  const [simple, setSimple] = useState(() => localStorage.getItem(AWAY_INPUT_KEY) !== 'detail')
  // Follow-up offer dismissed with ×, identified by its event.
  const [skipped, setSkipped] = useState<string | null>(null)
  const lastQuick = useRef({ key: '', at: 0 })
  const [subIn, setSubIn] = useState<Selection>(null)
  // Blocks a second free throw while the first is being written (double tap).
  const ftBusy = useRef(false)
  const [plusOneFor, setPlusOneFor] = useState<Selection>(null)
  const [editFoul, setEditFoul] = useState<string | null>(null)
  const [listFor, setListFor] = useState<Selection>(null)
  const [listEvent, setListEvent] = useState<string | null>(null)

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

  /** Players that can be tapped for a play. */
  const activeIds = (side: Side) => (side === 'away' && simple ? game.away.map(p => p.id) : onCourtIds(game, side))
  const latest = [...events].sort((a, b) => b.createdAt - a.createdAt).slice(0, LATEST)
  const ftPending = pendingFt(events)
  const shooterOnCourt = !!ftPending?.playerId
    && (ftPending.playerId === TEAM_PLAYER_ID || activeIds(ftPending.side).includes(ftPending.playerId))
  // While free throws are pending the (visible) shooter is always the selected player.
  const selected: Selection = ftPending
    ? (shooterOnCourt ? { side: ftPending.side, playerId: ftPending.playerId! }
      : picked?.side === ftPending.side ? picked : null)
    : picked
  const follow = ftPending || picked || subIn ? null : followUp(events, game.currentPeriod)
  const offer = !follow || skipped === follow.eventId ? {}
    : { home: follow.offer.home, away: simple ? undefined : follow.offer.away }
  const offered = offer.home ?? offer.away

  function select(side: Side, playerId: string, foul = false) {
    lastQuick.current.key = ''
    if (subIn) {
      setSubIn(null)
      if (subIn.side === side && game && playerId !== TEAM_PLAYER_ID) {
        void guarded(() => substitute(game.id, side, subIn.playerId, playerId))
        return
      }
    }
    if (ftPending) {
      // Only the shooting side matters; the shooter is fixed once a throw was entered.
      if (ftPending.side === side && ftPending.playerId !== playerId && (ftPending.count === 0 || !shooterOnCourt)) {
        setSelected({ side, playerId }) // immediate, so a quick FT tap is not lost
        void guarded(() => setFtShooter(ftPending.foulId, playerId))
      }
      return
    }
    setSelected(s => (s && s.side === side && s.playerId === playerId && !!s.foul === foul ? null : { side, playerId, foul }))
  }

  /** Bench tap: start a substitution, cancel it, or fill a free court spot directly. */
  function benchTap(side: Side, playerId: string) {
    if (!game) return
    if (subIn?.side === side && subIn.playerId === playerId) { setSubIn(null); return }
    if (onCourtIds(game, side).length < 5) {
      setSubIn(null)
      void guarded(() => substitute(game.id, side, playerId, null))
      return
    }
    setSelected(null)
    setSubIn({ side, playerId })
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

  async function record(side: Side, playerId: string, type: EventType) {
    await guarded(async () => { await recordEvent(gameId, side, playerId, type) }, '記録できませんでした。もう一度押してください')
  }

  async function play(type: EventType) {
    if (type === 'FT_MADE' || type === 'FT_MISS') return freeThrow(type)
    if (!selected) return
    setSelected(null)
    await record(selected.side, selected.playerId, type)
  }

  /** One-tap play: the button already names the player. */
  function quick(side: Side, playerId: string, type: EventType) {
    const key = `${side}:${playerId}:${type}`
    const at = Date.now()
    if (lastQuick.current.key === key && at - lastQuick.current.at < DOUBLE_TAP_MS) return
    lastQuick.current = { key, at }
    setSelected(null)
    setSubIn(null)
    void record(side, playerId, type)
  }

  function foulButton({ type, ...b }: (typeof FOUL_BUTTONS)[number]) {
    if (!selected) return
    setSelected(null)
    if (type === null) setFoulBy(selected)
    else void recordFoul(selected, type, 'ftMax' in b ? b.ftMax : undefined)
  }

  function switchAwayInput(next: boolean) {
    localStorage.setItem(AWAY_INPUT_KEY, next ? 'simple' : 'detail')
    setSimple(next)
    setSelected(null)
    setSubIn(null)
  }

  async function freeThrow(type: 'FT_MADE' | 'FT_MISS') {
    if (!game || !ftPending || !selected || ftBusy.current) return
    const { playerId } = selected
    ftBusy.current = true
    await guarded(async () => { await recordFreeThrow(game.id, ftPending.foulId, playerId, type) },
      '記録できませんでした。もう一度押してください')
    setSelected(null)
    ftBusy.current = false
  }

  async function recordFoul(by: NonNullable<Selection>, foulType: FoulType, ftMax?: number) {
    if (!game) return
    setFoulBy(null)
    const max = ftMax ?? ftAward(foulType, teamFouls(events ?? [], by.side, game.currentPeriod))
    await guarded(async () => { await recordEvent(game.id, by.side, by.playerId, 'PF', { foulType, ftMax: max }) },
      '記録できませんでした。もう一度押してください')
  }

  async function addAndOne(shooter: NonNullable<Selection>, foulerId: string) {
    if (!game) return
    setPlusOneFor(null)
    await guarded(async () => {
      await recordEvent(game.id, other(shooter.side), foulerId, 'PF',
        { foulType: 'shooting', andOne: true, ftMax: 1, fouledPlayerId: shooter.playerId })
    }, '記録できませんでした。もう一度押してください')
  }

  function describe(g: Game, e: HistoryEntry): string {
    if (e.kind === 'sub') return '交代'
    if (e.kind === 'timeout') return 'タイムアウト'
    if (e.kind === 'ftEnd') return 'FT終了'
    const ev = e.evAfter[0] ?? e.evBefore[0]
    const suffix = e.kind === 'edit' ? 'の修正' : e.kind === 'delete' ? 'の削除' : ''
    return `${playerLabel(g, ev.side, ev.playerId)} ${playLabel(ev.type)}${suffix}`
  }

  async function step(run: typeof undoLast, title: string) {
    if (!game) return
    lastQuick.current.key = ''
    setSelected(null)
    setSubIn(null)
    await guarded(async () => {
      const entry = await run(game.id)
      if (entry) showToast(`${title}: ${describe(game, entry)}`)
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

  /** Free throws wait for a shooter of this side to be tapped. */
  const wantsShooter = (side: Side) => ftPending?.side === side && !selected

  function openList(player: Selection, eventId: string | null = null) {
    setListFor(player)
    setListEvent(eventId)
    setDialog('events')
  }

  const circled = (n: number) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`)

  const teamNameOf = (side: Side) => (side === 'home' ? '自チーム' : '相手')

  const renderHead = (side: Side) => {
    const teamName = teamNameOf(side)
    const segs = timeoutSegments(game.periodCount)
    const curSeg = timeoutSegmentOf(game.currentPeriod)
    const fouls = teamFouls(events, side, game.currentPeriod)
    return (
      <>
        <div className="team-head">
          <h3>{side === 'home' ? '自チーム' : game.opponentName}</h3>
          <span className="team-fouls" aria-label={`${teamName} チームファウル ${fouls}`}>
            チームF
            {[1, 2, 3, 4].map(n => <i key={n} className={n <= fouls ? 'on' : ''} />)}
            {fouls >= 4 && <em>次からFT</em>}
          </span>
          <strong className="team-score">{box.final[side]}</strong>
        </div>
        <div className="timeouts">
          <span>T.O</span>
          {segs.map((seg, si) => (
            <span key={si} className="to-seg" title={seg.label}>
              {Array.from({ length: seg.max }, (_, i) => {
                const used = (game.timeouts?.[side][si] ?? 0) > i
                // Only the current half/OT can be edited; unused timeouts of past ones are lost.
                const struck = si < curSeg && !used
                return (
                  <button
                    key={i}
                    className={`to-box${used ? ' used' : ''}${struck ? ' struck' : ''}`}
                    disabled={si !== curSeg}
                    aria-label={`${teamName} ${seg.label} タイムアウト${i + 1}`}
                    aria-pressed={used}
                    onClick={() => void guarded(() => toggleTimeout(game.id, side, si, used))}
                  >
                    {used ? '×' : ''}
                  </button>
                )
              })}
            </span>
          ))}
        </div>
      </>
    )
  }

  /** Simple opponent input: everyone in one row each, scoring with a single tap. */
  const renderQuick = () => (
    <section className="team-col away quick">
      {renderHead('away')}
      <div className="court" role="group" aria-label="相手コート">
        {[...game.away, { id: TEAM_PLAYER_ID, number: '', name: '' }].map(p => {
          const unknown = p.id === TEAM_PLAYER_ID
          const label = playerLabel(game, 'away', p.id)
          const st = unknown ? box.away.teamRow : box.away.players.find(l => l.player.id === p.id)?.stats
          const on = selected?.side === 'away' && selected.playerId === p.id
          const marks = foulMarks(events, 'away', p.id)
          return (
            <div key={p.id} className="quick-row">
              <button className={`pbtn${on && !selected.foul ? ' selected' : ''}${wantsShooter('away') ? ' target' : ''}`}
                aria-label={`${label} PTS ${st?.pts ?? 0}`} aria-pressed={on && !selected.foul} onClick={() => select('away', p.id)}>
                <span className={unknown ? 'no unknown' : 'no'}>{unknown ? label : `#${p.number}`}</span>{' '}
                <span className="pts"><small>PTS</small> <b>{st?.pts ?? 0}</b></span>
              </button>
              {unknown ? <button className="qmarks add" onClick={() => void addAway()}>＋背番号</button> : <button className={`qmarks${isOut(st) ? ' foul-warn' : ''}`} aria-label={`プレーを修正: ${label}`}
                onClick={() => openList({ side: 'away', playerId: p.id })}>
                {isOut(st) && <b className="out">退場</b>}
                {marks.length === 0 ? '−' : marks.map(m => <span key={m.id}>{m.code}{m.ft > 0 && <sub>{m.ft}</sub>}</span>)}
              </button>}
              <button className={`q q-foul${on && selected.foul ? ' selected' : ''}`} disabled={!!ftPending}
                aria-label={`F ${label}`} aria-pressed={!!(on && selected.foul)} onClick={() => select('away', p.id, true)}>F</button>
              <button className="q q-score3" disabled={!!ftPending} aria-label={`＋3 ${label}`}
                onClick={() => quick('away', p.id, 'FG3_MADE')}>＋3</button>
              <button className="q q-score" disabled={!!ftPending} aria-label={`＋2 ${label}`}
                onClick={() => quick('away', p.id, 'FG2_MADE')}>＋2</button>
            </div>
          )
        })}
      </div>
    </section>
  )

  const renderCourt = (side: Side, players: GamePlayer[], lines: typeof box.home.players) => {
    const ids = onCourtIds(game, side)
    const play1 = offer[side]
    return (
      <section className={`team-col ${side}`}>
        {renderHead(side)}
        <div className="court" role="group" aria-label={`${teamNameOf(side)}コート`}>
          {ids.map(id => {
            const p = players.find(x => x.id === id)
            if (!p) return null
            const st = lines.find(l => l.player.id === p.id)?.stats
            const warn = isOut(st)
            const marks = foulMarks(events, side, p.id)
            const on = selected?.side === side && selected.playerId === p.id
            return (
              <div key={p.id} className="court-row">
                <button
                  className={`pbtn${on ? ' selected' : ''}${subIn?.side === side || wantsShooter(side) ? ' target' : ''}`}
                  aria-pressed={on}
                  onClick={() => select(side, p.id)}
                >
                  <span className="no">{`#${p.number}`}</span>{' '}
                  <span className="who">
                    {p.name && <span className="pname">{p.name}</span>}{' '}
                    {st && (
                      <small className="shoot-pct">
                        <span>{`2P ${shot(st.fg2m, st.fg2a)}`}</span>{' '}<span>{`3P ${shot(st.fg3m, st.fg3a)}`}</span>
                      </small>
                    )}
                  </span>{' '}
                  <span className="pts"><small>PTS</small> <b>{st?.pts ?? 0}</b>{warn && <b className="out">退場</b>}</span>
                </button>
                {play1 && p.id !== follow?.exceptId ? (
                  <button className={`chip chip-${play1}`} aria-label={`＋${play1} #${p.number} ${p.name}`.trim()}
                    onClick={() => quick(side, p.id, play1)}>
                    {`＋${play1}`}
                    {marks.length > 0 && <small>{`ファウル ${marks.map(m => m.code).join(' ')}`}</small>}
                  </button>
                ) : <span
                  className={`foul-boxes${warn ? ' foul-warn' : ''}`}
                  aria-label={`#${p.number} ファウル ${marks.map(m => `${m.code}${m.ft || ''}`).join(' ')}`.trim()}
                >
                  {Array.from({ length: Math.max(5, marks.length) }, (_, i) => {
                    const m = marks[i]
                    return (
                      m ? (
                        <button key={i} className={`fbox f-${m.type}`} aria-label={`#${p.number} ファウル${i + 1}を修正`}
                          onClick={() => setEditFoul(m.id)}>
                          {m.code}{m.ft > 0 && <sub>{m.ft}</sub>}
                        </button>
                      ) : <span key={i} className="fbox" aria-hidden="true" />
                    )
                  })}
                </span>}
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  const renderBench = (side: Side, players: GamePlayer[], lines: typeof box.home.players) => {
    const ids = onCourtIds(game, side)
    const teamOn = selected?.side === side && selected.playerId === TEAM_PLAYER_ID
    return (
      <div className={`bench ${side}`} role="group" aria-label={`${side === 'home' ? '自チーム' : '相手'}ベンチ`}>
        <span className="bench-label">ベンチ</span>
        {players.filter(p => !ids.includes(p.id)).map(p => {
          const st = lines.find(l => l.player.id === p.id)?.stats
          const pf = st?.pf ?? 0
          const out = isOut(st)
          const on = subIn?.side === side && subIn.playerId === p.id
          return (
            <button key={p.id} className={`bbtn${on ? ' selected' : ''}${out ? ' foul-warn' : ''}`} aria-pressed={on}
              onClick={() => benchTap(side, p.id)}>
              <b>{`#${p.number}`}</b>{p.name && ` ${p.name}`}
              {pf > 0 && <span className="bench-pf">{` ${circled(pf)}`}</span>}
              {out && <b className="out">退場</b>}
            </button>
          )
        })}
        <button className={`bbtn team${teamOn ? ' selected' : ''}`} aria-pressed={teamOn}
          onClick={() => select(side, TEAM_PLAYER_ID)}>
          {side === 'home' ? 'チーム' : '不明'}
        </button>
        {side === 'away' && <button className="bbtn secondary" onClick={addAway}>＋背番号</button>}
        {side === 'home' && <button className="bbtn secondary" onClick={() => setPicker(true)}>＋選手</button>}
      </div>
    )
  }

  return (
    <div className="live">
      <header className="live-top">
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
        <div className="undo-group">
          <button className="undo" onClick={() => void step(undoLast, '取り消し')}><span aria-hidden="true">↩ </span>取り消し</button>
          <button className="secondary" disabled={!game.redo?.length} onClick={() => void step(redoLast, 'やり直し')}>やり直し</button>
        </div>
        <button className="secondary" onClick={() => setDialog('minutes')}>MIN</button>
        <button className="secondary" onClick={() => openList(ftPending ? null : selected)}>プレー一覧</button>
        <button onClick={finish}>試合終了</button>
      </header>
      <div className="live-strip">
        <div className="latest" role="group" aria-label="直前のプレー">
          {latest.map(e => {
            const text = `${e.side === 'away' ? '相手 ' : ''}${playerLabel(game, e.side, e.playerId)} ${playLabel(e.type)}`
            return <button key={e.id} className={e.side} aria-label={`修正: ${text}`} onClick={() => openList(null, e.id)}>{text}</button>
          })}
          {latest.length === 0 && <span>記録したプレーがここに並びます（タップで修正）</span>}
        </div>
        <div className="away-input" role="group" aria-label="相手の入力">
          <span>相手の入力</span>
          <button aria-pressed={simple} onClick={() => switchAwayInput(true)}>かんたん</button>
          <button aria-pressed={!simple} onClick={() => switchAwayInput(false)}>くわしく</button>
        </div>
      </div>
      <div className="live-board">
        {renderCourt('home', game.home, box.home.players)}
        <div className="center">
          <table className="period-table" aria-label="クォーター別得点">
            <tbody>
              {box.periodScores.home.map((h, i) => (
                <tr key={i} className={i + 1 === game.currentPeriod ? 'current' : ''}>
                  <td>{h}</td><th scope="row">{periodLabel(i + 1)}</th><td>{box.periodScores.away[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ftPending ? (
            <div className="banner ft-banner">
              <span>{ftPending.playerId ? `FT待ち: ${playerLabel(game, ftPending.side, ftPending.playerId)}` : 'FT待ち'}</span>
              {!selected && <small>選手をタップ</small>}
              <span className="ft-count">{`${ftPending.count}/${ftPending.max}`}</span>
              <button className="ft-end" onClick={() => { setSelected(null); void guarded(() => endFreeThrows(ftPending.foulId)) }}>FT終了</button>
            </div>
          ) : subIn ? (
            <div className="banner sub-banner">
              <span>{`交代: ${playerLabel(game, subIn.side, subIn.playerId)} → ?`}</span>
              <button className="secondary" aria-label="交代を取り消し" onClick={() => setSubIn(null)}>×</button>
            </div>
          ) : selected ? (
            <div className="banner picked-banner">
              <span>{playerLabel(game, selected.side, selected.playerId)}</span>
              <small>{selected.foul ? 'ファウルの種類をタップ' : 'プレーをタップ'}</small>
            </div>
          ) : follow && (offered || follow.andOne) ? (
            <div className="banner follow-banner">
              {offered && <span>{`${OFFER_NAME[offered]}は？`}</span>}
              {follow.andOne && <button className="and-one" onClick={() => setPlusOneFor(follow.andOne)}>＋1（カウント）</button>}
              {offered && (
                <button className="secondary" aria-label={`${OFFER_NAME[offered]}なし`} onClick={() => setSkipped(follow.eventId)}>×</button>
              )}
            </div>
          ) : <div className="banner">選手をタップ</div>}
          <div className={`live-plays${ftPending ? ' ft-mode' : ''}`}>
            {PLAYS.filter(p => p.type !== 'PF').map(p => {
              const ft = p.type === 'FT_MADE' || p.type === 'FT_MISS'
              return (
                <button
                  key={p.type}
                  className={`playbtn ${playClass(p.type)}${ft ? ' ft-key' : ''}${ftPending && ft ? ' ft-pending' : ''}`}
                  // FT mode: only FT○/FT× while free throws are pending; FT only then.
                  disabled={ft ? !ftPending : !!ftPending || !!selected?.foul}
                  onClick={() => void play(p.type)}
                >
                  {p.label}
                </button>
              )
            })}
            {FOUL_BUTTONS.map(b => (
              <button key={b.label} className={`playbtn play-foul${selected?.foul ? ' foul-target' : ''}`}
                disabled={!!ftPending} onClick={() => foulButton(b)}>
                <small>ファウル</small>{' '}{b.label}
              </button>
            ))}
          </div>
        </div>
        {simple ? renderQuick() : renderCourt('away', game.away, box.away.players)}
        {renderBench('home', game.home, box.home.players)}
        {!simple && renderBench('away', game.away, box.away.players)}
      </div>
      {foulBy && (
        <FoulPanel
          onSelect={t => void recordFoul(foulBy, t)}
          onOffensive={() => void recordFoul(foulBy, 'personal', 0)}
          onClose={() => setFoulBy(null)}
        />
      )}
      {plusOneFor && (
        <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setPlusOneFor(null) }}>
          <div className="modal foul-panel" role="dialog" aria-label="ファウルした選手">
            <h2>ファウルした選手</h2>
            <div className="foul-types">
              {game[other(plusOneFor.side)].filter(p => activeIds(other(plusOneFor.side)).includes(p.id)).map(p => (
                <button key={p.id} className="pbtn" onClick={() => void addAndOne(plusOneFor, p.id)}>
                  {`#${p.number} ${p.name}`.trim()}
                </button>
              ))}
              <button className="secondary" onClick={() => void addAndOne(plusOneFor, TEAM_PLAYER_ID)}>不明</button>
            </div>
            <button className="secondary" onClick={() => setPlusOneFor(null)}>やめる</button>
          </div>
        </div>
      )}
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
      {dialog === 'events' && <EventList game={game as Game} player={listFor ?? undefined} eventId={listEvent ?? undefined} onClose={() => setDialog(null)} />}
      {editFoul && (() => {
        const ev = events.find(e => e.id === editFoul)
        if (!ev) return null
        const close = () => setEditFoul(null)
        return (
          <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) close() }}>
            <div className="modal foul-panel" role="dialog" aria-label="ファウルを修正">
              <h2>{`ファウルを修正: ${playerLabel(game, ev.side, ev.playerId)}`}</h2>
              <div className="foul-types">
                {foulChoices(ev).map(({ label, type, ftMax }) => (
                  <button key={label} className={`foul-type foul-${type}`}
                    aria-pressed={(ev.foulType ?? 'personal') === type && (ftMax === undefined || ev.ftMax === ftMax)}
                    onClick={() => { close(); void guarded(() => updateEvent(ev.id, { foulType: type, ...(ftMax ? { ftMax } : {}) })) }}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="row">
                <button className="danger" onClick={() => { close(); void guarded(() => deleteEvent(ev.id)) }}>
                  {deleteLabel(linkedFts(events, ev.id).length)}
                </button>
                <button className="secondary" onClick={close}>閉じる</button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
