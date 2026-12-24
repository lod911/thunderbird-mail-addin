import { describe, expect, it } from 'vitest'
import { measureOpenDuration } from './open-timing'

describe('measureOpenDuration', () => {
  it('liefert die Millisekunden vom Klick bis bedienbar, gerundet', () => {
    expect(measureOpenDuration(1000, 1234.6)).toBe(235)
  })

  it('liefert null ohne Klickzeit', () => {
    expect(measureOpenDuration(null, 1234)).toBeNull()
  })

  it('liefert nie einen negativen Wert (Uhr verstellt)', () => {
    expect(measureOpenDuration(2000, 1000)).toBe(0)
  })
})
