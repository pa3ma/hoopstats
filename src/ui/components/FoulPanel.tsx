import { useState } from 'react'
import { FOUL_TYPES, FOUL_TYPE_LABELS } from '../../domain/types'
import type { FoulType, GamePlayer } from '../../domain/types'

interface Props {
  opponents: GamePlayer[]
  onSelect: (type: FoulType, fouledPlayerId?: string) => void
  /** Personal foul by the attacking side: never awards free throws. */
  onOffensive: () => void
  onClose: () => void
}

/** Foul type picker. Closing without a choice is treated by the caller as a personal foul. */
export default function FoulPanel({ opponents, onSelect, onOffensive, onClose }: Props) {
  const [step, setStep] = useState<'type' | 'fouled'>('type')

  return (
    <div className="modal-backdrop" onClick={e => { if (e.target !== e.currentTarget) return; if (step === 'fouled') onSelect('shooting'); else onClose() }}>
      <div className="modal foul-panel" role="dialog" aria-label="ファウルの種類">
        {step === 'type' ? (
          <>
            <h2>ファウルの種類</h2>
            <div className="foul-types">
              {FOUL_TYPES.map(t => (
                <button
                  key={t}
                  className={`foul-type foul-${t}`}
                  onClick={() => (t === 'shooting' ? setStep('fouled') : onSelect(t))}
                >
                  {FOUL_TYPE_LABELS[t]}
                </button>
              ))}
              <button className="foul-type" onClick={onOffensive}>オフェンス（FTなし）</button>
            </div>
            <button className="secondary" onClick={onClose}>閉じる（パーソナル）</button>
          </>
        ) : (
          <>
            <h2>ファウルを受けた選手</h2>
            <div className="foul-types">
              {opponents.map(p => (
                <button key={p.id} className="pbtn" onClick={() => onSelect('shooting', p.id)}>
                  {`#${p.number} ${p.name}`.trim()}
                </button>
              ))}
              <button className="secondary" onClick={() => onSelect('shooting')}>指定しない</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
