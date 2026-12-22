import { FOUL_TYPE_LABELS } from '../../domain/types'
import type { FoulType } from '../../domain/types'

interface Props {
  onSelect: (type: FoulType) => void
  /** Personal foul by the attacking side: never awards free throws. */
  onOffensive: () => void
  onClose: () => void
}

/** The less common fouls; common ones have their own play buttons. Closing records nothing. */
export default function FoulPanel({ onSelect, onOffensive, onClose }: Props) {
  return (
    <div className="modal-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal foul-panel" role="dialog" aria-label="ファウルの種類">
        <h2>ファウルの種類</h2>
        <div className="foul-types">
          <button className="foul-type" onClick={onOffensive}>オフェンス（FTなし）</button>
          {(['technical', 'unsportsmanlike', 'disqualifying'] as const).map(t => (
            <button key={t} className={`foul-type foul-${t}`} onClick={() => onSelect(t)}>{FOUL_TYPE_LABELS[t]}</button>
          ))}
        </div>
        <button className="secondary" onClick={onClose}>やめる</button>
      </div>
    </div>
  )
}
