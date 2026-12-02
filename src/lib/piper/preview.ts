import { encodeWav, silentWavUrl, toInt16 } from '../audio'
import type { NeuralVoice } from '../types'
import { synthesize } from './client'

let player: HTMLAudioElement | null = null
let lastUrl: string | null = null

/** Escuchar una voz neuronal de muestra. Se llama dentro de un toque (iPhone lo exige). */
export async function previewNeural(text: string, voice: NeuralVoice): Promise<void> {
  player ??= new Audio()
  const a = player
  a.src = silentWavUrl()
  a.play().catch(() => {})
  const pcm = await synthesize(text, voice)
  if (lastUrl) URL.revokeObjectURL(lastUrl)
  lastUrl = URL.createObjectURL(encodeWav([toInt16(pcm)]))
  a.src = lastUrl
  await a.play()
}

export function stopPreview() {
  player?.pause()
}
