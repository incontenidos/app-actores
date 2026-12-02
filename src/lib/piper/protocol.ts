/** Mensajes entre la app y el worker de voces neuronales. */

export type WorkerRequest =
  | { type: 'synth'; id: number; model: string; speaker?: number; text: string; lengthScale: number }
  | { type: 'has'; id: number; model: string }

export type WorkerResponse =
  | { type: 'result'; id: number; pcm: Float32Array; sampleRate: number }
  | { type: 'has'; id: number; cached: boolean }
  | { type: 'error'; id: number; message: string }
  | { type: 'progress'; model: string; loaded: number; total: number }
