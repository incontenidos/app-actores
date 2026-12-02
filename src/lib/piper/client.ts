import { resample, SAMPLE_RATE, silence } from '../audio'
import { splitForSpeech } from '../speech'
import { piperVoice } from './catalog'
import type { NeuralVoice } from '../types'
import type { WorkerRequest, WorkerResponse } from './protocol'


export interface DownloadProgress {
  model: string
  loaded: number
  total: number
}

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, { resolve: (v: WorkerResponse) => void; reject: (e: Error) => void }>()
const progressListeners = new Set<(p: DownloadProgress) => void>()

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data
      if (msg.type === 'progress') {
        progressListeners.forEach((l) => l(msg))
        return
      }
      const p = pending.get(msg.id)
      if (!p) return
      pending.delete(msg.id)
      if (msg.type === 'error') p.reject(new Error(msg.message))
      else p.resolve(msg)
    }
    worker.onerror = (e) => {
      const err = new Error(e.message || 'Falló el motor de voces')
      pending.forEach((p) => p.reject(err))
      pending.clear()
      worker = null
    }
  }
  return worker
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

function request(msg: WithoutId<WorkerRequest>): Promise<WorkerResponse> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ ...msg, id } as WorkerRequest)
  })
}

export function onDownloadProgress(listener: (p: DownloadProgress) => void): () => void {
  progressListeners.add(listener)
  return () => progressListeners.delete(listener)
}

/** ¿El modelo ya está descargado en este dispositivo? */
export async function isModelDownloaded(model: string): Promise<boolean> {
  const res = await request({ type: 'has', model })
  return res.type === 'has' && res.cached
}

// Lo ya sintetizado se reutiliza (al volver a escuchar o re-preparar una escena).
const memo = new Map<string, Promise<Float32Array>>()
const MEMO_MAX = 600

/**
 * Sintetiza un texto con una voz neuronal y lo devuelve a SAMPLE_RATE.
 * El tono se cambia remuestreando; para no acelerar el habla, se genera más lento en proporción.
 */
export function synthesize(text: string, v: NeuralVoice): Promise<Float32Array> {
  const key = `${v.voice}|${v.pitch}|${v.rate}|${text}`
  let p = memo.get(key)
  if (!p) {
    const voice = piperVoice(v.voice)
    p = (async () => {
      const parts: Float32Array[] = []
      for (const chunk of splitForSpeech(text, 300)) {
        const res = await request({
          type: 'synth',
          model: voice.model,
          speaker: voice.speaker,
          text: chunk,
          lengthScale: v.pitch / v.rate,
        })
        if (res.type !== 'result') continue
        if (parts.length) parts.push(silence(150))
        parts.push(resample(res.pcm, res.sampleRate, v.pitch))
      }
      const out = new Float32Array(parts.reduce((n, a) => n + a.length, 0))
      let offset = 0
      for (const a of parts) {
        out.set(a, offset)
        offset += a.length
      }
      return out
    })()
    p.catch(() => memo.delete(key))
    memo.set(key, p)
    if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value!)
  }
  return p
}

export { SAMPLE_RATE }
