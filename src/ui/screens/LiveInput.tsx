import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  db, recordEvent, recordFreeThrow, setFtShooter, endFreeThrows, undoLast, redoLast, updateEvent, deleteEvent,
  setPeriod, addAwayPlayer, addHomePlayer, removeLastPeriod, finishGame,
  substitute, toggleTimeout,
} from '../../db/db'
import { ftAward, foulMarks, isOut, linkedFts, onCourtIds, pendingFt, teamFouls, timeoutSegmentOf, timeoutSegments } from '../../domain/court'
import { computeBoxScore, periodLabel } from '../../domain/stats'
import { FOUL_TYPES, FOUL_TYPE_LABELS, TEAM_PLAYER_ID } from '../../domain/types'
import type { EventExtra, FoulType, Game, GamePlayer, HistoryEntry, Side } from '../../domain/types'
import { navigate } from '../../App'
import MinutesDialog from '../components/MinutesDialog'
import EventList, { PLAYS, deleteLabel, playLabel, playerLabel } from '../components/EventList'
import FoulPanel from '../components/FoulPanel'

type Selection = { side: Side; playerId: string } | null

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
  const [andOne, setAndOne] = useState<Selection>(null)
  const andOneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [subIn, setSubIn] = useState<Selection>(null)
  // Blocks a second free throw while the first is being written (double tap).
  const ftBusy = useRef(false)
  const [plusOneFor, setPlusOneFor] = useState<Selection>(null)
  const [editFoul, setEditFoul] = useState<string | null>(null)
  const [listFor, setListFor] = useState<Selection>(null)

  useEffect(() => () => {
    clearTimeout(timer.current)
    clearTimeout(errorTimer.current)
    clearTimeout(andOneTimer.current)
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

  const ftPending = pendingFt(events)
  const shooterOnCourt = !!ftPending?.playerId
    && (ftPending.playerId === TEAM_PLAYER_ID || onCourtIds(game, ftPending.side).includes(ftPending.playerId))
  // While free throws are pending the (visible) shooter is always the selected player.
  const selected: Selection = ftPending
    ? (shooterOnCourt ? { side: ftPending.side, playerId: ftPending.playerId! }
      : picked?.side === ftPending.side ? picked : null)
    : picked

  function select(side: Side, playerId: string) {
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
    setSelected(s => (s && s.side === side && s.playerId === playerId ? null : { side, playerId }))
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

  function showAndOne(sel: Selection) {
    clearTimeout(andOneTimer.current)
    setAndOne(sel)
    if (sel) andOneTimer.current = setTimeout(() => setAndOne(null), 4000)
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
    if (type === 'FT_MADE' || type === 'FT_MISS') return freeThrow(type)
    if (!selected || !game) return
    const { side, playerId } = selected
    setSelected(null)
    if (type === 'PF') {
      setFoulBy({ side, playerId })
      return
    }
    showAndOne(null)
    await guarded(async () => {
      await recordEvent(game.id, side, playerId, type)
      showToast(`${playerLabel(game, side, playerId)} ${playLabel(type)}`)
      if (type === 'FG2_MADE' || type === 'FG3_MADE') showAndOne({ side, playerId })
    }, '記録できませんでした。もう一度押してください')
  }

  async function freeThrow(type: 'FT_MADE' | 'FT_MISS') {
    if (!game || !ftPending || !selected || ftBusy.current) return
    const { side, playerId } = selected
    ftBusy.current = true
    await guarded(async () => {
      if (await recordFreeThrow(game.id, ftPending.foulId, playerId, type)) {
        showToast(`${playerLabel(game, side, playerId)} ${playLabel(type)}`)
      }
    }, '記録できませんでした。もう一度押してください')
    setSelected(null)
    ftBusy.current = false
  }

  async function recordFoul(by: NonNullable<Selection>, foulType: FoulType, fouledPlayerId?: string, offensive = false) {
    if (!game) return
    setFoulBy(null)
    showAndOne(null)
    const ftMax = offensive ? 0 : ftAward(foulType, teamFouls(events ?? [], by.side, game.currentPeriod))
    const extra: EventExtra = { foulType, ftMax, ...(fouledPlayerId ? { fouledPlayerId } : {}) }
    await guarded(async () => {
      await recordEvent(game.id, by.side, by.playerId, 'PF', extra)
      showToast(`${playerLabel(game, by.side, by.playerId)} PF`)
    }, '記録できませんでした。もう一度押してください')
  }

  async function addAndOne(shooter: NonNullable<Selection>, foulerId: string) {
    if (!game) return
    setPlusOneFor(null)
    showAndOne(null)
    await guarded(async () => {
      await recordEvent(game.id, other(shooter.side), foulerId, 'PF',
        { foulType: 'shooting', andOne: true, ftMax: 1, fouledPlayerId: shooter.playerId })
      showToast(`${playerLabel(game, shooter.side, shooter.playerId)} カウント`)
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
    showAndOne(null)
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

  const circled = (n: number) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x245f + n) : `(${n})`)

  const renderCourt = (side: Side, players: GamePlayer[], lines: typeof box.home.players) => {
    const ids = onCourtIds(game, side)
    const teamName = side === 'home' ? '自チーム' : '相手'
    const segs = timeoutSegments(game.periodCount)
    const curSeg = timeoutSegmentOf(game.currentPeriod)
    return (
      <section className={`team-col ${side}`}>
        <div className="team-head">
          <h3>{side === 'home' ? '自チーム' : game.opponentName}</h3>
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
        <div className="court" role="group" aria-label={`${teamName}コート`}>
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
                  className={`pbtn${on ? ' selected' : ''}${subIn?.side === side ? ' sub-target' : ''}`}
                  aria-pressed={on}
                  onClick={() => select(side, p.id)}
                >
                  <span className="pname">{`#${p.number} ${p.name}`.trim()}</span>
                  <small>{`PTS ${st?.pts ?? 0}`}{warn && <b className="out">退場</b>}</small>
                  {st && (
                    <small className="shoot-pct">
                      {`2P ${shot(st.fg2m, st.fg2a)} · 3P ${shot(st.fg3m, st.fg3a)}`}
                    </small>
                  )}
                </button>
                <span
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
                </span>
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
              {`#${p.number} ${p.name}`.trim()}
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
        <button className="secondary" onClick={() => void step(undoLast, '取り消し')}>取り消し</button>
        <button className="secondary" onClick={() => setDialog('minutes')}>MIN</button>
        <button className="secondary" disabled={!game.redo?.length} onClick={() => void step(redoLast, 'やり直し')}>やり直し</button>
        <button className="secondary" onClick={() => { setListFor(ftPending ? null : selected); setDialog('events') }}>プレー一覧</button>
        <button onClick={finish}>試合終了</button>
      </header>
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
          {subIn && (
            <div className="sub-banner">
              <span>{`交代: ${playerLabel(game, subIn.side, subIn.playerId)} → ?`}</span>
              <button className="secondary" aria-label="交代を取り消し" onClick={() => setSubIn(null)}>×</button>
            </div>
          )}
          {ftPending && (
            <div className="ft-banner">
              <span>{ftPending.playerId ? `FT待ち: ${playerLabel(game, ftPending.side, ftPending.playerId)}` : 'FT待ち'}</span>
              <span className="ft-count">{`${ftPending.count}/${ftPending.max}`}</span>
              <button className="ft-end" onClick={() => { setSelected(null); void guarded(() => endFreeThrows(ftPending.foulId)) }}>FT終了</button>
            </div>
          )}
          {andOne && <button className="and-one" onClick={() => { showAndOne(andOne); setPlusOneFor(andOne) }}>＋1（カウント）</button>}
          <div className={`live-plays${selected ? '' : ' idle'}`}>
            {PLAYS.map(p => (
              <button
                key={p.type}
                className={`playbtn ${playClass(p.type)}${ftPending && (p.type === 'FT_MADE' || p.type === 'FT_MISS') ? ' ft-pending' : ''}`}
                // FT mode: only FT○/FT× while free throws are pending; FT only then.
                disabled={(p.type === 'FT_MADE' || p.type === 'FT_MISS') ? !ftPending : !!ftPending}
                onClick={() => play(p.type)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {renderCourt('away', game.away, box.away.players)}
        {renderBench('home', game.home, box.home.players)}
        {renderBench('away', game.away, box.away.players)}
      </div>
      {foulBy && (
        <FoulPanel
          opponents={game[other(foulBy.side)]}
          onSelect={(t, fouled) => void recordFoul(foulBy, t, fouled)}
          onOffensive={() => void recordFoul(foulBy, 'personal', undefined, true)}
          onClose={() => void recordFoul(foulBy, 'personal')}
        />
      )}
      {plusOneFor && (
        <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) setPlusOneFor(null) }}>
          <div className="modal foul-panel" role="dialog" aria-label="ファウルした選手">
            <h2>ファウルした選手</h2>
            <div className="foul-types">
              {game[other(plusOneFor.side)].filter(p => onCourtIds(game, other(plusOneFor.side)).includes(p.id)).map(p => (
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
      {dialog === 'events' && <EventList game={game as Game} player={listFor ?? undefined} onClose={() => setDialog(null)} />}
      {editFoul && (() => {
        const ev = events.find(e => e.id === editFoul)
        if (!ev) return null
        const close = () => setEditFoul(null)
        return (
          <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) close() }}>
            <div className="modal foul-panel" role="dialog" aria-label="ファウルを修正">
              <h2>{`ファウルを修正: ${playerLabel(game, ev.side, ev.playerId)}`}</h2>
              <div className="foul-types">
                {FOUL_TYPES.map(t => (
                  <button key={t} className={`foul-type foul-${t}`} aria-pressed={(ev.foulType ?? 'personal') === t}
                    onClick={() => { close(); void guarded(() => updateEvent(ev.id, { foulType: t })) }}>
                    {FOUL_TYPE_LABELS[t]}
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
