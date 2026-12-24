import { describe, expect, it } from 'vitest'
import { calculate, selectionStats, sortOrder } from './calculate'
import { fillSeries } from './fill-series'
import { detectColumnType, formatDate, formatNumber, parseDate, parseNumber } from './values'

describe('Zahlen erkennen', () => {
  it.each([
    ['12', 12],
    ['-3.5', -3.5],
    ['−3,5', -3.5],
    ["1'234.50", 1234.5],
    ['1.234,50 €', 1234.5],
    ['1,234.50', 1234.5],
    ['1,234', 1234],
    ['1.234', 1.234],
    ['1 234 567', 1234567],
    ['CHF 120.00', 120],
    ['CHF 120.–', 120],
    ['15 %', 15],
    ['3 kg', 3],
  ])('%s → %d', (text, value) => {
    expect(parseNumber(text)?.value).toBe(value)
  })

  it.each(['', 'abc', '01.02.2026', '1.2.3', '12 Monate alt', "1'23", 'Raum 12'])(
    '%s ist keine Zahl',
    (text) => {
      expect(parseNumber(text)).toBeNull()
    },
  )

  it('schreibt im gleichen Stil zurück', () => {
    for (const text of ["CHF 1'234.50", '-1.234,50 €', '15 %', '1 234 567']) {
      const parsed = parseNumber(text)
      expect(formatNumber(parsed?.value ?? 0, parsed ?? {})).toBe(text)
    }
    expect(formatNumber(-0.001, { decimals: 2 })).toBe('0.00')
  })
})

describe('Datum erkennen', () => {
  it.each([
    ['1.2.2026', '01.02.2026'],
    ['2026-02-01', '01.02.2026'],
    ['01/02/26', '01.02.2026'],
    ['3. März 2026', '03.03.2026'],
  ])('%s', (text, expected) => {
    const date = parseDate(text)
    expect(date && formatDate(date)).toBe(expected)
  })

  it('lehnt unmögliche Daten ab', () => {
    expect(parseDate('31.02.2026')).toBeNull()
    expect(parseDate('1. Foo 2026')).toBeNull()
  })

  it('bestimmt den Spaltentyp', () => {
    expect(detectColumnType(['1', '', '2.5', '-'])).toBe('number')
    expect(detectColumnType(['1.1.2026', '2026-01-02'])).toBe('date')
    expect(detectColumnType(['1', 'x'])).toBe('text')
    expect(detectColumnType(['', ''])).toBe('text')
  })
})

describe('Ausfüllen', () => {
  it.each<[string[], number, string[]]>([
    [['1', '2', '3'], 3, ['4', '5', '6']],
    [['10', '8'], 2, ['6', '4']],
    [['0.5', '1'], 2, ['1.5', '2.0']],
    [['5'], 2, ['5', '5']],
    [['Mo', 'Di'], 6, ['Mi', 'Do', 'Fr', 'Sa', 'So', 'Mo']],
    [['montag'], 2, ['dienstag', 'mittwoch']],
    [['November'], 3, ['Dezember', 'Januar', 'Februar']],
    [['MÄR', 'MAI'], 2, ['JUL', 'SEP']],
    [['Q3'], 2, ['Q4', 'Q1']],
    [['30.12.2026'], 3, ['31.12.2026', '01.01.2027', '02.01.2027']],
    [['01.01.2026', '08.01.2026'], 1, ['15.01.2026']],
    [['31.01.2026', '31.03.2026'], 1, ['31.05.2026']],
    [['15.01.2026', '15.02.2026'], 2, ['15.03.2026', '15.04.2026']],
    [['2026-01-01'], 1, ['2026-01-02']],
    [['Punkt 1'], 2, ['Punkt 2', 'Punkt 3']],
    [['Woche 08', 'Woche 10'], 1, ['Woche 12']],
    [['a', 'b'], 3, ['a', 'b', 'a']],
    [['1', '2', '4'], 2, ['1', '2']],
    [[], 2, ['', '']],
  ])('%j → %d weitere', (source, count, expected) => {
    expect(fillSeries(source, count)).toEqual(expected)
  })

  it('füllt rückwärts', () => {
    expect(fillSeries(['5', '6'], 2, true)).toEqual(['4', '3'])
    expect(fillSeries(['Mi'], 2, true)).toEqual(['Di', 'Mo'])
    expect(fillSeries(['Punkt 3'], 2, true)).toEqual(['Punkt 2', 'Punkt 1'])
    expect(fillSeries(['02.01.2026'], 1, true)).toEqual(['01.01.2026'])
  })
})

describe('Rechnen', () => {
  const values = ["CHF 1'000.50", 'CHF 20.00', 'CHF 30.00', '']

  it('rechnet im Stil der Eingaben', () => {
    expect(calculate('sum', values)).toBe("CHF 1'050.50")
    expect(calculate('average', values)).toBe('CHF 350.17')
    expect(calculate('median', values)).toBe('CHF 30.00')
    expect(calculate('min', values)).toBe('CHF 20.00')
    expect(calculate('max', values)).toBe("CHF 1'000.50")
    expect(calculate('count', values)).toBe('3')
  })

  it('kommt mit ganzen Zahlen, gemischten Einheiten und Text zurecht', () => {
    expect(calculate('average', ['1', '2'])).toBe('1.50')
    expect(calculate('median', ['1', '3'])).toBe('2')
    expect(calculate('sum', ['1 kg', '2 m'])).toBe('3')
    expect(calculate('sum', ['a'])).toBeNull()
    expect(calculate('sum', ['0.1', '0.2'])).toBe('0.3')
  })

  it('fasst eine Markierung zusammen', () => {
    expect(selectionStats(['1', 'x', '3', ''])).toEqual({
      count: 3,
      numbers: 2,
      sum: '4',
      average: '2',
      min: '1',
      max: '3',
    })
    expect(selectionStats(['x'])?.sum).toBe('')
    expect(selectionStats([''])).toBeNull()
  })
})

describe('Sortieren', () => {
  it('sortiert Zahlen, Datum und Text; Leeres bleibt am Schluss', () => {
    expect(sortOrder(['10', '', '9', '1.5'], false)).toEqual([3, 2, 0, 1])
    expect(sortOrder(['10', '', '9'], true)).toEqual([0, 2, 1])
    expect(sortOrder(['1.2.2026', '31.1.2026'], false)).toEqual([1, 0])
    expect(sortOrder(['Zürich', 'ärger', 'Bern', 'Punkt 10', 'Punkt 9'], false)).toEqual([
      1, 2, 4, 3, 0,
    ])
  })
})
