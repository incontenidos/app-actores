/** Una línea de texto tal como sale del PDF (o de un .txt). */
export interface RawLine {
  text: string
  page: number
  /** Hay un espacio vertical grande antes de esta línea (cambio de párrafo). */
  gapBefore: boolean
}

export type BlockKind = 'dialogue' | 'direction' | 'heading'

/** Un bloque del guion: un parlamento, una acotación o un título (acto/escena). */
export interface ScriptBlock {
  id: number
  kind: BlockKind
  /** Solo para parlamentos. */
  character?: string
  text: string
  page: number
}

export interface Script {
  title: string
  blocks: ScriptBlock[]
}

export interface VoiceSettings {
  /** voiceURI de SpeechSynthesisVoice; vacío = voz por defecto del navegador. */
  voiceURI: string
  pitch: number
  rate: number
}

/** Voz neuronal (Piper): genera audio que sigue sonando con la pantalla bloqueada. */
export interface NeuralVoice {
  /** Clave de PIPER_VOICES. */
  voice: string
  pitch: number
  rate: number
}

/**
 * system: voces del navegador (instantáneas, se cortan al bloquear el teléfono).
 * neural: voces Piper descargadas; se prepara el audio de la escena y suena bloqueado.
 */
export type VoiceEngine = 'system' | 'neural'

/** Qué parte del guion se prepara como audio. */
export type AudioRange = 'scene' | 'act' | 'all'

/** Qué hace la app cuando le toca hablar al personaje del actor. */
export type MyLineMode = 'wait' | 'silence' | 'read'

export interface Settings {
  voices: Record<string, VoiceSettings>
  narrator: VoiceSettings
  readDirections: boolean
  /** Leer las acotaciones que van entre paréntesis dentro de un parlamento. */
  readInlineDirections: boolean
  myCharacter: string
  myLineMode: MyLineMode
  hideMyLines: boolean
  globalRate: number
  engine: VoiceEngine
  neuralVoices: Record<string, NeuralVoice>
  neuralNarrator: NeuralVoice
  audioRange: AudioRange
}
