import { describe, expect, it } from 'vitest'
import { findMatches, indexText } from './text-search'

const lines = (...parts: string[]) => indexText(parts.map((str) => ({ str, hasEOL: true })))

describe('Suche im Text einer Seite', () => {
  it('findet alle Stellen, gross und klein gleich', () => {
    const matches = findMatches(lines('Offerte und offerte', 'OFFERTE'), 'Offerte')
    expect(matches).toEqual([
      { start: { item: 0, offset: 0 }, end: { item: 0, offset: 7 } },
      { start: { item: 0, offset: 12 }, end: { item: 0, offset: 19 } },
      { start: { item: 1, offset: 0 }, end: { item: 1, offset: 7 } },
    ])
  })

  it('findet über Zeilen und Textstücke hinweg', () => {
    expect(findMatches(lines('Hans', 'Muster'), 'hans muster')).toEqual([
      { start: { item: 0, offset: 0 }, end: { item: 1, offset: 6 } },
    ])
    const pieces = indexText([
      { str: 'Rech', hasEOL: false },
      { str: 'nung', hasEOL: false },
    ])
    expect(findMatches(pieces, 'Rechnung')).toEqual([
      { start: { item: 0, offset: 0 }, end: { item: 1, offset: 4 } },
    ])
  })

  it('nimmt mehrere Leerzeichen als eines, im Text und in der Suche', () => {
    const [match] = findMatches(lines('Total  \u00a0 CHF'), ' total   chf ')
    expect(match).toEqual({ start: { item: 0, offset: 0 }, end: { item: 0, offset: 12 } })
  })

  it('übergeht weiche Trennzeichen und behält die Stellen bei besonderen Buchstaben', () => {
    expect(findMatches(lines('Rech\u00adnung'), 'rechnung')).toHaveLength(1)
    // «İ» wird kleingeschrieben zu zwei Zeichen
    expect(findMatches(lines('İ Preis'), 'preis')).toEqual([
      { start: { item: 0, offset: 2 }, end: { item: 0, offset: 7 } },
    ])
  })

  it('findet nichts bei leerer Suche', () => {
    expect(findMatches(lines('Text'), '')).toEqual([])
    expect(findMatches(lines('Text a'), '   ')).toEqual([])
  })
})
