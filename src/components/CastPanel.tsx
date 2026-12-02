import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { characterHue } from '../lib/colors'
import { MODELS, PIPER_VOICES, piperVoice } from '../lib/piper/catalog'
import { isModelDownloaded, onDownloadProgress, type DownloadProgress } from '../lib/piper/client'
import { previewNeural, stopPreview } from '../lib/piper/preview'
import { speak, stopSpeaking } from '../lib/speech'
import type { AudioRange, MyLineMode, NeuralVoice, Settings, VoiceSettings } from '../lib/types'
import { VoiceSelect } from './VoiceSelect'

interface Props {
  characters: { name: string; lines: number }[]
  settings: Settings
  voices: SpeechSynthesisVoice[]
  sampleLine: (character: string) => string
  onChange: (settings: Settings) => void
  onRename: (from: string, to: string) => void
}

const MODES: { value: MyLineMode; label: string; hint: string }[] = [
  { value: 'wait', label: 'Esperarme', hint: 'Se detiene en tus parlamentos hasta que toques "Continuar" (o la barra espaciadora).' },
  { value: 'silence', label: 'Dejar el silencio', hint: 'Deja un silencio del largo aproximado de tu parlamento.' },
  { value: 'read', label: 'Leerlos también', hint: 'Lee tus parlamentos como los demás (para escuchar la obra entera).' },
]

/** Selector de voz + botón de prueba + tono y velocidad. */
function VoiceControls<V extends { pitch: number; rate: number }>({
  value,
  select,
  onChange,
  onPreview,
  label,
}: {
  value: V
  select: ReactNode
  onChange: (v: V) => void
  onPreview: () => void
  label: string
}) {
  return (
    <div className="voice-controls">
      <div className="row">
        {select}
        <button className="icon" title="Probar voz" aria-label={`Probar voz de ${label}`} onClick={onPreview}>
          🔊
        </button>
      </div>
      <div className="row sliders">
        <label>
          Tono
          <input
            type="range"
            min={0.5}
            max={1.6}
            step={0.05}
            value={value.pitch}
            onChange={(e) => onChange({ ...value, pitch: Number(e.target.value) })}
          />
        </label>
        <label>
          Velocidad
          <input
            type="range"
            min={0.6}
            max={1.6}
            step={0.05}
            value={value.rate}
            onChange={(e) => onChange({ ...value, rate: Number(e.target.value) })}
          />
        </label>
      </div>
    </div>
  )
}

function NeuralSelect({
  value,
  downloaded,
  onChange,
  label,
}: {
  value: string
  downloaded: Set<string>
  onChange: (voice: string) => void
  label: string
}) {
  return (
    <select aria-label={`Voz de ${label}`} value={value} onChange={(e) => onChange(e.target.value)}>
      {PIPER_VOICES.map((v) => (
        <option key={v.key} value={v.key}>
          {v.label} · {downloaded.has(v.model) ? '✓ descargada' : `${MODELS[v.model].sizeMB} MB`}
        </option>
      ))}
    </select>
  )
}

const RANGES: { value: AudioRange; label: string }[] = [
  { value: 'scene', label: 'La escena' },
  { value: 'act', label: 'El acto' },
  { value: 'all', label: 'Toda la obra' },
]

/** Qué modelos de voz ya están en el dispositivo, y la descarga en curso. */
function useModelDownloads(active: boolean) {
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const refresh = useCallback(async () => {
    const found = new Set<string>()
    for (const id of Object.keys(MODELS)) if (await isModelDownloaded(id).catch(() => false)) found.add(id)
    setDownloaded(found)
  }, [])
  useEffect(() => {
    if (!active) return
    // Consulta la caché del worker (sistema externo).
    // oxlint-disable-next-line react/set-state-in-effect
    void refresh()
    return onDownloadProgress((p) => {
      if (p.total && p.loaded >= p.total) {
        setProgress(null)
        setTimeout(() => void refresh(), 500)
      } else setProgress(p)
    })
  }, [active, refresh])
  return { downloaded, progress }
}

export function CastPanel({ characters, settings, voices, sampleLine, onChange, onRename }: Props) {
  const [showAll, setShowAll] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newName, setNewName] = useState('')

  const [previewError, setPreviewError] = useState<string | null>(null)
  const neural = settings.engine === 'neural'
  const { downloaded, progress } = useModelDownloads(neural)

  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch })
  const preview = (text: string, v: VoiceSettings) => {
    stopSpeaking()
    void speak(text, v, voices, settings.globalRate)
  }
  const previewN = (text: string, v: NeuralVoice) => {
    stopPreview()
    setPreviewError(null)
    previewNeural(text, { ...v, rate: v.rate * settings.globalRate }).catch((e) => {
      console.error(e)
      setPreviewError('No se pudo descargar o generar la voz. Revisá la conexión.')
    })
  }
  const neuralSelect = (label: string, value: NeuralVoice, onPick: (v: NeuralVoice) => void) => (
    <NeuralSelect label={label} value={value.voice} downloaded={downloaded} onChange={(voice) => onPick({ ...value, voice })} />
  )
  const systemSelect = (label: string, value: VoiceSettings, onPick: (v: VoiceSettings) => void) => (
    <VoiceSelect
      label={`Voz de ${label}`}
      value={value.voiceURI}
      voices={voices}
      showAll={showAll}
      onChange={(voiceURI) => onPick({ ...value, voiceURI })}
    />
  )

  return (
    <div className="cast">
      <section>
        <h3>Ensayo</h3>
        <label className="field">
          Mi personaje
          <select value={settings.myCharacter} onChange={(e) => set({ myCharacter: e.target.value })}>
            <option value="">— Ninguno (escuchar la obra) —</option>
            {characters.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {settings.myCharacter && (
          <>
            <fieldset className="modes">
              <legend>En mis parlamentos…</legend>
              {MODES.map((m) => (
                <label key={m.value} title={m.hint}>
                  <input
                    type="radio"
                    name="mode"
                    checked={settings.myLineMode === m.value}
                    onChange={() => set({ myLineMode: m.value })}
                  />
                  {m.label}
                </label>
              ))}
              <p className="muted small">{MODES.find((m) => m.value === settings.myLineMode)?.hint}</p>
            </fieldset>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.hideMyLines}
                onChange={(e) => set({ hideMyLines: e.target.checked })}
              />
              Ocultar mi texto (para memorizar)
            </label>
          </>
        )}
      </section>

      <section>
        <h3>Motor de voz</h3>
        <fieldset className="engines">
          <label>
            <input type="radio" name="engine" checked={!neural} onChange={() => set({ engine: 'system' })} />
            <span>
              <strong>Voces del teléfono</strong>
              <span className="muted small"> Arrancan al instante, pero se cortan si se bloquea la pantalla.</span>
            </span>
          </label>
          <label>
            <input type="radio" name="engine" checked={neural} onChange={() => set({ engine: 'neural' })} />
            <span>
              <strong>Voces neuronales · con pantalla bloqueada</strong>
              <span className="muted small">
                {' '}
                La app arma el audio de la escena y lo podés escuchar con el teléfono bloqueado, como un podcast,
                manejándolo desde la pantalla de bloqueo o los auriculares. Gratis: la primera vez descarga las voces
                (~110 MB, mejor con wifi) y quedan guardadas.
              </span>
            </span>
          </label>
        </fieldset>
        {neural && (
          <>
            <label className="field">
              Preparar de a…
              <select value={settings.audioRange} onChange={(e) => set({ audioRange: e.target.value as AudioRange })}>
                {RANGES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            {progress && (
              <p className="small">
                Descargando la voz {piperVoice(progress.model).label.split(' (')[0]}…{' '}
                {Math.round(progress.loaded / 1e6)}
                {progress.total ? ` de ${Math.round(progress.total / 1e6)}` : ''} MB
              </p>
            )}
            {previewError && <p className="error small">{previewError}</p>}
          </>
        )}
      </section>

      <section>
        <h3>Reparto y voces</h3>
        {!neural && voices.length === 0 && (
          <p className="warning small">
            Este navegador no ofrece voces. Probá con Chrome, Edge o Safari (en Android, instalá "Servicios de voz de
            Google").
          </p>
        )}
        {!neural && (
          <label className="check small">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            Mostrar voces de otros idiomas
          </label>
        )}
        <ul className="characters">
          {characters.map((c) => {
            const v = settings.voices[c.name] ?? { voiceURI: '', pitch: 1, rate: 1 }
            const nv = settings.neuralVoices[c.name] ?? { voice: PIPER_VOICES[0].key, pitch: 1, rate: 1 }
            const setN = (x: NeuralVoice) => set({ neuralVoices: { ...settings.neuralVoices, [c.name]: x } })
            const setS = (x: VoiceSettings) => set({ voices: { ...settings.voices, [c.name]: x } })
            const mine = c.name === settings.myCharacter
            return (
              <li key={c.name} style={{ '--hue': characterHue(c.name) } as CSSProperties}>
                <div className="character-head">
                  <span className="dot" />
                  {renaming === c.name ? (
                    <form
                      className="rename"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (newName.trim()) onRename(c.name, newName)
                        setRenaming(null)
                      }}
                    >
                      <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
                      <button type="submit">OK</button>
                    </form>
                  ) : (
                    <button
                      className="link name"
                      title="Renombrar (si ponés el nombre de otro personaje, se unen)"
                      onClick={() => {
                        setRenaming(c.name)
                        setNewName(c.name)
                      }}
                    >
                      {c.name}
                    </button>
                  )}
                  <span className="muted small">
                    {c.lines} {c.lines === 1 ? 'parlamento' : 'parlamentos'}
                    {mine && ' · vos'}
                  </span>
                </div>
                {neural ? (
                  <VoiceControls
                    label={c.name}
                    value={nv}
                    select={neuralSelect(c.name, nv, setN)}
                    onChange={setN}
                    onPreview={() => previewN(sampleLine(c.name), nv)}
                  />
                ) : (
                  <VoiceControls
                    label={c.name}
                    value={v}
                    select={systemSelect(c.name, v, setS)}
                    onChange={setS}
                    onPreview={() => preview(sampleLine(c.name), v)}
                  />
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section>
        <h3>Didascalias</h3>
        <p className="muted small">
          Lo que está en <em>cursiva</em> o (entre paréntesis) es una didascalia: se ve en el guion, pero los
          personajes no lo dicen.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.readDirections}
            onChange={(e) => set({ readDirections: e.target.checked })}
          />
          Que un narrador lea las didascalias entre parlamentos y los títulos
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.readInlineDirections}
            onChange={(e) => set({ readInlineDirections: e.target.checked })}
          />
          Que el narrador lea también las didascalias dentro de los parlamentos
        </label>
        {(settings.readDirections || settings.readInlineDirections) &&
          (neural ? (
            <VoiceControls
              label="narrador"
              value={settings.neuralNarrator}
              select={neuralSelect('narrador', settings.neuralNarrator, (neuralNarrator) => set({ neuralNarrator }))}
              onChange={(neuralNarrator) => set({ neuralNarrator })}
              onPreview={() => previewN('Se abre el telón. Una sala humilde.', settings.neuralNarrator)}
            />
          ) : (
            <VoiceControls
              label="narrador"
              value={settings.narrator}
              select={systemSelect('narrador', settings.narrator, (narrator) => set({ narrator }))}
              onChange={(narrator) => set({ narrator })}
              onPreview={() => preview('Se abre el telón. Una sala humilde.', settings.narrator)}
            />
          ))}
      </section>
    </div>
  )
}
