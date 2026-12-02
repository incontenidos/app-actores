import type { AudioStatus, Preparing } from '../hooks/useAudioPlayer'
import { piperVoice } from '../lib/piper/catalog'

interface Props {
  status: AudioStatus
  preparing: Preparing | null
  error: string | null
  /** Con voces neuronales: avisar que se puede bloquear la pantalla. */
  lockScreenReady: boolean
  current: number
  total: number
  rate: number
  onRate: (rate: number) => void
  onPlay: () => void
  onPause: () => void
  onResume: () => void
  onPrev: () => void
  onNext: () => void
}

export function PlayerBar({
  status,
  preparing,
  error,
  lockScreenReady,
  current,
  total,
  rate,
  onRate,
  onPlay,
  onPause,
  onResume,
  onPrev,
  onNext,
}: Props) {
  return (
    <div className="player">
      {(preparing || error || (lockScreenReady && (status === 'playing' || status === 'waiting'))) && (
        <div className="player-note small">
          {preparing ? (
            preparing.download ? (
              <>
                Descargando la voz {piperVoice(preparing.download.model).label.split(' (')[0]}…{' '}
                {Math.round(preparing.download.loaded / 1e6)}
                {preparing.download.total ? ` de ${Math.round(preparing.download.total / 1e6)}` : ''} MB (solo la
                primera vez)
              </>
            ) : (
              <>
                Preparando el audio… {preparing.done} de {preparing.total} bloques
                <progress max={preparing.total} value={preparing.done} />
              </>
            )
          ) : error ? (
            <span className="error">{error}</span>
          ) : status === 'waiting' ? (
            <>Tu turno. Para seguir: "Continuar", ▶ en la pantalla de bloqueo o el botón de los auriculares.</>
          ) : (
            <>🔒 Ya podés bloquear el teléfono: sigue sonando y se maneja desde la pantalla de bloqueo o los auriculares.</>
          )}
        </div>
      )}
      <div className="player-buttons">
        <button className="icon" onClick={onPrev} aria-label="Anterior" title="Anterior">
          ⏮
        </button>
        {status === 'idle' ? (
          <button className="primary round" onClick={onPlay} aria-label="Reproducir" title="Reproducir (espacio)">
            ▶
          </button>
        ) : (
          <button className="primary round" onClick={onPause} aria-label="Pausa" title="Pausa">
            ⏸
          </button>
        )}
        <button className="icon" onClick={onNext} aria-label="Siguiente" title="Siguiente">
          ⏭
        </button>
      </div>
      {status === 'waiting' && (
        <button className="continue" onClick={onResume} title="Barra espaciadora">
          Ya dije mi texto → Continuar
        </button>
      )}
      <div className="player-info">
        <span className="muted small">
          {Math.min(current + 1, total)} / {total}
        </span>
        <label className="small rate">
          Velocidad {rate.toFixed(2).replace(/\.?0+$/, '')}×
          <input type="range" min={0.6} max={1.8} step={0.05} value={rate} onChange={(e) => onRate(Number(e.target.value))} />
        </label>
      </div>
    </div>
  )
}
