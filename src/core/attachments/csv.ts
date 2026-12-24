export type Delimiter = ',' | ';' | '\t' | '|'

export const DELIMITERS: readonly { value: Delimiter; label: string }[] = [
  { value: ',', label: 'Komma' },
  { value: ';', label: 'Semikolon' },
  { value: '\t', label: 'Tabulator' },
  { value: '|', label: 'Strich |' },
]

export interface CsvCell {
  /** Wie in der Datei, mit Anführungszeichen */
  raw: string
  value: string
}

export interface CsvRow {
  /** Zeile in der Datei, ab 1; eine Zelle kann mehrere Zeilen belegen */
  line: number
  cells: CsvCell[]
}

/**
 * Zerlegt CSV nach RFC 4180: Zellen in Anführungszeichen dürfen Trennzeichen und Zeilenumbrüche
 * enthalten, verdoppelte Anführungszeichen stehen für eines. Leere Zeilen fallen weg.
 */
export function parseCsv(text: string, delimiter: Delimiter, maxRows = Infinity): CsvRow[] {
  const rows: CsvRow[] = []
  let at = 0
  let line = 1
  while (at < text.length && rows.length < maxRows) {
    const row: CsvRow = { line, cells: [] }
    for (;;) {
      const end =
        text[at] === '"' ? endOfQuoted(text, at, delimiter) : endOfPlain(text, at, delimiter)
      const raw = text.slice(at, end)
      row.cells.push({ raw, value: cellValue(raw) })
      line += raw.split('\n').length - 1
      at = end
      if (text[at] !== delimiter) break
      at++
    }
    if (text[at] === '\r') at++
    if (text[at] === '\n') at++
    line++
    if (row.cells.length > 1 || row.cells[0]?.raw.trim()) rows.push(row)
  }
  return rows
}

function endOfPlain(text: string, start: number, delimiter: Delimiter): number {
  let at = start
  while (at < text.length && text[at] !== delimiter && text[at] !== '\n' && text[at] !== '\r') at++
  return at
}

function endOfQuoted(text: string, start: number, delimiter: Delimiter): number {
  let quote = text.indexOf('"', start + 1)
  while (quote >= 0 && text[quote + 1] === '"') quote = text.indexOf('"', quote + 2)
  // Nie geschlossen: Sonst verschluckte ein einzelnes Zeichen den Rest der Datei
  return endOfPlain(text, quote < 0 ? start : quote + 1, delimiter)
}

function cellValue(raw: string): string {
  const quoted = /^"([\s\S]*)"\s*$/.exec(raw)
  return quoted ? (quoted[1] as string).replaceAll('""', '"') : raw
}

const SAMPLE_ROWS = 50

/**
 * Trennzeichen, das die Zeilen am gleichmässigsten teilt; bei Gleichstand jenes mit mehr Spalten.
 * Excel schreibt es auf Wunsch selbst in die erste Zeile: `sep=;`.
 */
export function detectDelimiter(text: string): Delimiter {
  const declared = declaredDelimiter(text)
  if (declared) return declared
  let best: { value: Delimiter; score: number } = { value: ',', score: 0 }
  for (const { value } of DELIMITERS) {
    const counts = parseCsv(text, value, SAMPLE_ROWS).map(({ cells }) => cells.length)
    const columns = mostFrequent(counts)
    if (columns < 2) continue
    const share = counts.filter((count) => count === columns).length / counts.length
    const score = share + Math.min(columns, 50) / 1000
    if (score > best.score) best = { value, score }
  }
  return best.value
}

const DECLARATION = /^sep=([,;\t|])\r?\n/i

const declaredDelimiter = (text: string) => DECLARATION.exec(text)?.[1] as Delimiter | undefined

function mostFrequent(values: readonly number[]): number {
  const counts = new Map<number, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
}

export interface CsvTable {
  /** Erste Zeile */
  header: CsvRow | null
  rows: CsvRow[]
  /** Spalten der Kopfzeile */
  columns: number
  /** Zeilen mit anderer Spaltenzahl als die Kopfzeile */
  uneven: CsvRow[]
}

/** `isCut`: Die letzte Zeile ist angeschnitten und fällt weg. */
export function readCsv(text: string, delimiter: Delimiter, isCut = false): CsvTable {
  const all = parseCsv(text, delimiter)
  if (isCut) all.pop()
  if (declaredDelimiter(text)) all.shift()
  const [header = null, ...rows] = all
  const columns = header?.cells.length ?? 0
  return { header, rows, columns, uneven: rows.filter(({ cells }) => cells.length !== columns) }
}

/** Zahl, Betrag oder Prozent: gehört in der Tabelle nach rechts */
export const isNumeric = (value: string) =>
  /^\s*[-+]?(CHF|EUR|USD|[€$£])?\s*[-+]?\d[\d'’.,\u00a0\u202f ]*\s*(%|CHF|EUR|USD|[€$£])?\s*$/.test(
    value,
  )
