import { describe, expect, it } from 'vitest'
import { dragFrame, FULL_FRAME, fitRatio } from './crop-frame'
import type { Rect } from './recipe'

const MIN = 0.05
const round = (rect: Rect) => {
  const r = (value: number) => Math.round(value * 1000) / 1000
  return { x: r(rect.x), y: r(rect.y), w: r(rect.w), h: r(rect.h) }
}

describe('dragFrame ohne festes Seitenverhältnis', () => {
  it('verschiebt eine Kante und lässt die gegenüberliegende stehen', () => {
    expect(round(dragFrame(FULL_FRAME, 'w', 0.2, 0, null, MIN))).toEqual({
      x: 0.2,
      y: 0,
      w: 0.8,
      h: 1,
    })
    expect(round(dragFrame(FULL_FRAME, 'n', 0.5, 0.3, null, MIN))).toEqual({
      x: 0,
      y: 0.3,
      w: 1,
      h: 0.7,
    })
  })

  it('zieht eine Ecke in beide Richtungen', () => {
    expect(round(dragFrame(FULL_FRAME, 'se', -0.4, -0.5, null, MIN))).toEqual({
      x: 0,
      y: 0,
      w: 0.6,
      h: 0.5,
    })
  })

  it('bleibt im Bild und behält eine Mindestgrösse', () => {
    expect(round(dragFrame(FULL_FRAME, 'e', 0.5, 0, null, MIN))).toEqual(FULL_FRAME)
    expect(round(dragFrame(FULL_FRAME, 'e', -2, 0, null, MIN))).toEqual({
      x: 0,
      y: 0,
      w: MIN,
      h: 1,
    })
  })

  it('verschiebt den ganzen Rahmen, aber nicht über den Rand hinaus', () => {
    const frame = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }
    expect(round(dragFrame(frame, 'move', 0.1, -0.1, null, MIN))).toEqual({
      x: 0.3,
      y: 0.1,
      w: 0.5,
      h: 0.5,
    })
    expect(round(dragFrame(frame, 'move', 1, 1, null, MIN))).toEqual({
      x: 0.5,
      y: 0.5,
      w: 0.5,
      h: 0.5,
    })
  })
})

describe('mit festem Seitenverhältnis', () => {
  it('passt den grössten Rahmen ins Bild, um die bisherige Mitte', () => {
    expect(round(fitRatio(FULL_FRAME, 1))).toEqual(FULL_FRAME)
    expect(round(fitRatio(FULL_FRAME, 2))).toEqual({ x: 0, y: 0.25, w: 1, h: 0.5 })
    expect(round(fitRatio({ x: 0, y: 0, w: 0.2, h: 0.2 }, 0.5))).toEqual({
      x: 0,
      y: 0,
      w: 0.5,
      h: 1,
    })
  })

  it('hält das Verhältnis beim Ziehen an einer Ecke, die Gegenecke bleibt', () => {
    const frame = { x: 0, y: 0.25, w: 1, h: 0.5 }
    const next = round(dragFrame(frame, 'nw', 0.5, 0, 2, MIN))
    expect(next).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.25 })
  })

  it('folgt an einer Ecke auch einer rein senkrechten Bewegung', () => {
    const frame = { x: 0, y: 0, w: 0.5, h: 0.5 }
    expect(round(dragFrame(frame, 'se', 0, 0.25, 1, MIN))).toEqual({ x: 0, y: 0, w: 0.75, h: 0.75 })
  })

  it('hält es auch an einer Seite und bleibt dabei im Bild', () => {
    const frame = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }
    const next = round(dragFrame(frame, 'e', 0.25, 0, 1, MIN))
    expect(next).toEqual({ x: 0.25, y: 0.125, w: 0.75, h: 0.75 })
    const capped = round(dragFrame(frame, 'e', 0.25, 0, 0.5, MIN))
    expect(capped.h).toBe(1)
    expect(capped.w).toBe(0.5)
  })
})
