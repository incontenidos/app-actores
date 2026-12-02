/// <reference lib="webworker" />
/**
 * Síntesis de voz Piper dentro de un Web Worker:
 * texto → fonemas (espeak-ng en WebAssembly) → audio (modelo ONNX con onnxruntime-web).
 */
import * as ort from 'onnxruntime-web/wasm'
import createPiperPhonemize from '@diffusionstudio/piper-wasm/build/piper_phonemize.js'
import phonemizeWasmUrl from '@diffusionstudio/piper-wasm/build/piper_phonemize.wasm?url'
import phonemizeDataUrl from '@diffusionstudio/piper-wasm/build/piper_phonemize.data?url'
// onnxruntime-web no exporta sus .wasm como subrutas del paquete: los tomamos por ruta de archivo.
import ortWasmUrl from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url'
import { MODELS, PIPER_BASE } from './catalog'
import type { WorkerRequest, WorkerResponse } from './protocol'

declare const self: DedicatedWorkerGlobalScope

// Sin aislamiento entre orígenes (GitHub Pages no lo permite) no hay hilos: usamos uno.
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm: new URL(ortWasmUrl, self.location.href).href }

const CACHE = 'piper-voices-v1'

interface ModelConfig {
  audio: { sample_rate: number }
  espeak: { voice: string }
  inference: { noise_scale: number; length_scale: number; noise_w: number }
  num_speakers: number
}

interface Loaded {
  session: ort.InferenceSession
  config: ModelConfig
}

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(msg, transfer)

/** Descarga (o toma de la caché del dispositivo) un archivo, informando el progreso. */
async function fetchCached(url: string, onProgress?: (loaded: number, total: number) => void): Promise<Response> {
  let cache: Cache | null = null
  try {
    cache = await caches.open(CACHE)
    const hit = await cache.match(url)
    if (hit) return hit
  } catch {
    // Sin Cache Storage (modo privado): se descarga cada vez.
  }
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`No se pudo descargar ${url} (${res.status})`)
  const total = Number(res.headers.get('Content-Length') ?? 0)
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    onProgress?.(loaded, total)
  }
  const body = new Blob(chunks as BlobPart[])
  const response = new Response(body, { headers: { 'Content-Type': res.headers.get('Content-Type') ?? '' } })
  try {
    await cache?.put(url, response.clone())
  } catch {
    // Sin espacio: la voz funciona igual, solo se vuelve a descargar la próxima vez.
  }
  return response
}

const loaded = new Map<string, Promise<Loaded>>()

function loadModel(modelId: string): Promise<Loaded> {
  let p = loaded.get(modelId)
  if (!p) {
    p = (async () => {
      const model = MODELS[modelId]
      if (!model) throw new Error(`Voz desconocida: ${modelId}`)
      const url = PIPER_BASE + model.path
      const config = (await (await fetchCached(url + '.json')).json()) as ModelConfig
      const bytes = await (
        await fetchCached(url, (done, total) =>
          // Si el servidor no informa el tamaño, usamos el del catálogo.
          post({ type: 'progress', model: modelId, loaded: done, total: total || model.sizeMB * 1e6 }),
        )
      ).arrayBuffer()
      const session = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] })
      return { session, config }
    })()
    p.catch(() => loaded.delete(modelId))
    loaded.set(modelId, p)
    // Cada modelo ocupa bastante memoria: guardamos como mucho tres cargados.
    if (loaded.size > 3) {
      const oldest = loaded.keys().next().value!
      const old = loaded.get(oldest)
      loaded.delete(oldest)
      void old?.then((m) => m.session.release()).catch(() => {})
    }
  }
  return p
}

// --- Fonemas -------------------------------------------------------------------------

type Phonemizer = { callMain: (args: string[]) => void }
let phonemizer: Promise<Phonemizer> | null = null
let printed: string[] = []

function getPhonemizer(): Promise<Phonemizer> {
  phonemizer ??= createPiperPhonemize({
    print: (line: string) => printed.push(line),
    printErr: (line: string) => console.warn('[piper]', line),
    locateFile: (file: string) => (file.endsWith('.wasm') ? phonemizeWasmUrl : file.endsWith('.data') ? phonemizeDataUrl : file),
  }) as Promise<Phonemizer>
  return phonemizer
}

async function phonemize(text: string, espeakVoice: string): Promise<number[]> {
  const run = async () => {
    const module = await getPhonemizer()
    printed = []
    module.callMain(['-l', espeakVoice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data'])
    const out = printed.find((l) => l.includes('phoneme_ids'))
    if (!out) throw new Error('El fonetizador no devolvió resultado')
    return (JSON.parse(out) as { phoneme_ids: number[] }).phoneme_ids
  }
  try {
    return await run()
  } catch {
    // Si el módulo quedó en mal estado, lo creamos de nuevo una vez.
    phonemizer = null
    return run()
  }
}

// --- Síntesis --------------------------------------------------------------------------

async function synth(modelId: string, speaker: number | undefined, text: string, lengthScale: number) {
  const { session, config } = await loadModel(modelId)
  const ids = await phonemize(text, config.espeak.voice)
  const feeds: Record<string, ort.Tensor> = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor(
      'float32',
      Float32Array.from([config.inference.noise_scale, config.inference.length_scale * lengthScale, config.inference.noise_w]),
      [3],
    ),
  }
  if (config.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(speaker ?? 0)]), [1])
  const result = await session.run(feeds)
  const pcm = new Float32Array(result.output.data as Float32Array)
  return { pcm, sampleRate: config.audio.sample_rate }
}

// Los pedidos se atienden de a uno (el modelo no se puede usar en paralelo).
let queue: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data
  queue = queue.then(async () => {
    try {
      if (msg.type === 'synth') {
        const { pcm, sampleRate } = await synth(msg.model, msg.speaker, msg.text, msg.lengthScale)
        post({ type: 'result', id: msg.id, pcm, sampleRate }, [pcm.buffer])
      } else if (msg.type === 'has') {
        let cached = false
        try {
          cached = !!(await (await caches.open(CACHE)).match(PIPER_BASE + MODELS[msg.model].path))
        } catch {
          cached = false
        }
        post({ type: 'has', id: msg.id, cached })
      }
    } catch (err) {
      post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) })
    }
  })
}
