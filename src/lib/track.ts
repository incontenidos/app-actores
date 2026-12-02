import { encodeWav, SAMPLE_RATE, silence, toInt16 } from './audio'
import { plain, segments } from './marks'
import { stripInlineDirections } from './parser'
import { estimateSpeechMs } from './speech'
import type { AudioRange, NeuralVoice, Script, Settings } from './types'

/**
 * Una "pista": el audio de un tramo del guion en un solo archivo.
 * Un único archivo sigue sonando con la pantalla bloqueada y se maneja
 * desde los controles del teléfono o de los auriculares.
 */

/** Dónde empieza y termina cada bloque dentro del audio (en segundos). */
export interface TrackMark {
  block: number
  start: number
  end: number
  /** Parlamento del actor: en el audio hay un silencio para que lo diga. */
  mine: boolean
}

export interface Track {
  key: string
  from: number
  to: number
  url: string
  marks: TrackMark[]
  duration: number
}

const GAP_MS = 400

const PITCHES = [1, 1, 1.12, 0.9, 0.92, 1.1, 1.2, 0.84]

/** Voces neuronales por defecto: un solo modelo (dos voces) con distintos tonos, para descargar poco. */
export function assignNeuralVoices(
  characters: string[],
  existing: Record<string, NeuralVoice>,
): Record<string, NeuralVoice> {
  const result = { ...existing }
  let k = Object.keys(existing).length
  for (const name of characters) {
    if (result[name]) continue
    const voice = k % 2 === 0 ? 'es_ES-sharvard-medium#F' : 'es_ES-sharvard-medium#M'
    result[name] = { voice, pitch: PITCHES[k % PITCHES.length], rate: 1 }
    k++
  }
  return result
}

/** El tramo (escena, acto u obra) que contiene al bloque `index`. */
export function rangeAround(script: Script, index: number, range: AudioRange): { from: number; to: number } {
  const { blocks } = script
  if (range === 'all') return { from: 0, to: blocks.length }
  const isBoundary = (i: number) => {
    const b = blocks[i]
    if (b.kind !== 'heading') return false
    return range === 'act' ? /^(acto|jornada|parte)\b/i.test(plain(b.text)) : true
  }
  let from = Math.min(index, blocks.length - 1)
  while (from > 0 && !isBoundary(from)) from--
  // Títulos seguidos ("ACTO I" / "ESCENA 1") no cuentan como tramo: seguimos hasta tener texto.
  let to = Math.max(from + 1, index + 1)
  let hasContent = blocks.slice(from, to).some((b) => b.kind !== 'heading')
  while (to < blocks.length && (!isBoundary(to) || !hasContent)) {
    if (blocks[to].kind !== 'heading') hasContent = true
    to++
  }
  return { from, to }
}

/** Todo lo que cambia el audio de un tramo, para saber si se puede reutilizar. */
export function trackKey(script: Script, from: number, to: number, s: Settings): string {
  const relevant = {
    blocks: script.blocks.slice(from, to).map((b) => [b.kind, b.character, b.text]),
    voices: s.neuralVoices,
    narrator: s.neuralNarrator,
    readDirections: s.readDirections,
    readInlineDirections: s.readInlineDirections,
    my: s.myCharacter,
    mode: s.myLineMode,
    rate: s.globalRate,
  }
  // Hash corto (FNV-1a) del contenido.
  const text = JSON.stringify(relevant)
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${from}-${to}-${(h >>> 0).toString(36)}-${text.length}`
}

type Synth = (text: string, voice: NeuralVoice) => Promise<Float32Array>

const withRate = (v: NeuralVoice, rate: number): NeuralVoice => ({ ...v, rate: v.rate * rate })

/** Sintetiza el tramo [from, to) y lo arma en un WAV con las marcas de cada bloque. */
export async function buildTrack(
  script: Script,
  from: number,
  to: number,
  s: Settings,
  synth: Synth,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<Track | null> {
  const parts: Int16Array[] = []
  const marks: TrackMark[] = []
  let samples = 0
  const add = (pcm: Float32Array) => {
    parts.push(toInt16(pcm))
    samples += pcm.length
  }
  const fallback: NeuralVoice = { voice: 'es_ES-sharvard-medium#F', pitch: 1, rate: 1 }

  for (let i = from; i < to; i++) {
    if (isCancelled()) return null
    onProgress(i - from, to - from)
    const block = script.blocks[i]
    const start = samples / SAMPLE_RATE
    let mine = false
    const pieces: Float32Array[] = []

    if (block.kind !== 'dialogue') {
      if (s.readDirections) pieces.push(await synth(plain(block.text), withRate(s.neuralNarrator, s.globalRate)))
    } else {
      const said = stripInlineDirections(block.text)
      const voice = withRate(s.neuralVoices[block.character ?? ''] ?? fallback, s.globalRate)
      if (s.myCharacter && block.character === s.myCharacter && s.myLineMode !== 'read') {
        mine = true
        pieces.push(silence(estimateSpeechMs(said, s.globalRate)))
      } else if (s.readInlineDirections) {
        for (const seg of segments(block.text)) {
          const text = seg.direction ? seg.text.replace(/[()]/g, ' ') : seg.text
          if (!/[\p{L}\p{N}]/u.test(text)) continue
          pieces.push(await synth(text, seg.direction ? withRate(s.neuralNarrator, s.globalRate) : voice))
        }
      } else if (/[\p{L}\p{N}]/u.test(said)) {
        pieces.push(await synth(said, voice))
      }
    }

    if (pieces.length === 0) continue
    pieces.forEach(add)
    marks.push({ block: i, start, end: samples / SAMPLE_RATE, mine })
    add(silence(GAP_MS))
  }
  if (isCancelled()) return null
  onProgress(to - from, to - from)
  const blob = encodeWav(parts)
  return {
    key: trackKey(script, from, to, s),
    from,
    to,
    url: URL.createObjectURL(blob),
    marks,
    duration: samples / SAMPLE_RATE,
  }
}

/** La marca que suena en el segundo `time`. */
export function markAt(track: Track, time: number): TrackMark | undefined {
  let found: TrackMark | undefined
  for (const m of track.marks) {
    if (m.start <= time + 0.05) found = m
    else break
  }
  return found
}
