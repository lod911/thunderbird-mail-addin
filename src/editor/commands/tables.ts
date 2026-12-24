import type { Command } from '../../core/commands/registry'
import { toHex } from '../../editor-module/color'
import { firstCaretPoint } from '../../editor-module/editing/delete-range'
import type { Edit } from '../../editor-module/editing/edit'
import { insertBlock } from '../../editor-module/format/blocks'
import { type CellContext, selectRange } from '../../editor-module/table/cell-selection'
import {
  type BorderPreset,
  fillCells,
  measureColumnWidths,
  setBorders,
  setColumnWidths,
  setVerticalAlign,
} from '../../editor-module/table/cell-style'
import {
  addCalculation,
  alignByType,
  CALCULATION_LABELS,
  type Condition,
  calculateInRow,
  createTable,
  isSortedAscending,
  matchingCells,
  numericColumns,
  repairTable,
  sortTable,
  tableProblems,
  toggleMobileScroll,
} from '../../editor-module/table/content'
import { hasHeaderRow, TableGrid } from '../../editor-module/table/grid'
import { applyLayout, layoutOf, toggleHeaderRow } from '../../editor-module/table/layouts'
import { canFormat, formatCells, NUMBER_FORMATS } from '../../editor-module/table/number-format'
import {
  caretInCell,
  deleteColumns,
  deleteRows,
  deleteTable,
  insertColumns,
  insertRows,
  mergeCells,
  splitCell,
} from '../../editor-module/table/structure'
import type { App } from '../app'
import { parseColorName } from './color-names'

type Change = (edit: Edit, context: CellContext, argument: string | undefined, app: App) => void

interface TableCommand {
  id: string
  label: string
  keywords: string[]
  icon?: string
  shortcuts?: string[]
  /** Ändert nur das Aussehen: lässt sich beim Darüberfahren zeigen */
  hasPreview?: boolean
  isEnabled?: (context: CellContext) => boolean
  isActive?: (context: CellContext, app: App) => boolean
  change: Change
  after?: (app: App, context: CellContext) => void
  parseArgument?: Command<App>['parseArgument']
}

function tableCommand(options: TableCommand): Command<App> {
  const { id, label, keywords, icon, shortcuts, change, parseArgument } = options
  return {
    id,
    label,
    keywords: [...keywords, 'tabelle', 'table'],
    group: 'table',
    ...(icon ? { icon } : {}),
    ...(shortcuts ? { shortcuts } : {}),
    ...(parseArgument ? { parseArgument } : {}),
    isEnabled: ({ table }) =>
      table !== null && (options.isEnabled ? options.isEnabled(table) : true),
    isActive: (app) => app.table !== null && options.isActive?.(app.table, app) === true,
    run: (app, argument) => {
      const { table, editor } = app
      if (!table || !editor) return
      editor.run(id, (edit) => change(edit, table, argument, app))
      options.after?.(app, table)
    },
    ...(options.hasPreview
      ? {
          preview: (app: App, argument?: string) => {
            const { table, editor } = app
            if (table && editor) {
              editor.showPreview((edit) => change(edit, table, argument, app))
            }
          },
        }
      : {}),
  }
}

/** Wie viele Zeilen/Spalten gemeint sind: so viele, wie markiert sind. */
const rowCount = ({ range, cells }: CellContext) =>
  cells.length > 1 ? range.bottom - range.top + 1 : 1
const columnCount = ({ range, cells }: CellContext) =>
  cells.length > 1 ? range.right - range.left + 1 : 1

const BORDERS: [BorderPreset, string, string[]][] = [
  ['all', 'Alle Linien', ['all borders']],
  ['outer', 'Rahmen aussen', ['outside borders']],
  ['inner', 'Linien innen', ['inside borders']],
  ['horizontal', 'Waagrechte Linien innen', ['horizontal borders']],
  ['vertical', 'Senkrechte Linien innen', ['vertical borders']],
  ['top', 'Linie oben', ['top border']],
  ['bottom', 'Linie unten', ['bottom border']],
  ['left', 'Linie links', ['left border']],
  ['right', 'Linie rechts', ['right border']],
  ['none', 'Keine Linien', ['no border', 'entfernen']],
]

export const BORDER_PRESETS = BORDERS.map(([preset, label]) => ({ preset, label }))

export const tableCommands: Command<App>[] = [
  {
    id: 'table.insert',
    label: 'Tabelle einfügen',
    keywords: ['insert table', 'neu'],
    shortcuts: ['Ctrl+Shift+T'],
    icon: 'table',
    group: 'insert',
    run: (app, argument) => {
      const size = /^(\d+)x(\d+)$/.exec(argument ?? '')
      if (!size) {
        app.update({ dialog: { kind: 'table', rows: 4, cols: 3 }, popover: null })
        return
      }
      insertTable(app, Number(size[2]), Number(size[1]), true)
    },
    parseArgument: (text) => {
      const match = /^(?:tabelle|table)\s+(\d{1,2})\s*[x×*]\s*(\d{1,2})$/i.exec(text.trim())
      const [, cols, rows] = match ?? []
      if (!Number(cols) || !Number(rows)) return null
      return {
        argument: `${cols}x${rows}`,
        label: `Tabelle einfügen: ${cols} Spalten × ${rows} Zeilen`,
      }
    },
  },
  tableCommand({
    id: 'table.rowAbove',
    label: 'Zeile oberhalb einfügen',
    keywords: ['insert row above', 'darüber'],
    icon: 'rowAbove',
    change: (edit, context) =>
      insertRows(edit, context.table, context.range.top, rowCount(context), context.range.top),
  }),
  tableCommand({
    id: 'table.rowBelow',
    label: 'Zeile unterhalb einfügen',
    keywords: ['insert row below', 'darunter'],
    icon: 'rowBelow',
    shortcuts: ['Ctrl+Enter'],
    change: (edit, context) =>
      insertRows(
        edit,
        context.table,
        context.range.bottom + 1,
        rowCount(context),
        context.range.bottom,
      ),
  }),
  tableCommand({
    id: 'table.columnLeft',
    label: 'Spalte links einfügen',
    keywords: ['insert column left'],
    icon: 'columnLeft',
    change: (edit, context) =>
      insertColumns(
        edit,
        context.table,
        context.range.left,
        columnCount(context),
        context.range.left,
      ),
  }),
  tableCommand({
    id: 'table.columnRight',
    label: 'Spalte rechts einfügen',
    keywords: ['insert column right'],
    icon: 'columnRight',
    change: (edit, context) =>
      insertColumns(
        edit,
        context.table,
        context.range.right + 1,
        columnCount(context),
        context.range.right,
      ),
  }),
  tableCommand({
    id: 'table.deleteRow',
    label: 'Zeile löschen',
    keywords: ['delete row', 'entfernen'],
    icon: 'deleteRow',
    change: (edit, { table, range }) => {
      deleteRows(edit, table, range.top, range.bottom)
      if (table.isConnected) caretInCell(edit, table, range.top, range.left)
    },
    after: clearCellSelection,
  }),
  tableCommand({
    id: 'table.deleteColumn',
    label: 'Spalte löschen',
    keywords: ['delete column', 'entfernen'],
    icon: 'deleteColumn',
    change: (edit, { table, range }) => {
      deleteColumns(edit, table, range.left, range.right)
      if (table.isConnected) caretInCell(edit, table, range.top, range.left)
    },
    after: clearCellSelection,
  }),
  tableCommand({
    id: 'table.delete',
    label: 'Tabelle löschen',
    keywords: ['delete table', 'entfernen'],
    icon: 'trash',
    change: (edit, { table }) => deleteTable(edit, table),
    after: clearCellSelection,
  }),
  tableCommand({
    id: 'table.merge',
    label: 'Zellen verbinden',
    keywords: ['merge cells', 'zusammenführen'],
    icon: 'merge',
    hasPreview: true,
    isEnabled: ({ cells }) => cells.length > 1,
    change: (edit, { table, range }) => {
      mergeCells(edit, table, range)
    },
    after: (app, { table, range }) => {
      const cell = new TableGrid(table).at(range.top, range.left)?.cell
      app.editor?.setCells(cell ? [cell] : [])
    },
  }),
  tableCommand({
    id: 'table.split',
    label: 'Zelle teilen (nebeneinander)',
    keywords: ['split cell', 'trennen'],
    icon: 'split',
    hasPreview: true,
    change: (edit, { active }) => splitCell(edit, active.cell, 'columns'),
    after: clearCellSelection,
  }),
  tableCommand({
    id: 'table.splitRows',
    label: 'Zelle teilen (untereinander)',
    keywords: ['split cell', 'trennen'],
    icon: 'splitRows',
    hasPreview: true,
    change: (edit, { active }) => splitCell(edit, active.cell, 'rows'),
    after: clearCellSelection,
  }),
  tableCommand({
    id: 'table.header',
    label: 'Kopfzeile ein/aus',
    keywords: ['header row', 'überschrift'],
    icon: 'headerRow',
    isActive: ({ table }) => hasHeaderRow(table),
    change: (edit, { table }, _, app) =>
      toggleHeaderRow(edit, table, layoutOf(table, app.layouts) ?? app.tableLayout),
    after: clearCellSelection,
  }),
  tableCommand({
    id: 'table.layout',
    label: 'Tabellen-Layout anwenden',
    keywords: ['table style', 'design', 'hausstil'],
    icon: 'layout',
    hasPreview: true,
    change: (edit, { table }, argument, app) => {
      const layout = app.layouts.find(({ id, name }) => id === argument || name === argument)
      if (layout) applyLayout(edit, table, layout)
      else app.update({ popover: 'layouts' })
    },
    parseArgument: (text) => {
      const wanted = /^(?:layout|design)\s+(\S.*)$/i.exec(text.trim())?.[1]?.toLowerCase()
      const names: Record<string, string> = {
        schlicht: 'plain',
        linien: 'lines',
        blau: 'blue',
        grün: 'green',
        anthrazit: 'dark',
        ohne: 'none',
      }
      const name = Object.keys(names).find((entry) => wanted && entry.startsWith(wanted))
      return name ? { argument: names[name] as string, label: `Tabellen-Layout: ${name}` } : null
    },
  }),
  {
    id: 'table.saveLayout',
    label: 'Gestaltung als Hausstil speichern …',
    keywords: ['save table style', 'layout', 'tabelle'],
    icon: 'save',
    group: 'table',
    isEnabled: ({ table }) => table !== null,
    run: (app) => app.update({ dialog: { kind: 'layoutName' }, popover: null }),
  },
  tableCommand({
    id: 'table.fill',
    label: 'Zellfarbe',
    keywords: ['cell color', 'hintergrund', 'background', 'fill'],
    icon: 'fill',
    hasPreview: true,
    change: (edit, { cells }, argument) => fillCells(edit, cells, argument || null),
    parseArgument: (text) => {
      const name = /^(?:zellfarbe|zelle|fill)\s+(\S+)$/i.exec(text.trim())?.[1]
      const color = name && parseColorName(name, true)
      return color ? { argument: color.value, label: `Zellfarbe: ${color.name}` } : null
    },
  }),
  ...BORDERS.map(([preset, label, keywords]) =>
    tableCommand({
      id: `border.${preset}`,
      label: `Rahmen: ${label}`,
      keywords: ['border', 'rahmen', ...keywords],
      icon: 'borders',
      hasPreview: true,
      change: (edit, { table, range }, _, app) =>
        setBorders(edit, table, range, preset, app.borderLine),
    }),
  ),
  {
    id: 'border.pen',
    label: 'Rahmen-Stift: Linien zeichnen',
    keywords: ['draw border', 'tabelle', 'linie'],
    icon: 'pen',
    group: 'table',
    isEnabled: ({ table }) => table !== null,
    isActive: ({ view }) => view.pen?.tool === 'draw',
    run: (app) => {
      const isOn = app.view.pen?.tool === 'draw'
      app.update({ pen: isOn ? null : { tool: 'draw', line: app.borderLine }, popover: null })
    },
  },
  {
    id: 'border.eraser',
    label: 'Rahmen-Radierer: Linien entfernen',
    keywords: ['erase border', 'tabelle', 'linie'],
    icon: 'eraser',
    group: 'table',
    isEnabled: ({ table }) => table !== null,
    isActive: ({ view }) => view.pen?.tool === 'erase',
    run: (app) => {
      const isOn = app.view.pen?.tool === 'erase'
      app.update({ pen: isOn ? null : { tool: 'erase', line: app.borderLine }, popover: null })
    },
  },
  ...(
    [
      ['top', 'Oben ausrichten', 'valignTop'],
      ['middle', 'Mittig ausrichten', 'valignMiddle'],
      ['bottom', 'Unten ausrichten', 'valignBottom'],
    ] as const
  ).map(([value, label, icon]) =>
    tableCommand({
      id: `table.valign.${value}`,
      label: `Zelle: ${label}`,
      keywords: ['vertical align', 'vertikal'],
      icon,
      isActive: ({ active }) => getComputedStyle(active.cell).verticalAlign === value,
      change: (edit, { cells }) => setVerticalAlign(edit, cells, value),
    }),
  ),
  tableCommand({
    id: 'table.alignByType',
    label: 'Zahlen rechts, Datum einheitlich',
    keywords: ['align numbers', 'spaltentyp', 'ausrichten', 'datum'],
    icon: 'numbers',
    change: (edit, { table }) => alignByType(edit, table),
  }),
  tableCommand({
    id: 'table.equalWidths',
    label: 'Spalten gleich breit',
    keywords: ['distribute columns', 'verteilen'],
    icon: 'equalWidths',
    change: (edit, { table }) => {
      const widths = measureColumnWidths(table)
      const average = widths.reduce((sum, width) => sum + width, 0) / widths.length
      setColumnWidths(
        edit,
        table,
        widths.map(() => average),
      )
    },
  }),
  tableCommand({
    id: 'table.autoWidth',
    label: 'Breite dem Inhalt anpassen',
    keywords: ['auto fit', 'automatisch'],
    icon: 'autoWidth',
    change: (edit, { table, grid }) => {
      setColumnWidths(edit, table, [])
      for (const { cell } of grid.cells) edit.setStyle(cell, 'width', null)
    },
  }),
  tableCommand({
    id: 'table.mobile',
    label: 'Auf dem Handy seitlich scrollen',
    keywords: ['mobile', 'scroll', 'breit'],
    icon: 'phone',
    isActive: ({ table }) => table.parentElement?.style.overflowX === 'auto',
    change: (edit, { table }) => toggleMobileScroll(edit, table),
  }),
  tableCommand({
    id: 'table.repair',
    label: 'Tabelle reparieren',
    keywords: ['repair table', 'fix', 'aufräumen', 'normalisieren'],
    icon: 'repair',
    change: (edit, { table }, _, app) => {
      const layout = layoutOf(table, app.layouts)
      repairTable(edit, table, layout ?? app.tableLayout)
    },
    after: (app, { table }) => {
      clearCellSelection(app)
      const problems = tableProblems(table)
      app.showMessage(
        problems.length === 0 ? 'Tabelle ist in Ordnung.' : `Noch offen: ${problems.join(', ')}`,
        problems.length > 0,
      )
    },
  }),
  ...(Object.keys(CALCULATION_LABELS) as (keyof typeof CALCULATION_LABELS)[]).map((kind) =>
    tableCommand({
      id: `calc.${kind}`,
      label: `Ergebniszeile: ${CALCULATION_LABELS[kind]}`,
      keywords: [
        'calculate',
        'rechnen',
        kind,
        ...(kind === 'average' ? ['durchschnitt', 'mean'] : []),
      ],
      icon: 'sum',
      change: (edit, { table, range, cells }, _, app) => {
        const numeric = numericColumns(table)
        const wanted =
          cells.length > 1
            ? Array.from(
                { length: columnCount({ range, cells } as CellContext) },
                (_, i) => range.left + i,
              )
            : numeric.includes(range.left)
              ? [range.left]
              : numeric
        const columns = kind === 'count' ? wanted : wanted.filter((col) => numeric.includes(col))
        if (columns.length > 0) addCalculation(edit, table, columns, kind)
        else app.showMessage('In dieser Spalte stehen keine Zahlen zum Rechnen.', true)
      },
    }),
  ),
  ...(Object.keys(CALCULATION_LABELS) as (keyof typeof CALCULATION_LABELS)[]).map((kind) =>
    tableCommand({
      id: `calcHere.${kind}`,
      label: `In dieser Zelle: ${CALCULATION_LABELS[kind]} der Zellen darüber`,
      keywords: [
        'calculate',
        'rechnen',
        'zeile',
        kind,
        ...(kind === 'average' ? ['durchschnitt', 'mean'] : []),
      ],
      icon: 'sum',
      isEnabled: ({ range }) => range.bottom > 0,
      change: (edit, { table, range }, _, app) => {
        // Bei mehreren markierten Zeilen gehört das Ergebnis in die unterste, wie in Excel
        const columns = Array.from(
          { length: range.right - range.left + 1 },
          (_, i) => range.left + i,
        )
        const count = calculateInRow(edit, table, range.bottom, columns, kind)
        if (count > 0) caretInCell(edit, table, range.bottom, range.left)
        else app.showMessage('Über dieser Zelle stehen keine Zahlen zum Rechnen.', true)
      },
      after: clearCellSelection,
    }),
  ),
  ...NUMBER_FORMATS.map(({ id, label, example, keywords }) =>
    tableCommand({
      id: `number.${id}`,
      label: `Zahlenformat: ${label}${example ? ` (${example})` : ''}`,
      keywords: ['number format', 'zahl', 'formatieren', ...keywords],
      icon: 'numberFormat',
      hasPreview: true,
      isEnabled: ({ cells }) => cells.some((cell) => canFormat(cell, id)),
      change: (edit, { table, cells, active }) => {
        formatCells(edit, table, cells, id)
        if (cells.length === 1) caretInCell(edit, table, active.row, active.col)
      },
    }),
  ),
  sortCommand('table.sortAscending', 'Aufsteigend sortieren', ['sort ascending', 'a-z'], false),
  sortCommand('table.sortDescending', 'Absteigend sortieren', ['sort descending', 'z-a'], true),
  {
    id: 'table.condition',
    label: 'Bedingte Formatierung …',
    keywords: ['conditional formatting', 'regel', 'tabelle', 'einfärben'],
    icon: 'condition',
    group: 'table',
    isEnabled: ({ table }) => table !== null,
    run: (app) => app.update({ dialog: { kind: 'condition' }, popover: null }),
  },
  {
    id: 'table.selectRow',
    label: 'Zeile markieren',
    keywords: ['select row', 'tabelle'],
    shortcuts: ['Shift+Space'],
    group: 'table',
    // Das Leerzeichen gehört beim Schreiben dem Text
    isEnabled: ({ table, editor }) => table !== null && (editor?.cells.length ?? 0) > 0,
    run: ({ table, editor }) => {
      if (table && editor) {
        selectRange(editor, table.grid, table.grid.rowRange(table.range.top, table.range.bottom))
      }
    },
  },
  {
    id: 'table.selectColumn',
    label: 'Spalte markieren',
    keywords: ['select column', 'tabelle'],
    group: 'table',
    isEnabled: ({ table }) => table !== null,
    run: ({ table, editor }) => {
      if (table && editor) {
        selectRange(editor, table.grid, table.grid.columnRange(table.range.left, table.range.right))
      }
    },
  },
  {
    id: 'table.selectAll',
    label: 'Tabelle markieren',
    keywords: ['select table'],
    group: 'table',
    isEnabled: ({ table }) => table !== null,
    run: ({ table, editor }) => {
      if (table && editor) selectRange(editor, table.grid, table.grid.fullRange)
    },
  },
]

function sortCommand(
  id: string,
  label: string,
  keywords: string[],
  descending: boolean,
): Command<App> {
  return tableCommand({
    id,
    label,
    keywords,
    icon: descending ? 'sortDescending' : 'sortAscending',
    change: (edit, { table, active }, _, app) => sortBy(edit, table, active.col, descending, app),
    after: clearCellSelection,
  })
}

function sortBy(
  edit: Edit,
  table: HTMLTableElement,
  col: number,
  descending: boolean,
  app: App,
): void {
  if (!sortTable(edit, table, col, descending)) {
    app.showMessage('Über Zeilen verbundene Zellen lassen sich nicht sortieren.', true)
  }
}

/** Klick auf das Sortier-Symbol der Kopfzeile: auf-, beim nächsten Mal absteigend. */
export function toggleSort(app: App, table: HTMLTableElement, col: number): void {
  const descending = isSortedAscending(table, col)
  app.editor?.run('table.sort', (edit) => sortBy(edit, table, col, descending, app))
  clearCellSelection(app)
}

function clearCellSelection({ editor }: App): void {
  editor?.setCells([])
}

export function insertTable(app: App, rows: number, cols: number, header: boolean): void {
  app.editor?.run('table.insert', (edit) => {
    const table = createTable(document, rows, cols, header)
    insertBlock(edit, table)
    applyLayout(edit, table, app.tableLayout)
    const first = table.rows[0]?.cells[0]
    if (first) edit.setCaret(firstCaretPoint(first))
  })
}

/** Färbt alle Zellen ein, auf die die Regel zutrifft; liefert ihre Anzahl. */
export function applyCondition(app: App, condition: Condition, color: string, preview = false) {
  const { table, editor } = app
  if (!table || !editor) return 0
  const { grid, cells, range } = table
  const first = hasHeaderRow(table.table) ? 1 : 0
  // Ohne Markierung gilt die Regel für die ganze Spalte
  const scope =
    cells.length > 1
      ? cells
      : grid.cellsIn({ ...grid.columnRange(range.left), top: first }).map(({ cell }) => cell)
  const matches = matchingCells(scope, condition)
  const change = (edit: Edit) => fillCells(edit, matches, color)
  if (preview) editor.showPreview(change)
  else if (matches.length > 0) {
    editor.run('table.condition', change)
    app.rememberColor(toHex(color))
  }
  return matches.length
}
