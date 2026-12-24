import { afterEach, describe, expect, it } from 'vitest'
import { closeArea, openEditor } from '../../../tests/support/editing'
import type { Edit } from '../editing/edit'
import { DEFAULT_LINE, fillCells, setBorders, setColumnWidths, setRowHeight } from './cell-style'
import {
  addCalculation,
  alignByType,
  clearCells,
  copyCells,
  createTable,
  fillRange,
  isSortedAscending,
  looksLikeHeader,
  matchingCells,
  numericColumns,
  pasteCells,
  repairTable,
  setCellText,
  sortTable,
  tableFromRows,
  tableProblems,
  toggleMobileScroll,
} from './content'
import { cellText, hasHeaderRow, TableGrid } from './grid'
import {
  applyLayout,
  captureLayout,
  DEFAULT_LAYOUT,
  layoutOf,
  TABLE_LAYOUTS,
  toggleHeaderRow,
} from './layouts'
import { stripesOf } from './stripes'
import {
  caretInCell,
  deleteColumns,
  deleteRows,
  insertColumns,
  insertRows,
  mergeCells,
  moveColumns,
  moveRows,
  splitCell,
} from './structure'

afterEach(closeArea)

/** Tabelle aus Kurzschrift: Zeilen mit «/», Zellen mit Leerzeichen; `a:2x1` = colspan x rowspan. */
function tableHtml(text: string): string {
  const rows = text.split('/').map((row) => {
    const cells = row
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((cell) => {
        const [value = '', spans] = cell.split(':')
        const [colspan, rowspan] = (spans ?? '1x1').split('x').map(Number)
        const attributes =
          (Number(rowspan) > 1 ? ` rowspan="${rowspan}"` : '') +
          (Number(colspan) > 1 ? ` colspan="${colspan}"` : '')
        return `<td${attributes}>${value === '_' ? '<br>' : value}</td>`
      })
    return `<tr>${cells.join('')}</tr>`
  })
  return `<table><tbody>${rows.join('')}</tbody></table>`
}

/** Raster als Text: jede Stelle zeigt den Inhalt der Zelle, die sie belegt. */
function show(table: HTMLTableElement): string {
  const grid = new TableGrid(table)
  return grid.rows
    .map((_, row) =>
      Array.from({ length: grid.width }, (_, col) => {
        const info = grid.at(row, col)
        return info ? cellText(info.cell) || '_' : '!'
      }).join(' '),
    )
    .join(' / ')
}

function open(text: string) {
  const { editor, root } = openEditor(`<p>davor</p>${tableHtml(text)}<p>danach</p>`)
  const table = root.querySelector('table') as HTMLTableElement
  return {
    editor,
    root,
    table,
    /** Führt die Änderung aus und prüft, dass Rückgängig alles wiederherstellt. */
    change(action: (edit: Edit) => void): string {
      const before = root.cloneNode(true)
      editor.run('test', action)
      const after = root.cloneNode(true)
      const shown = table.isConnected ? show(table) : 'weg'
      // Knotenvergleich: Die Reihenfolge der Attribute darf sich ändern
      editor.undo()
      expect(root.isEqualNode(before)).toBe(true)
      editor.redo()
      expect(root.isEqualNode(after)).toBe(true)
      return shown
    },
  }
}

describe('Raster', () => {
  it('löst verbundene Zellen auf', () => {
    const { table } = open('a:2x1 b / c d e:1x2 / f g')
    expect(show(table)).toBe('a a b / c d e / f g e')
    const grid = new TableGrid(table)
    expect(grid.rangeOf([grid.at(0, 0)?.cell as Element])).toEqual({
      top: 0,
      left: 0,
      bottom: 0,
      right: 1,
    })
    // Wächst, bis keine verbundene Zelle mehr zerschnitten wird
    expect(grid.rangeOf([grid.at(0, 1)?.cell, grid.at(1, 0)?.cell] as Element[])).toEqual({
      top: 0,
      left: 0,
      bottom: 1,
      right: 1,
    })
    expect(grid.isRowCut(2)).toBe(true)
    expect(grid.isRowCut(1)).toBe(false)
    expect(grid.isColumnCut(1)).toBe(true)
    expect(grid.isColumnCut(2)).toBe(false)
  })

  it('meldet fehlende Zellen und kürzt überlange Verbindungen', () => {
    const { table } = open('a b c / d:1x9')
    expect(show(table)).toBe('a b c / d ! !')
    expect(new TableGrid(table).at(1, 0)?.rowSpan).toBe(1)
  })
})

describe('Zeilen und Spalten', () => {
  it.each([
    [0, '_ _ / a b / c d'],
    [1, 'a b / _ _ / c d'],
    [2, 'a b / c d / _ _'],
  ])('fügt vor Zeile %d ein', (at, expected) => {
    const { table, change } = open('a b / c d')
    expect(change((edit) => insertRows(edit, table, at))).toBe(expected)
  })

  it.each([
    [0, '_ a b / _ c d'],
    [1, 'a _ b / c _ d'],
    [2, 'a b _ / c d _'],
  ])('fügt vor Spalte %d ein', (at, expected) => {
    const { table, change } = open('a b / c d')
    expect(change((edit) => insertColumns(edit, table, at))).toBe(expected)
  })

  it('verlängert verbundene Zellen beim Einfügen mitten hindurch', () => {
    const { table, change } = open('a:1x2 b / c')
    expect(change((edit) => insertRows(edit, table, 1))).toBe('a b / a _ / a c')
    expect(change((edit) => insertColumns(edit, table, 1))).toBe('a _ b / a _ _ / a _ c')
  })

  it('verlängert quer verbundene Zellen bei neuen Spalten', () => {
    const { table, change } = open('a:2x1 / b c')
    expect(change((edit) => insertColumns(edit, table, 1))).toBe('a a a / b _ c')
  })

  it('eine Zeile unter der Kopfzeile sieht normal aus', () => {
    const { editor, root } = openEditor(
      '<table><tr><th style="color: red;">K</th></tr><tr><td style="color: blue;">x</td></tr></table>',
    )
    const table = root.querySelector('table') as HTMLTableElement
    editor.run('test', (edit) => insertRows(edit, table, 1, 1, 0))
    expect(table.rows[1]?.innerHTML).toBe('<td style="color: blue;"><br></td>')
  })

  it('löscht Zeilen und Spalten, auch bei verbundenen Zellen', () => {
    const first = open('a:1x3 b / c / d')
    expect(first.change((edit) => deleteRows(edit, first.table, 0))).toBe('a c / a d')
    const second = open('a:3x1 / b c d')
    expect(second.change((edit) => deleteColumns(edit, second.table, 1))).toBe('a a / b d')
    const third = open('a b / c d')
    expect(third.change((edit) => deleteRows(edit, third.table, 0, 1))).toBe('weg')
    expect(third.root.innerHTML).toBe('<p>davor</p><p><br></p><p>danach</p>')
    const fourth = open('a b / c d')
    expect(fourth.change((edit) => deleteColumns(edit, fourth.table, 0, 1))).toBe('weg')
  })

  it('verschiebt und kopiert Zeilen', () => {
    const { table, change } = open('a / b / c / d')
    expect(change((edit) => expect(moveRows(edit, table, 0, 1, 4)).toBe(2))).toBe('c / d / a / b')
    expect(change((edit) => expect(moveRows(edit, table, 3, 3, 0, true)).toBe(0))).toBe(
      'b / c / d / a / b',
    )
  })

  it('verschiebt und kopiert Spalten', () => {
    const { table, change } = open('a b c / d e f')
    expect(change((edit) => expect(moveColumns(edit, table, 2, 2, 0)).toBe(0))).toBe(
      'c a b / f d e',
    )
    expect(change((edit) => expect(moveColumns(edit, table, 0, 0, 3, true)).toBe(3))).toBe(
      'c a b c / f d e f',
    )
  })

  it('zerreisst beim Verschieben keine verbundenen Zellen', () => {
    const { editor, table } = open('a:1x2 b / c / d e')
    editor.run('test', (edit) => {
      expect(moveRows(edit, table, 0, 0, 3)).toBeNull()
      expect(moveRows(edit, table, 2, 2, 1)).toBeNull()
      expect(moveRows(edit, table, 2, 2, 2)).toBeNull()
    })
    expect(show(table)).toBe('a b / a c / d e')
  })
})

describe('Verbinden und Teilen', () => {
  it('verbindet ein Rechteck und legt den Inhalt zusammen', () => {
    const { table, change } = open('a b c / d _ f / g h i')
    const result = change((edit) =>
      mergeCells(edit, table, { top: 0, left: 0, bottom: 1, right: 1 }),
    )
    expect(result).toBe('a\nb\nd a\nb\nd c / a\nb\nd a\nb\nd f / g h i')
    expect(table.rows[0]?.cells[0]?.innerHTML).toBe('a<br>b<br>d')
  })

  it('löst Zeilen auf, die keine eigene Zelle mehr haben', () => {
    const { table, change } = open('a b / c d / e f')
    change((edit) => {
      mergeCells(edit, table, { top: 0, left: 0, bottom: 1, right: 1 })
    })
    expect(table.rows.length).toBe(2)
    expect(table.querySelector('[rowspan]')).toBeNull()
  })

  it('teilt eine verbundene Zelle wieder auf', () => {
    const { table, change } = open('a:2x2 b / c / d e f')
    expect(change((edit) => splitCell(edit, table.rows[0]?.cells[0] as HTMLTableCellElement))).toBe(
      'a _ b / _ _ c / d e f',
    )
  })

  it('teilt eine einfache Zelle in zwei Hälften', () => {
    const { table, change } = open('a b / c d')
    const cell = () => table.rows[0]?.cells[0] as HTMLTableCellElement
    expect(change((edit) => splitCell(edit, cell(), 'columns'))).toBe('a _ b / c c d')
    expect(change((edit) => splitCell(edit, cell(), 'rows'))).toBe('a _ b / _ _ b / c c d')
  })
})

describe('Gestaltung', () => {
  it('wendet jedes Layout so an, dass es sich wieder erkennen lässt', () => {
    for (const layout of TABLE_LAYOUTS) {
      const { editor, table } = open('a b c / d e f / g h i')
      editor.run('test', (edit) => {
        toggleHeaderRow(edit, table, layout)
        applyLayout(edit, table, layout)
      })
      expect(hasHeaderRow(table)).toBe(true)
      expect(layoutOf(table, TABLE_LAYOUTS)?.id).toBe(layout.id)
      const { name: _, id: __, ...captured } = captureLayout(table, '', '')
      const { name: ___, id: ____, ...expected } = layout
      expect(captured).toEqual(expected)
    }
  })

  it('behält wechselnde Zeilenfarben bei Strukturänderungen', () => {
    const blue = TABLE_LAYOUTS.find(({ id }) => id === 'blue') ?? DEFAULT_LAYOUT
    const { editor, table } = open('a / b / c / d')
    editor.run('test', (edit) => applyLayout(edit, table, blue))
    const stripes = stripesOf(table)
    expect(stripes).not.toBeNull()
    editor.run('test', (edit) => insertRows(edit, table, 1))
    editor.run('test', (edit) => deleteRows(edit, table, 3))
    editor.run('test', (edit) => moveRows(edit, table, 0, 0, 3))
    expect(stripesOf(table)).toEqual(stripes)
  })

  it('setzt Rahmen an beiden Nachbarzellen gleich', () => {
    const { table, change } = open('a b / c d')
    const line = { ...DEFAULT_LINE, color: '#ff0000', width: 2 as const }
    change((edit) =>
      setBorders(edit, table, { top: 0, left: 0, bottom: 0, right: 0 }, 'outer', line),
    )
    const style = (row: number, col: number, side: string) =>
      table.rows[row]?.cells[col]?.style.getPropertyValue(`border-${side}`)
    expect(style(0, 0, 'right')).toBe('2px solid rgb(255, 0, 0)')
    expect(style(0, 1, 'left')).toBe(style(0, 0, 'right'))
    expect(style(1, 0, 'top')).toBe(style(0, 0, 'bottom'))
    expect(style(1, 1, 'top')).toBe('')
    change((edit) => setBorders(edit, table, new TableGrid(table).fullRange, 'none', line))
    expect(style(0, 0, 'right')).toBe('0px')
    expect(table.outerHTML).not.toContain('medium')
  })

  it.each([
    ['inner', { right: true, bottom: true, left: false, top: false }],
    ['horizontal', { right: false, bottom: true, left: false, top: false }],
    ['vertical', { right: true, bottom: false, left: false, top: false }],
    ['top', { right: false, bottom: false, left: false, top: true }],
    ['all', { right: true, bottom: true, left: true, top: true }],
  ] as const)('Rahmen «%s» trifft die richtigen Kanten', (preset, expected) => {
    const { editor, table } = open('a b / c d')
    editor.run('test', (edit) =>
      setBorders(edit, table, new TableGrid(table).fullRange, preset, DEFAULT_LINE),
    )
    const cell = table.rows[0]?.cells[0] as HTMLElement
    for (const [side, present] of Object.entries(expected)) {
      expect([side, cell.style.getPropertyValue(`border-${side}-style`) === 'solid']).toEqual([
        side,
        present,
      ])
    }
  })

  it('hält Text auf dunkler Zellfarbe lesbar', () => {
    const { table, change } = open('a b')
    const cell = table.rows[0]?.cells[0] as HTMLTableCellElement
    change((edit) => fillCells(edit, [cell], '#003366'))
    expect(cell.style.color).toBe('rgb(255, 255, 255)')
    change((edit) => fillCells(edit, [cell], '#ffff99'))
    expect(cell.style.color).toBe('')
    change((edit) => fillCells(edit, [cell], null))
    expect(cell.getAttribute('style')).toBeNull()
  })

  it('setzt Breiten und Höhen', () => {
    const { table, change } = open('a:2x1 / b c')
    change((edit) => setColumnWidths(edit, table, [50, 70]))
    expect([...table.querySelectorAll('td')].map((cell) => cell.style.width)).toEqual([
      '',
      '50px',
      '70px',
    ])
    change((edit) => setRowHeight(edit, table, 1, 40))
    expect(table.rows[1]?.cells[0]?.style.height).toBe('40px')
  })
})

describe('Inhalt', () => {
  it('baut eine neue Tabelle mit Kopfzeile', () => {
    const table = createTable(document, 2, 3, true)
    expect(hasHeaderRow(table)).toBe(true)
    expect(table.rows.length).toBe(2)
    expect(table.rows[1]?.cells.length).toBe(3)
  })

  it('behält das Zeichenformat beim Ersetzen von Text', () => {
    const { editor, root } = openEditor(
      '<table><tr><td><strong>alt</strong> Rest</td></tr></table>',
    )
    const cell = root.querySelector('td') as HTMLTableCellElement
    editor.run('test', (edit) => setCellText(edit, cell, 'neu'))
    expect(cell.innerHTML).toBe('<strong>neu</strong>')
    editor.run('test', (edit) => setCellText(edit, cell, 'a\nb'))
    expect(cell.innerHTML).toBe('a<br>b')
    editor.run('test', (edit) => clearCells(edit, [cell]))
    expect(cell.innerHTML).toBe('<br>')
  })

  it('erkennt die Kopfzeile in eingefügten Daten', () => {
    expect(
      looksLikeHeader([
        ['Name', 'Betrag'],
        ['A', '1'],
      ]),
    ).toBe(true)
    expect(
      looksLikeHeader([
        ['A', '1'],
        ['B', '2'],
      ]),
    ).toBe(false)
    expect(looksLikeHeader([['Name', 'Betrag']])).toBe(false)
    const table = tableFromRows(document, [
      ['Name', 'Notiz'],
      ['A', 'x\ny'],
      ['B', ''],
    ])
    expect(table.innerHTML).toBe(
      '<tbody><tr><th>Name</th><th>Notiz</th></tr><tr><td>A</td><td>x<br>y</td></tr>' +
        '<tr><td>B</td><td><br></td></tr></tbody>',
    )
  })

  it('füllt in alle vier Richtungen aus', () => {
    const down = open('1 x / 2 y / _ _ / _ _')
    const range = (top: number, left: number, bottom: number, right: number) => ({
      top,
      left,
      bottom,
      right,
    })
    expect(
      down.change((edit) => fillRange(edit, down.table, range(0, 0, 1, 1), range(2, 0, 3, 1))),
    ).toBe('1 x / 2 y / 3 x / 4 y')
    const up = open('_ / _ / 5 / 6')
    expect(
      up.change((edit) => fillRange(edit, up.table, range(2, 0, 3, 0), range(0, 0, 1, 0))),
    ).toBe('3 / 4 / 5 / 6')
    const right = open('Mo _ _')
    expect(
      right.change((edit) => fillRange(edit, right.table, range(0, 0, 0, 0), range(0, 1, 0, 2))),
    ).toBe('Mo Di Mi')
    const left = open('_ _ Mi')
    expect(
      left.change((edit) => fillRange(edit, left.table, range(0, 2, 0, 2), range(0, 0, 0, 1))),
    ).toBe('Mo Di Mi')
  })

  it('sortiert, lässt Kopf- und Ergebniszeile stehen und lehnt Verbundenes ab', () => {
    const { editor, root } = openEditor(
      '<table><tr><th>N</th><th>Z</th></tr><tr><td>b</td><td>10</td></tr>' +
        '<tr><td>a</td><td>9</td></tr><tr><td>Summe</td><td>19</td></tr></table>',
    )
    const table = root.querySelector('table') as HTMLTableElement
    editor.run('test', (edit) => expect(sortTable(edit, table, 1, false)).toBe(true))
    expect(show(table)).toBe('N Z / a 9 / b 10 / Summe 19')
    expect(isSortedAscending(table, 1)).toBe(true)
    editor.run('test', (edit) => sortTable(edit, table, 1, true))
    expect(show(table)).toBe('N Z / b 10 / a 9 / Summe 19')

    const merged = open('a:1x2 b / c')
    merged.editor.run('test', (edit) => expect(sortTable(edit, merged.table, 0, false)).toBe(false))
  })

  it('rechnet unter der Tabelle und bleibt beim Ändern aktuell', () => {
    const { editor, root } = openEditor(
      '<table><tr><th>N</th><th>Z</th></tr><tr><td>b</td><td>10</td></tr>' +
        '<tr><td>a</td><td>9|</td></tr></table>',
    )
    const table = root.querySelector('table') as HTMLTableElement
    expect(numericColumns(table)).toEqual([1])
    editor.run('test', (edit) => addCalculation(edit, table, [1], 'sum'))
    expect(show(table)).toBe('N Z / b 10 / a 9 / Summe 19')
    editor.run('test', (edit) => addCalculation(edit, table, [1], 'average'))
    expect(show(table)).toBe('N Z / b 10 / a 9 / Mittelwert 9.50')
  })

  it('richtet Zahlen rechts aus und vereinheitlicht Daten', () => {
    const { table, change } = open('Name 1.5 1.2.2026 / x 20 2026-02-03')
    expect(change((edit) => alignByType(edit, table))).toBe('Name 1.5 01.02.2026 / x 20 03.02.2026')
    expect(table.rows[0]?.cells[1]?.style.textAlign).toBe('right')
    expect(table.rows[0]?.cells[0]?.style.textAlign).toBe('')
  })

  it('findet Zellen nach Regeln', () => {
    const { table } = open('offen -5 / erledigt 12 / offen _')
    const cells = [...table.querySelectorAll('td')]
    const find = (kind: Parameters<typeof matchingCells>[1]['kind'], value = '') =>
      matchingCells(cells, { kind, value }).map((cell) => cellText(cell))
    expect(find('contains', 'OFF')).toEqual(['offen', 'offen'])
    expect(find('equals', 'erledigt')).toEqual(['erledigt'])
    expect(find('greater', '10')).toEqual(['12'])
    expect(find('less', '0')).toEqual(['-5'])
    expect(find('negative')).toEqual(['-5'])
    expect(find('empty')).toEqual([''])
    expect(find('duplicate')).toEqual(['offen', 'offen'])
  })
})

describe('Kopieren und Einfügen', () => {
  const copyOf = (table: HTMLTableElement, kind: 'cells' | 'rows' | 'columns', range: number[]) =>
    copyCells(
      table,
      { top: range[0] ?? 0, left: range[1] ?? 0, bottom: range[2] ?? 0, right: range[3] ?? 0 },
      kind,
    )

  it('überschreibt Bereiche und erweitert die Tabelle bei Bedarf', () => {
    const { table, change } = open('a b / c d')
    const copy = copyOf(table, 'cells', [0, 0, 1, 1])
    expect(change((edit) => pasteCells(edit, table, copy, 1, 1))).toBe('a b _ / c a b / _ c d')
  })

  it('fügt ganze Zeilen und Spalten dazwischen ein', () => {
    const rows = open('a b / c d')
    const rowCopy = copyOf(rows.table, 'rows', [1, 0, 1, 1])
    expect(rows.change((edit) => pasteCells(edit, rows.table, rowCopy, 0, 0))).toBe(
      'a b / c d / c d',
    )
    const columns = open('a b / c d')
    const colCopy = copyOf(columns.table, 'columns', [0, 0, 1, 0])
    expect(columns.change((edit) => pasteCells(edit, columns.table, colCopy, 0, 1))).toBe(
      'a b a / c d c',
    )
  })
})

describe('Fremde Tabellen', () => {
  it('repariert ungleiche Zeilen und verschachtelte Tabellen', () => {
    const { editor, root } = openEditor(
      '<table border="1"><tr><td align="right">1</td><td>x</td></tr><tr></tr>' +
        '<tr><td><table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table></td></tr></table>',
    )
    const table = root.querySelector('table') as HTMLTableElement
    expect(tableProblems(table)).toHaveLength(4)
    const before = root.innerHTML
    editor.run('test', (edit) => repairTable(edit, table, DEFAULT_LAYOUT))
    expect(tableProblems(table)).toEqual([])
    expect(show(table)).toBe('1 x / a b\nc _')
    expect(table.rows[0]?.cells[0]?.style.textAlign).toBe('right')
    editor.undo()
    expect(root.innerHTML).toBe(before)
  })

  it('schaltet das seitliche Scrollen auf dem Handy um', () => {
    const { root, table, change } = open('a b')
    change((edit) => toggleMobileScroll(edit, table))
    expect(table.parentElement?.style.overflowX).toBe('auto')
    change((edit) => toggleMobileScroll(edit, table))
    expect(table.parentElement).toBe(root)
  })

  it('setzt den Cursor auch ausserhalb des Rasters in eine Zelle', () => {
    const { editor, table } = open('a b')
    editor.run('test', (edit) => caretInCell(edit, table, 9, 9))
    expect(editor.closest('td')?.textContent).toBe('b')
  })
})
