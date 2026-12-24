import { describe, expect, it } from 'vitest'
import {
  cropWithin,
  flipped,
  IDENTITY,
  isIdentity,
  orientationMatrix,
  orientedSize,
  type Recipe,
  type Rect,
  rotated,
  sourceRect,
} from './recipe'

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 }
const recipe = (patch: Partial<Recipe>): Recipe => ({ ...IDENTITY, ...patch })

/** Wohin ein Punkt des Originals (normiert) im fertigen Bild ohne Ausschnitt kommt. */
function place(r: Recipe, x: number, y: number): [number, number] {
  let [px, py] = r.flip ? [1 - x, y] : [x, y]
  for (let turn = 0; turn < r.rotation / 90; turn++) [px, py] = [1 - py, px]
  return [px, py]
}

describe('Rezept', () => {
  it('ist zu Beginn leer', () => {
    expect(isIdentity(IDENTITY)).toBe(true)
    expect(isIdentity(recipe({ grayscale: true }))).toBe(false)
  })

  it('viermal rechts drehen ergibt wieder das Original', () => {
    let r = IDENTITY
    for (let i = 0; i < 4; i++) r = rotated(r, 'right')
    expect(r).toEqual(IDENTITY)
    expect(rotated(rotated(IDENTITY, 'left'), 'right')).toEqual(IDENTITY)
  })

  it('zweimal spiegeln ergibt wieder das Original, waagrecht wie senkrecht', () => {
    expect(flipped(flipped(IDENTITY, 'horizontal'), 'horizontal')).toEqual(IDENTITY)
    expect(flipped(flipped(IDENTITY, 'vertical'), 'vertical')).toEqual(IDENTITY)
  })

  it('senkrecht spiegeln ist dasselbe wie waagrecht spiegeln und halb drehen', () => {
    const viaTurn = rotated(rotated(flipped(IDENTITY, 'horizontal'), 'right'), 'right')
    expect(flipped(IDENTITY, 'vertical')).toEqual(viaTurn)
  })

  it('bringt die Ecken nach dem Drehen an die erwartete Stelle', () => {
    // Rechts drehen: oben links kommt nach oben rechts
    expect(place(rotated(IDENTITY, 'right'), 0, 0)).toEqual([1, 0])
    // Links drehen: oben links kommt nach unten links
    expect(place(rotated(IDENTITY, 'left'), 0, 0)).toEqual([0, 1])
    // Waagrecht spiegeln: oben links kommt nach oben rechts
    expect(place(flipped(IDENTITY, 'horizontal'), 0, 0)).toEqual([1, 0])
    // Senkrecht spiegeln: oben links kommt nach unten links
    expect(place(flipped(IDENTITY, 'vertical'), 0, 0)).toEqual([0, 1])
  })

  it('tauscht Breite und Höhe bei einer Vierteldrehung', () => {
    expect(orientedSize(400, 300, 0)).toEqual({ width: 400, height: 300 })
    expect(orientedSize(400, 300, 90)).toEqual({ width: 300, height: 400 })
    expect(orientedSize(400, 300, 270)).toEqual({ width: 300, height: 400 })
  })

  it('dreht und spiegelt den Ausschnitt mit, sodass derselbe Bildteil bleibt', () => {
    const crop: Rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
    const start = recipe({ crop })
    for (const step of [
      (r: Recipe) => rotated(r, 'right'),
      (r: Recipe) => rotated(r, 'left'),
      (r: Recipe) => flipped(r, 'horizontal'),
      (r: Recipe) => flipped(r, 'vertical'),
    ]) {
      const next = step(start)
      expect(roundRect(sourceRect(next))).toEqual(roundRect(sourceRect(start)))
    }
  })

  it('verschachtelt einen neuen Ausschnitt im bisherigen', () => {
    const first = cropWithin(IDENTITY, { x: 0.5, y: 0, w: 0.5, h: 0.5 })
    const second = cropWithin(first, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 })
    expect(second.crop).toEqual({ x: 0.75, y: 0.25, w: 0.25, h: 0.25 })
    // Der ganze Ausschnitt ändert nichts
    expect(cropWithin(first, FULL)).toEqual(first)
  })

  it('bildet das Original mit einer Matrix so ab, wie es das Rezept verlangt', () => {
    // «+ 0» macht aus -0 eine gewöhnliche 0
    type Matrix = ReturnType<typeof orientationMatrix>
    const apply = ([a, b, c, d, e, f]: Matrix, u: number, v: number) => [
      a * u + c * v + e + 0,
      b * u + d * v + f + 0,
    ]
    for (const rotation of [0, 90, 180, 270] as const) {
      for (const flip of [false, true]) {
        const r = recipe({ rotation, flip })
        const size = orientedSize(400, 300, rotation)
        const matrix = orientationMatrix(400, 300, r)
        for (const [u, v] of [
          [0, 0],
          [400, 0],
          [0, 300],
          [400, 300],
        ] as const) {
          const [x, y] = place(r, u / 400, v / 300)
          expect(apply(matrix, u, v)).toEqual([x * size.width, y * size.height])
        }
      }
    }
  })
})

/** sourceRect liefert Gleitkommazahlen; gerundet vergleichen */
function roundRect(rect: Rect): Rect {
  const round = (value: number) => Math.round(value * 1e9) / 1e9
  return { x: round(rect.x), y: round(rect.y), w: round(rect.w), h: round(rect.h) }
}
