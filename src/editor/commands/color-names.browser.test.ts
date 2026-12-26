import { describe, expect, it } from 'vitest'
import { parseColorName } from './color-names'

describe('Farbe aus einem getippten Namen oder Hex-Wert', () => {
  it('nimmt für Text den kräftigen, für Flächen den hellen Ton', () => {
    expect(parseColorName('blau', false)).toEqual({ name: 'Blau', value: '#1f5fa8' })
    expect(parseColorName('blau', true)).toEqual({ name: 'Hellblau', value: '#dceaf9' })
  })

  it('versteht englische Namen, Umschreibungen und Grossschreibung', () => {
    expect(parseColorName('RED', false)?.name).toBe('Rot')
    expect(parseColorName('gruen', true)?.name).toBe('Hellgrün')
    expect(parseColorName('lila', false)?.name).toBe('Violett')
    expect(parseColorName('grey', false)?.name).toBe('Grau')
  })

  it('weicht auf die andere Reihe aus, wenn es den Ton nur dort gibt', () => {
    // «Gelb» gibt es nur hell, «Schwarz» nur kräftig
    expect(parseColorName('gelb', false)).toEqual({ name: 'Gelb', value: '#fff2a8' })
    expect(parseColorName('schwarz', true)).toEqual({ name: 'Schwarz', value: '#1f2328' })
  })

  it('nimmt Hex-Werte mit und ohne «#», kurz und lang', () => {
    expect(parseColorName('#ff8800', false)).toEqual({ name: '#ff8800', value: '#ff8800' })
    expect(parseColorName('FF8800', true)?.value).toBe('#ff8800')
    expect(parseColorName('#f80', false)?.value).toBe('#ff8800')
  })

  it('lehnt ab, was keine Farbe ist', () => {
    expect(parseColorName('himmelblaurosa', false)).toBeNull()
    expect(parseColorName('#12', false)).toBeNull()
    expect(parseColorName('#ggg', false)).toBeNull()
    expect(parseColorName('', true)).toBeNull()
  })
})
