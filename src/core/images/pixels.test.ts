import { describe, expect, it } from 'vitest'
import { adjustPixels, isAnimated } from './pixels'
import { IDENTITY } from './recipe'

const pixels = (...values: number[]) => new Uint8ClampedArray(values)

describe('adjustPixels', () => {
  it('lässt die Bildpunkte ohne Anpassung, wie sie sind', () => {
    const data = pixels(10, 20, 30, 255)
    adjustPixels(data, IDENTITY)
    expect([...data]).toEqual([10, 20, 30, 255])
  })

  it('rechnet wie die CSS-Filter, damit die Vorschau dem Ergebnis entspricht', () => {
    const bright = pixels(100, 50, 200, 255)
    adjustPixels(bright, { ...IDENTITY, brightness: 50 })
    expect([...bright]).toEqual([150, 75, 255, 255])

    const contrast = pixels(100, 200, 128, 255)
    adjustPixels(contrast, { ...IDENTITY, contrast: 100 })
    expect([...contrast]).toEqual([73, 255, 129, 255])
  })

  it('macht Graustufen und lässt die Durchsichtigkeit stehen', () => {
    const data = pixels(255, 0, 0, 128, 0, 0, 255, 0)
    adjustPixels(data, { ...IDENTITY, grayscale: true })
    expect([...data]).toEqual([54, 54, 54, 128, 18, 18, 18, 0])
  })

  it('Sättigung −100 entspricht Graustufen', () => {
    const a = pixels(30, 160, 90, 255)
    const b = pixels(30, 160, 90, 255)
    adjustPixels(a, { ...IDENTITY, saturation: -100 })
    adjustPixels(b, { ...IDENTITY, grayscale: true })
    expect([...a]).toEqual([...b])
  })
})

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part,
    ),
  )

describe('isAnimated', () => {
  const frame = [0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 1, 0]

  it('erkennt GIF mit mehreren Bildern', () => {
    expect(isAnimated(bytes('GIF89a', [1, 0, 1, 0, 0, 0, 0], frame, [0x3b]))).toBe(false)
    expect(isAnimated(bytes('GIF89a', [1, 0, 1, 0, 0, 0, 0], frame, frame, [0x3b]))).toBe(true)
    // Mit globaler Farbtabelle (2 Farben)
    const withTable = bytes('GIF89a', [1, 0, 1, 0, 0x80, 0, 0], [0, 0, 0, 255, 255, 255])
    expect(isAnimated(new Uint8Array([...withTable, ...frame, ...frame, 0x3b]))).toBe(true)
    expect(isAnimated(bytes('kein Bild'))).toBe(false)
  })

  it('erkennt animierte PNG und WebP', () => {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    const chunk = (type: string) => bytes([0, 0, 0, 0], type, [0, 0, 0, 0])
    const join = (...arrays: Uint8Array[]) => new Uint8Array(arrays.flatMap((a) => [...a]))
    expect(isAnimated(join(new Uint8Array(png), chunk('IHDR'), chunk('IDAT')))).toBe(false)
    expect(isAnimated(join(new Uint8Array(png), chunk('IHDR'), chunk('acTL')))).toBe(true)
    expect(isAnimated(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [0, 0, 0, 0], 'ANIM'))).toBe(true)
    expect(isAnimated(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe(false)
  })
})
