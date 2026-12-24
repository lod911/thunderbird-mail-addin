import { describe, expect, it } from 'vitest'
import { detectDelimiter, isNumeric, parseCsv, readCsv } from './csv'

const values = (text: string, delimiter: ',' | ';' = ',') =>
  parseCsv(text, delimiter).map(({ cells }) => cells.map(({ value }) => value))

describe('parseCsv', () => {
  it('zerlegt Zeilen mit Windows- und Unix-Zeilenenden', () => {
    expect(values('a,b\r\nc,d\ne,')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
      ['e', ''],
    ])
  })

  it('versteht Anführungszeichen mit Trennzeichen, Umbruch und Verdopplung', () => {
    const rows = parseCsv('"Muster, Ben";"Zeile 1\nZeile 2";"sagt ""Hallo"""\nx;y;z', ';')
    expect(rows[0]?.cells.map(({ value }) => value)).toEqual([
      'Muster, Ben',
      'Zeile 1\nZeile 2',
      'sagt "Hallo"',
    ])
    expect(rows[0]?.cells[2]?.raw).toBe('"sagt ""Hallo"""')
    // Die nächste Zeile zählt den Umbruch in der Zelle mit
    expect(rows.map(({ line }) => line)).toEqual([1, 3])
  })

  it('übersteht ein Anführungszeichen, das nie schliesst', () => {
    expect(values('a,"b\nc,d')).toEqual([
      ['a', '"b'],
      ['c', 'd'],
    ])
  })

  it('übergeht leere Zeilen und eine leere Datei', () => {
    expect(values('a,b\n\n\nc,d\n')).toHaveLength(2)
    expect(values('')).toEqual([])
  })
})

describe('detectDelimiter', () => {
  it('erkennt Komma, Semikolon, Tabulator und Strich', () => {
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',')
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t')
    expect(detectDelimiter('a|b\n1|2')).toBe('|')
    // Beträge mit Komma täuschen nicht
    expect(detectDelimiter('Artikel;Preis\nStift;1,20\nHeft;3,50\nBuch;12')).toBe(';')
    // Text mit Kommas auch nicht
    expect(detectDelimiter('Name;Notiz\nA;gut, schön, neu\nB;ok')).toBe(';')
  })

  it('befolgt die Angabe von Excel und nimmt sonst das Komma', () => {
    expect(detectDelimiter('sep=|\na,b|c\n')).toBe('|')
    expect(detectDelimiter('nur eine Spalte\nzwei')).toBe(',')
  })
})

describe('readCsv', () => {
  it('trennt die Kopfzeile ab und meldet Zeilen mit anderer Spaltenzahl', () => {
    const table = readCsv('sep=;\nName;Ort\nA;Bern\nB\nC;Basel;4000\n', ';')
    expect(table.header?.cells.map(({ value }) => value)).toEqual(['Name', 'Ort'])
    expect(table.rows).toHaveLength(3)
    expect(table.uneven.map(({ line }) => line)).toEqual([4, 5])
  })

  it('lässt die angeschnittene letzte Zeile weg', () => {
    expect(readCsv('a,b\n1,2\n3', ',', true)).toMatchObject({ uneven: [], columns: 2 })
  })
})

describe('isNumeric', () => {
  it('erkennt Zahlen und Beträge', () => {
    for (const value of ['12', "1'234.50", '-3,5', 'CHF 20.00', '15 %', '€ 5']) {
      expect(isNumeric(value), value).toBe(true)
    }
    for (const value of ['', 'A12', '12.03.2026 Bern', '-']) {
      expect(isNumeric(value), value).toBe(false)
    }
  })
})
