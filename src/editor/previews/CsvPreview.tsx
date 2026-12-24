import { useMemo, useRef, useState } from 'preact/hooks'
import {
  type CsvRow,
  type CsvTable,
  DELIMITERS,
  type Delimiter,
  detectDelimiter,
  isNumeric,
  readCsv,
} from '../../core/attachments/csv'
import { BINARY, CutNote, Loaded } from './Loaded'
import { type FileText, readText } from './read-text'
import type { PreviewProps } from './viewers'

/** So viele Farben, dann beginnt es von vorn (text-previews.css) */
const COLORS = 10
/** Mehr Zeilen auf einmal machten den Bereich träge */
const FIRST_ROWS = 500
const MORE_ROWS = 1000
/** So viele abweichende Zeilen werden einzeln genannt */
const NAMED_ROWS = 6

/**
 * CSV als Tabelle oder als Text mit einer Farbe je Spalte, nach dem Vorbild von «Rainbow CSV»
 * (S8.4): Trennzeichen erkannt oder gewählt, Spalte beim Zeigen genannt, Zeilen mit abweichender
 * Spaltenzahl gemeldet.
 */
export default function CsvPreview({ file }: PreviewProps) {
  return (
    <Loaded file={file} load={readText} empty={BINARY}>
      {(text) => <CsvView file={file} text={text} />}
    </Loaded>
  )
}

function CsvView({ file, text: { text, isCut } }: { file: File; text: FileText }) {
  const detected = useMemo(() => detectDelimiter(text), [text])
  const [chosen, setChosen] = useState<Delimiter | null>(null)
  const [isTable, setTable] = useState(true)
  const [limit, setLimit] = useState(FIRST_ROWS)
  const body = useRef<HTMLDivElement>(null)
  const place = useRef<HTMLSpanElement>(null)
  const delimiter = chosen ?? detected
  const table = useMemo(() => readCsv(text, delimiter, isCut), [text, delimiter, isCut])
  const { header, rows, columns, uneven } = table
  if (!header) return <p class="preview-note">Diese Datei ist leer.</p>

  const summary = `${count(rows.length, 'Zeile', 'Zeilen')}, ${count(columns, 'Spalte', 'Spalten')}`
  /** Nennt die Spalte unter dem Zeiger, ohne die ganze Tabelle neu zu zeichnen */
  const namePlace = ({ target }: MouseEvent) => {
    if (!place.current) return
    const cell = (target as Element).closest<HTMLElement>('[data-column]')
    const row = cell?.closest<HTMLElement>('[data-line]')
    const column = Number(cell?.dataset.column)
    const title = header.cells[column]?.value.trim()
    place.current.textContent = cell
      ? `Spalte ${column + 1}${title ? ` «${title}»` : ''}, Zeile ${row?.dataset.line}`
      : summary
  }
  const goToLine = (line: number) => {
    const index = rows.findIndex((row) => row.line === line)
    if (index >= limit) setLimit(index + MORE_ROWS)
    // Erst nach dem Zeichnen ist die Zeile sicher da
    requestAnimationFrame(() =>
      setTimeout(() => {
        body.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center' })
      }),
    )
  }
  const view = (value: boolean, id: string, label: string) => (
    <button
      type="button"
      class={isTable === value ? 'tool active' : 'tool'}
      aria-pressed={isTable === value}
      data-csv={id}
      onClick={() => setTable(value)}
    >
      {label}
    </button>
  )

  return (
    <>
      <div class="preview-tools">
        {view(true, 'table', 'Tabelle')}
        {view(false, 'text', 'Farbiger Text')}
        <select
          class="csv-delimiter"
          aria-label="Trennzeichen"
          title="Trennzeichen"
          value={chosen ?? ''}
          onChange={({ currentTarget: { value } }) =>
            setChosen((value || null) as Delimiter | null)
          }
        >
          <option value="">Erkannt: {nameOf(detected)}</option>
          {DELIMITERS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span ref={place} class="preview-info csv-place">
          {summary}
        </span>
      </div>
      {isCut && <CutNote file={file} />}
      {uneven.length > 0 && (
        <p class="preview-warning csv-uneven">
          {count(uneven.length, 'Zeile hat', 'Zeilen haben')} nicht {columns}{' '}
          {columns === 1 ? 'Spalte' : 'Spalten'} wie die Kopfzeile:{' '}
          {uneven.slice(0, NAMED_ROWS).map(({ line, cells }) => (
            <button key={line} type="button" class="link" onClick={() => goToLine(line)}>
              Zeile {line} ({cells.length})
            </button>
          ))}
          {uneven.length > NAMED_ROWS && '…'}
        </p>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: nennt nur die Spalte unter dem Zeiger */}
      {/* biome-ignore lint/a11y/useKeyWithMouseEvents: die Spalte steht auch in der Kopfzeile */}
      <div
        ref={body}
        class="csv-body"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: mit den Tasten blättern
        tabIndex={0}
        onMouseOver={namePlace}
        onMouseLeave={() => {
          if (place.current) place.current.textContent = summary
        }}
      >
        {isTable ? (
          <Grid table={table} limit={limit} />
        ) : (
          <Rainbow rows={[header, ...rows.slice(0, limit)]} delimiter={delimiter} />
        )}
        {rows.length > limit && (
          <button type="button" class="csv-more" onClick={() => setLimit(limit + MORE_ROWS)}>
            Weitere Zeilen zeigen ({rows.length - limit} übrig)
          </button>
        )}
      </div>
    </>
  )
}

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`

const nameOf = (delimiter: Delimiter) =>
  DELIMITERS.find(({ value }) => value === delimiter)?.label ?? delimiter

function Grid({ table, limit }: { table: CsvTable; limit: number }) {
  const { header, rows, columns } = table
  return (
    <table class="csv-table">
      <thead>
        <tr data-line={header?.line}>
          <th class="csv-line" aria-label="Zeile" />
          {header?.cells.map(({ value }, column) => (
            <th key={column} scope="col" data-column={column} class={colorOf(column)}>
              {value}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.slice(0, limit).map(({ line, cells }) => (
          <tr key={line} data-line={line} class={cells.length === columns ? undefined : 'uneven'}>
            <th class="csv-line" scope="row">
              {line}
            </th>
            {cells.map(({ value }, column) => (
              <td key={column} data-column={column} class={isNumeric(value) ? 'number' : undefined}>
                {value}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Rainbow({ rows, delimiter }: { rows: readonly CsvRow[]; delimiter: Delimiter }) {
  return (
    <pre class="csv-text">
      {rows.map(({ line, cells }) => (
        <div key={line} data-line={line}>
          {cells.map(({ raw }, column) => (
            <span key={column} data-column={column} class={colorOf(column)}>
              {column > 0 && delimiter}
              {raw}
            </span>
          ))}
        </div>
      ))}
    </pre>
  )
}

const colorOf = (column: number) => `csv-color-${column % COLORS}`
