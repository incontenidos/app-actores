import { describe, expect, it } from 'vitest'
import { encodeWav, SAMPLE_RATE } from './audio'
import { parseScript } from './parser'
import { plainTextToLines } from './pdfText'
import { defaultSettings } from './storage'
import { buildTrack, markAt, rangeAround } from './track'

const script = parseScript(
  plainTextToLines(`ACTO I
ESCENA 1
ROSA.— Ya cerramos.
TOMÁS.— (Se sienta.) Un café.
ROSA.— Son mil pesos.
ESCENA 2
ROSA.— Otra escena.
ACTO II
TOMÁS.— Chau.`),
)

// Síntesis falsa: 10 ms de audio por letra.
const fakeSynth = async (text: string) => new Float32Array(Math.round(text.length * SAMPLE_RATE * 0.01)).fill(0.1)

describe('encodeWav', () => {
  it('arma un WAV válido', async () => {
    const blob = encodeWav([new Int16Array(100), new Int16Array(50)])
    const view = new DataView(await blob.arrayBuffer())
    expect(blob.size).toBe(44 + 300)
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF')
    expect(view.getUint32(24, true)).toBe(SAMPLE_RATE)
    expect(view.getUint32(40, true)).toBe(300)
  })
})

describe('rangeAround', () => {
  it('encuentra la escena, el acto o la obra', () => {
    const i = script.blocks.findIndex((b) => b.text === 'Son mil pesos.')
    const text = (r: { from: number; to: number }) => script.blocks.slice(r.from, r.to).map((b) => b.text)
    expect(text(rangeAround(script, i, 'scene'))).toEqual(['ESCENA 1', 'Ya cerramos.', '(Se sienta.) Un café.', 'Son mil pesos.'])
    expect(text(rangeAround(script, i, 'act'))).toEqual([
      'ACTO I',
      'ESCENA 1',
      'Ya cerramos.',
      '(Se sienta.) Un café.',
      'Son mil pesos.',
      'ESCENA 2',
      'Otra escena.',
    ])
    expect(rangeAround(script, i, 'all')).toEqual({ from: 0, to: script.blocks.length })
    // Desde el título del acto: incluye la primera escena entera.
    expect(text(rangeAround(script, 0, 'scene'))).toEqual([
      'ACTO I',
      'ESCENA 1',
      'Ya cerramos.',
      '(Se sienta.) Un café.',
      'Son mil pesos.',
    ])
  })
})

describe('buildTrack', () => {
  it('deja silencio en los parlamentos del actor y marca cada bloque', async () => {
    const settings = { ...defaultSettings, myCharacter: 'TOMÁS' }
    const { from, to } = rangeAround(script, 2, 'scene')
    const said: string[] = []
    const track = await buildTrack(
      script,
      from,
      to,
      settings,
      async (text) => {
        said.push(text)
        return fakeSynth(text)
      },
      () => {},
      () => false,
    )
    expect(said).toEqual(['Ya cerramos.', 'Son mil pesos.'])
    expect(track!.marks.map((m) => [script.blocks[m.block].text, m.mine])).toEqual([
      ['Ya cerramos.', false],
      ['(Se sienta.) Un café.', true],
      ['Son mil pesos.', false],
    ])
    const [a, b] = track!.marks
    expect(b.start).toBeGreaterThan(a.end)
    expect(markAt(track!, (b.start + b.end) / 2)?.block).toBe(b.block)
  })
})
