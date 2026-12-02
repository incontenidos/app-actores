/** Utilidades de audio: remuestreo, silencios y armado de un WAV. */

export const SAMPLE_RATE = 22050

/**
 * Remuestrea a SAMPLE_RATE. Con `pitch` distinto de 1 sube o baja el tono
 * (y acorta o alarga el audio en la misma proporción).
 */
export function resample(input: Float32Array, fromRate: number, pitch = 1): Float32Array {
  const step = (fromRate / SAMPLE_RATE) * pitch
  if (Math.abs(step - 1) < 1e-6) return input
  const length = Math.floor(input.length / step)
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const pos = i * step
    const j = Math.floor(pos)
    const frac = pos - j
    const a = input[j] ?? 0
    const b = input[j + 1] ?? a
    out[i] = a + (b - a) * frac
  }
  return out
}

export function silence(ms: number): Float32Array {
  return new Float32Array(Math.round((ms / 1000) * SAMPLE_RATE))
}

/** Convierte a 16 bits (la mitad de memoria que Float32 para guardar escenas largas). */
export function toInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const v = Math.max(-1, Math.min(1, input[i]))
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff
  }
  return out
}

/** WAV mono de 16 bits a SAMPLE_RATE. */
export function encodeWav(parts: Int16Array[]): Blob {
  const length = parts.reduce((n, p) => n + p.length, 0)
  const header = new DataView(new ArrayBuffer(44))
  const text = (offset: number, s: string) => [...s].forEach((c, i) => header.setUint8(offset + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  header.setUint32(4, 36 + length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, 1, true) // mono
  header.setUint32(24, SAMPLE_RATE, true)
  header.setUint32(28, SAMPLE_RATE * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  text(36, 'data')
  header.setUint32(40, length * 2, true)
  return new Blob([header.buffer, ...(parts as BlobPart[])], { type: 'audio/wav' })
}

/** Un audio mudo cortito, para "destrabar" el reproductor dentro de un toque (iPhone lo exige). */
let silentUrl: string | null = null
export function silentWavUrl(): string {
  silentUrl ??= URL.createObjectURL(encodeWav([new Int16Array(SAMPLE_RATE / 10)]))
  return silentUrl
}
