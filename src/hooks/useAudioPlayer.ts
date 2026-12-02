import { useCallback, useEffect, useRef, useState } from 'react'
import { silentWavUrl } from '../lib/audio'
import { onDownloadProgress, synthesize, type DownloadProgress } from '../lib/piper/client'
import { buildTrack, markAt, rangeAround, trackKey, type Track } from '../lib/track'
import type { Script, Settings } from '../lib/types'
import type { PlayerStatus } from './usePlayer'

export interface Preparing {
  done: number
  total: number
  download?: DownloadProgress
}

export type AudioStatus = PlayerStatus | 'preparing'

/**
 * Reproduce el guion con voces neuronales como un archivo de audio:
 * sigue sonando con la pantalla bloqueada y se controla desde la pantalla de bloqueo
 * o los auriculares (play/pausa, anterior/siguiente).
 */
export function useAudioPlayer(script: Script | null, settings: Settings, initialPosition = 0) {
  const [current, setCurrent] = useState(initialPosition)
  const [status, setStatusState] = useState<AudioStatus>('idle')
  const [preparing, setPreparing] = useState<Preparing | null>(null)
  const [error, setError] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const trackRef = useRef<Track | null>(null)
  const tracks = useRef(new Map<string, Track>())
  const buildRun = useRef(0)
  // Parlamento del actor en el que ya nos detuvimos (para no volver a frenar al seguir).
  const waitedAt = useRef<number | null>(null)
  const settingsRef = useRef(settings)
  const scriptRef = useRef(script)
  // El estado también se guarda en una ref al instante: los eventos del reproductor lo consultan
  // antes de que React vuelva a dibujar.
  const statusRef = useRef<AudioStatus>('idle')
  const setStatus = useCallback((s: AudioStatus) => {
    statusRef.current = s
    setStatusState(s)
  }, [])
  useEffect(() => {
    settingsRef.current = settings
    scriptRef.current = script
  }, [settings, script])

  const audio = () => {
    if (!audioRef.current) {
      const a = new Audio()
      a.preload = 'auto'
      audioRef.current = a
    }
    return audioRef.current
  }

  const updateMetadata = useCallback((blockIndex: number) => {
    const s = scriptRef.current
    if (!s || !('mediaSession' in navigator)) return
    const b = s.blocks[blockIndex]
    const title = b?.kind === 'dialogue' ? (b.character ?? '') : b?.kind === 'heading' ? b.text : 'Didascalia'
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist: s.title,
      album: 'Ensayo',
      artwork: [{ src: new URL('icon-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }],
    })
  }, [])

  const seekToBlock = (track: Track, index: number) => {
    const mark = track.marks.find((m) => m.block >= index) ?? track.marks[track.marks.length - 1]
    if (mark) audio().currentTime = mark.start
    return mark
  }

  /** Prepara (o reutiliza) el audio del tramo que contiene `index`. */
  const prepare = useCallback(async (index: number): Promise<Track | null> => {
    const s = scriptRef.current
    if (!s) return null
    const settingsNow = settingsRef.current
    const { from, to } = rangeAround(s, index, settingsNow.audioRange)
    const key = trackKey(s, from, to, settingsNow)
    const cached = tracks.current.get(key)
    if (cached) return cached

    const run = ++buildRun.current
    setStatus('preparing')
    setError(null)
    setPreparing({ done: 0, total: to - from })
    const stopListening = onDownloadProgress((download) =>
      setPreparing((p) => (p ? { ...p, download: download.loaded >= download.total ? undefined : download } : p)),
    )
    // Mientras se genera el audio, que no se apague la pantalla (generar en segundo plano es mucho más lento).
    let wakeLock: WakeLockSentinel | null = null
    try {
      wakeLock = (await navigator.wakeLock?.request('screen')) ?? null
    } catch {
      // No disponible: no pasa nada.
    }
    try {
      const track = await buildTrack(
        s,
        from,
        to,
        settingsNow,
        synthesize,
        (done, total) => setPreparing((p) => ({ ...p, done, total })),
        () => buildRun.current !== run,
      )
      if (!track) return null
      if (track.marks.length === 0) {
        setError('No hay nada para leer en este tramo. Elegí otro punto de partida.')
        setStatus('idle')
        return null
      }
      tracks.current.set(key, track)
      // Guardamos pocas pistas: cada una ocupa varios MB.
      if (tracks.current.size > 3) {
        const [oldKey, old] = tracks.current.entries().next().value!
        if (old !== trackRef.current) {
          URL.revokeObjectURL(old.url)
          tracks.current.delete(oldKey)
        }
      }
      return track
    } catch (e) {
      console.error(e)
      setError(
        'No se pudo preparar el audio. Revisá la conexión (la primera vez hay que descargar las voces) y probá de nuevo.',
      )
      setStatus('idle')
      return null
    } finally {
      stopListening()
      void wakeLock?.release().catch(() => {})
      if (buildRun.current === run) setPreparing(null)
    }
  }, [setStatus])

  const play = useCallback(
    async (from: number) => {
      const s = scriptRef.current
      if (!s) return
      const a = audio()
      // iPhone solo deja reproducir dentro de un toque: arrancamos ya un audio mudo
      // y el mismo reproductor queda habilitado para cuando el audio de la escena esté listo.
      if (!trackRef.current) {
        a.src = silentWavUrl()
        a.play().catch(() => {})
      }
      setCurrent(from)
      const track = await prepare(from)
      if (!track) return
      if (trackRef.current !== track) {
        trackRef.current = track
        a.src = track.url
        await new Promise<void>((resolve) => {
          if (a.readyState >= 1) resolve()
          else a.addEventListener('loadedmetadata', () => resolve(), { once: true })
        })
      }
      const mark = seekToBlock(track, from)
      waitedAt.current = null
      if (mark) {
        setCurrent(mark.block)
        updateMetadata(mark.block)
      }
      try {
        // El estado "sonando" lo pone el evento `play` del reproductor (ver más abajo).
        await a.play()
      } catch {
        // El navegador pidió otro toque para empezar a sonar.
        setStatus('idle')
      }
    },
    [prepare, updateMetadata, setStatus],
  )

  const pause = useCallback(() => {
    buildRun.current++
    audio().pause()
    setPreparing(null)
    setStatus('idle')
  }, [setStatus])

  /** El actor dijo su parlamento: seguimos después del silencio. */
  const resume = useCallback(() => {
    const track = trackRef.current
    const a = audio()
    if (track && statusRef.current === 'waiting') {
      const mark = markAt(track, a.currentTime)
      if (mark?.mine) a.currentTime = mark.end
    }
    void a.play().catch(() => {})
  }, [])

  const goTo = useCallback(
    (index: number) => {
      const s = scriptRef.current
      if (!s) return
      const i = Math.min(Math.max(0, index), s.blocks.length - 1)
      const track = trackRef.current
      const inTrack = track && i >= track.from && i < track.to && track.key === trackKey(s, track.from, track.to, settingsRef.current)
      if (statusRef.current === 'idle' || statusRef.current === 'preparing') {
        setCurrent(i)
        if (inTrack) seekToBlock(track, i)
        return
      }
      if (inTrack) {
        const mark = seekToBlock(track, i)
        waitedAt.current = null
        if (mark) setCurrent(mark.block)
        if (statusRef.current === 'waiting') void audio().play().catch(() => {})
      } else {
        void play(i)
      }
    },
    [play],
  )

  // Eventos del reproductor: seguir el bloque que suena y frenar en los parlamentos del actor.
  useEffect(() => {
    const a = audio()
    const onTime = () => {
      const track = trackRef.current
      if (!track || a.src !== track.url) return
      const mark = markAt(track, a.currentTime)
      if (!mark) return
      setCurrent((c) => {
        if (c !== mark.block) updateMetadata(mark.block)
        return mark.block
      })
      if (
        mark.mine &&
        settingsRef.current.myLineMode === 'wait' &&
        waitedAt.current !== mark.block &&
        !a.paused
      ) {
        waitedAt.current = mark.block
        a.pause()
        setStatus('waiting')
      }
    }
    const onEnded = () => {
      if (trackRef.current && a.src === trackRef.current.url) setStatus('idle')
    }
    const onPause = () => {
      // Pausa desde la pantalla de bloqueo o los auriculares (la espera del actor ya puso 'waiting').
      if (statusRef.current === 'playing') setStatus('idle')
    }
    const onPlay = () => {
      if (trackRef.current && a.src === trackRef.current.url) setStatus('playing')
    }
    a.addEventListener('timeupdate', onTime)
    a.addEventListener('ended', onEnded)
    a.addEventListener('pause', onPause)
    a.addEventListener('play', onPlay)
    return () => {
      a.removeEventListener('timeupdate', onTime)
      a.removeEventListener('ended', onEnded)
      a.removeEventListener('pause', onPause)
      a.removeEventListener('play', onPlay)
    }
  }, [updateMetadata, setStatus])

  // Controles de la pantalla de bloqueo y de los auriculares.
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const jump = (dir: 1 | -1) => {
      const track = trackRef.current
      if (!track) return
      const a = audio()
      const idx = track.marks.findIndex((m) => m === markAt(track, a.currentTime))
      // "Anterior" dentro de un parlamento ya empezado vuelve a su principio.
      const curMark = track.marks[idx]
      const target =
        dir === -1 && curMark && a.currentTime - curMark.start > 2 ? curMark : track.marks[Math.max(0, idx + dir)]
      if (!target) return
      a.currentTime = target.start
      waitedAt.current = null
    }
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => (statusRef.current === 'waiting' ? resume() : void audio().play())],
      ['pause', () => audio().pause()],
      ['previoustrack', () => jump(-1)],
      ['nexttrack', () => (statusRef.current === 'waiting' ? resume() : jump(1))],
      ['seekbackward', () => (audio().currentTime = Math.max(0, audio().currentTime - 10))],
      ['seekforward', () => (audio().currentTime += 10)],
    ]
    for (const [action, handler] of handlers) {
      try {
        ms.setActionHandler(action, handler)
      } catch {
        // Acción no soportada en este navegador.
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null)
        } catch {
          // ignorar
        }
      }
    }
  }, [resume])

  // Al cambiar de guion se descarta todo.
  const teardown = useCallback(() => {
    buildRun.current++
    audioRef.current?.pause()
    tracks.current.forEach((t) => URL.revokeObjectURL(t.url))
    tracks.current.clear()
    trackRef.current = null
    setStatus('idle')
  }, [setStatus])
  useEffect(() => teardown, [script, teardown])

  const safeCurrent = script && current < script.blocks.length ? current : 0
  return { current: safeCurrent, status, preparing, error, play, pause, resume, goTo }
}
