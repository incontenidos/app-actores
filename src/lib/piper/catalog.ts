/**
 * Voces neuronales Piper en castellano (https://github.com/rhasspy/piper), gratuitas y de código abierto.
 * Se descargan una sola vez desde Hugging Face y quedan guardadas en el dispositivo.
 * Generan archivos de audio, así que siguen sonando con la pantalla bloqueada.
 */

export const PIPER_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/'

export interface PiperModel {
  id: string
  path: string
  sizeMB: number
  /** Para modelos con varias voces: nombre → número de hablante. */
  speakers?: Record<string, number>
}

export const MODELS: Record<string, PiperModel> = {
  'es_ES-sharvard-medium': {
    id: 'es_ES-sharvard-medium',
    path: 'es/es_ES/sharvard/medium/es_ES-sharvard-medium.onnx',
    sizeMB: 77,
    speakers: { M: 0, F: 1 },
  },
  'es_AR-daniela-high': { id: 'es_AR-daniela-high', path: 'es/es_AR/daniela/high/es_AR-daniela-high.onnx', sizeMB: 114 },
  'es_MX-claude-high': { id: 'es_MX-claude-high', path: 'es/es_MX/claude/high/es_MX-claude-high.onnx', sizeMB: 63 },
  'es_MX-ald-medium': { id: 'es_MX-ald-medium', path: 'es/es_MX/ald/medium/es_MX-ald-medium.onnx', sizeMB: 63 },
  'es_ES-davefx-medium': { id: 'es_ES-davefx-medium', path: 'es/es_ES/davefx/medium/es_ES-davefx-medium.onnx', sizeMB: 63 },
  'es_ES-mls_9972-low': { id: 'es_ES-mls_9972-low', path: 'es/es_ES/mls_9972/low/es_ES-mls_9972-low.onnx', sizeMB: 63 },
  'es_ES-mls_10246-low': { id: 'es_ES-mls_10246-low', path: 'es/es_ES/mls_10246/low/es_ES-mls_10246-low.onnx', sizeMB: 63 },
  'es_ES-carlfm-x_low': { id: 'es_ES-carlfm-x_low', path: 'es/es_ES/carlfm/x_low/es_ES-carlfm-x_low.onnx', sizeMB: 28 },
  'es_MX-ald-x_low': { id: 'es_MX-ald-x_low', path: 'es/es_MX/ald/x_low/es_MX-ald-x_low.onnx', sizeMB: 21 },
}

/** Una voz elegible: un modelo y, si tiene varias, cuál de sus voces. */
export interface PiperVoice {
  key: string
  label: string
  model: string
  speaker?: number
}

export const PIPER_VOICES: PiperVoice[] = [
  { key: 'es_ES-sharvard-medium#F', label: 'Sharvard, voz femenina (España)', model: 'es_ES-sharvard-medium', speaker: 1 },
  { key: 'es_ES-sharvard-medium#M', label: 'Sharvard, voz masculina (España)', model: 'es_ES-sharvard-medium', speaker: 0 },
  { key: 'es_AR-daniela-high', label: 'Daniela (Argentina)', model: 'es_AR-daniela-high' },
  { key: 'es_MX-claude-high', label: 'Claude (México)', model: 'es_MX-claude-high' },
  { key: 'es_MX-ald-medium', label: 'Ald (México)', model: 'es_MX-ald-medium' },
  { key: 'es_ES-davefx-medium', label: 'Davefx (España)', model: 'es_ES-davefx-medium' },
  { key: 'es_ES-mls_9972-low', label: 'MLS 9972 (España)', model: 'es_ES-mls_9972-low' },
  { key: 'es_ES-mls_10246-low', label: 'MLS 10246 (España)', model: 'es_ES-mls_10246-low' },
  { key: 'es_ES-carlfm-x_low', label: 'Carlfm (España, liviana)', model: 'es_ES-carlfm-x_low' },
  { key: 'es_MX-ald-x_low', label: 'Ald (México, liviana)', model: 'es_MX-ald-x_low' },
]

export const DEFAULT_PIPER_VOICE = PIPER_VOICES[0].key

export function piperVoice(key: string): PiperVoice {
  return PIPER_VOICES.find((v) => v.key === key) ?? PIPER_VOICES[0]
}
