import type { Edit } from '../editor-module/editing/edit'
import { toggleCheckMark } from '../editor-module/format/lists'
import { selectBetween } from '../editor-module/table/cell-selection'
import {
  measureColumnWidths,
  type Side,
  setColumnWidths,
  setEdge,
  setRowHeight,
} from '../editor-module/table/cell-style'
import { DATA_TABLE, TableGrid } from '../editor-module/table/grid'
import type { App } from './app'
import { insertImages, selectImage } from './images'
import { applyPainter } from './painter'

type Cell = HTMLTableCellElement

/** So nah (Pixel) muss die Maus an einer Linie sein, um sie zu ziehen */
const GRAB_DISTANCE = 4
const MIN_COLUMN_WIDTH = 24
const MIN_ROW_HEIGHT = 18

/** Verfolgt die Maus bis zum Loslassen, auch ausserhalb des Elements. */
export function trackDrag(
  onMove: (event: MouseEvent) => void,
  onEnd: (event: MouseEvent) => void,
): void {
  const controller = new AbortController()
  const { signal } = controller
  window.addEventListener('mousemove', onMove, { signal, capture: true })
  window.addEventListener(
    'mouseup',
    (event) => {
      controller.abort()
      onEnd(event)
    },
    { signal, capture: true },
  )
}

/** Zelle einer Datentabelle unter der Maus. */
export function cellAt(root: HTMLElement, x: number, y: number): Cell | null {
  const cell = document.elementFromPoint(x, y)?.closest<Cell>('td, th') ?? null
  if (!cell || !root.contains(cell)) return null
  return cell.closest('table')?.matches(DATA_TABLE) ? cell : null
}

type Grab =
  | { kind: 'column'; table: HTMLTableElement; index: number }
  | { kind: 'row'; table: HTMLTableElement; index: number }

/** Spalten- oder Zeilengrenze unter der Maus. `index` ist die Spalte/Zeile davor. */
export function borderAt(cell: Cell, x: number, y: number): Grab | null {
  const table = cell.closest('table') as HTMLTableElement
  const info = new TableGrid(table).find(cell)
  if (!info) return null
  const box = cell.getBoundingClientRect()
  if (box.right - x <= GRAB_DISTANCE) {
    return { kind: 'column', table, index: info.col + info.colSpan - 1 }
  }
  if (x - box.left <= GRAB_DISTANCE && info.col > 0) {
    return { kind: 'column', table, index: info.col - 1 }
  }
  if (box.bottom - y <= GRAB_DISTANCE) {
    return { kind: 'row', table, index: info.row + info.rowSpan - 1 }
  }
  if (y - box.top <= GRAB_DISTANCE && info.row > 0) {
    return { kind: 'row', table, index: info.row - 1 }
  }
  return null
}

/** Kante, die der Maus am nächsten liegt (Rahmen-Stift). */
export function nearestSide(cell: Cell, x: number, y: number): Side {
  const box = cell.getBoundingClientRect()
  const distances: [Side, number][] = [
    ['top', y - box.top],
    ['bottom', box.bottom - y],
    ['left', x - box.left],
    ['right', box.right - x],
  ]
  distances.sort((a, b) => a[1] - b[1])
  return (distances[0] as [Side, number])[0]
}

/** Steht die Maus auf dem Kästchen einer Checkliste? */
function checkItemAt(root: HTMLElement, x: number, y: number): HTMLLIElement | null {
  const item = document.elementFromPoint(x, y)?.closest('li')
  if (!item || !root.contains(item)) return null
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)
  const text = walker.nextNode() as Text | null
  if (!text || !/^[☐☑]/.test(text.data)) return null
  const range = new Range()
  range.setStart(text, 0)
  range.setEnd(text, 1)
  const { left, right, top, bottom } = range.getBoundingClientRect()
  return x >= left && x <= right && y >= top && y <= bottom ? item : null
}

/**
 * Mausbedienung im Bearbeitungsbereich. `host` umgibt ihn und trägt die Mauszeiger-Klassen:
 * Am Bearbeitungsbereich selbst darf sich nichts ändern, sonst landet es im Verlauf.
 */
export function attachMouse(app: App, root: HTMLElement, host: HTMLElement): () => void {
  const listeners = new AbortController()
  const { signal } = listeners
  const setCursor = (name: string | null) => {
    host.classList.toggle('resize-column', name === 'column')
    host.classList.toggle('resize-row', name === 'row')
  }

  const startResize = (grab: Grab, event: MouseEvent) => {
    const { editor } = app
    if (!editor) return
    const { table, index } = grab
    const isColumn = grab.kind === 'column'
    const widths = measureColumnWidths(table)
    const height = table.rows[index]?.getBoundingClientRect().height ?? 0
    const changeFor = (current: MouseEvent) => (edit: Edit) => {
      if (isColumn) {
        const next = [...widths]
        const wanted = (widths[index] ?? 0) + current.clientX - event.clientX
        next[index] = Math.max(MIN_COLUMN_WIDTH, wanted)
        setColumnWidths(edit, table, next)
      } else {
        const wanted = height + current.clientY - event.clientY
        setRowHeight(edit, table, index, Math.max(MIN_ROW_HEIGHT, wanted))
      }
    }
    let moved = false
    trackDrag(
      (current) => {
        moved ||= Math.abs(current.clientX - event.clientX + current.clientY - event.clientY) > 1
        if (moved) {
          editor.showPreview(changeFor(current))
          app.refresh()
        }
      },
      (current) => {
        setCursor(null)
        editor.endPreview()
        if (moved) editor.run('table.resize', changeFor(current))
      },
    )
  }

  const startPen = (event: MouseEvent) => {
    const { editor, view } = app
    const { pen } = view
    if (!editor || !pen) return
    const edges = new Map<string, { cell: Cell; side: Side }>()
    const ids = new Map<Cell, number>()
    const change = (edit: Edit) => {
      for (const { cell, side } of edges.values()) {
        const table = cell.closest('table') as HTMLTableElement
        if (table.style.borderCollapse !== 'collapse') {
          edit.setStyle(table, 'border-collapse', 'collapse')
        }
        setEdge(edit, new TableGrid(table), cell, side, pen.tool === 'draw' ? pen.line : null)
      }
    }
    const add = ({ clientX, clientY }: MouseEvent) => {
      const cell = cellAt(root, clientX, clientY)
      if (!cell) return
      const side = nearestSide(cell, clientX, clientY)
      if (!ids.has(cell)) ids.set(cell, ids.size)
      const key = `${ids.get(cell)} ${side}`
      if (edges.has(key)) return
      edges.set(key, { cell, side })
      editor.showPreview(change)
    }
    add(event)
    trackDrag(add, () => {
      editor.endPreview()
      if (edges.size > 0) editor.run('border.pen', change)
    })
  }

  const startCellDrag = (anchor: Cell) => {
    const { editor } = app
    if (!editor) return
    let isSelecting = false
    trackDrag(
      ({ clientX, clientY }) => {
        const cell = cellAt(root, clientX, clientY)
        if (!cell || cell.closest('table') !== anchor.closest('table')) return
        if (cell === anchor && !isSelecting) return
        isSelecting = true
        host.classList.add('selecting-cells')
        selectBetween(editor, anchor, cell)
        // Die Startzelle bleibt die aktive, egal in welche Richtung gezogen wird
        editor.setCells([anchor, ...editor.cells.filter((other) => other !== anchor)])
      },
      () => {
        host.classList.remove('selecting-cells')
        if (isSelecting) document.getSelection()?.collapse(anchor, 0)
        finishPainter()
      },
    )
  }

  const finishPainter = () => {
    // Erst nach dem Loslassen steht die Markierung fest
    if (app.view.painter) setTimeout(() => applyPainter(app))
  }

  root.addEventListener(
    'mousedown',
    (event) => {
      const { editor } = app
      if (!editor) return
      const { clientX, clientY, target } = event
      const cell = cellAt(root, clientX, clientY)
      if (event.button !== 0) {
        // Rechtsklick in die Markierung behält sie
        if (!cell || !editor.cells.includes(cell)) editor.setCells([])
        // Rechtsklick auf ein Bild markiert es: Das Menü bietet dann die Bildbefehle an
        if (event.button === 2 && target instanceof HTMLImageElement) {
          editor.focus()
          selectImage(target)
        }
        return
      }
      editor.endPreview()
      if (app.view.pen) {
        event.preventDefault()
        startPen(event)
        return
      }
      const grab = cell && !event.shiftKey && !event.ctrlKey && borderAt(cell, clientX, clientY)
      if (grab) {
        event.preventDefault()
        setCursor(grab.kind)
        startResize(grab, event)
        return
      }
      if (target instanceof HTMLImageElement) {
        event.preventDefault()
        editor.setCells([])
        editor.focus()
        selectImage(target)
        return
      }
      const item = checkItemAt(root, clientX, clientY)
      if (item) {
        event.preventDefault()
        editor.run('list.toggleCheck', (edit) => toggleCheckMark(edit, item))
        return
      }
      const link = (target as Element).closest('a')
      if (event.ctrlKey && link?.href) {
        event.preventDefault()
        app.services.openLink(link.href)
        return
      }
      if (cell) {
        const active = app.table?.active.cell
        if (
          event.shiftKey &&
          active &&
          active !== cell &&
          active.closest('table') === cell.closest('table')
        ) {
          event.preventDefault()
          selectBetween(editor, active, cell)
          editor.setCells([active, ...editor.cells.filter((other) => other !== active)])
          return
        }
        if (event.ctrlKey) {
          event.preventDefault()
          const cells =
            editor.cells.length > 0 ? editor.cells : active && active !== cell ? [active] : []
          editor.setCells(
            cells.includes(cell) ? cells.filter((other) => other !== cell) : [...cells, cell],
          )
          return
        }
        editor.setCells([])
        startCellDrag(cell)
        return
      }
      editor.setCells([])
      trackDrag(() => undefined, finishPainter)
    },
    { signal },
  )

  root.addEventListener(
    'mousemove',
    ({ clientX, clientY, buttons }) => {
      if (buttons !== 0 || app.view.pen) return
      const cell = cellAt(root, clientX, clientY)
      setCursor((cell && borderAt(cell, clientX, clientY)?.kind) ?? null)
    },
    { signal },
  )
  root.addEventListener('mouseleave', ({ buttons }) => buttons === 0 && setCursor(null), { signal })

  // Doppelklick auf eine Spaltengrenze: Breite wieder nach Inhalt
  root.addEventListener(
    'dblclick',
    (event) => {
      const cell = cellAt(root, event.clientX, event.clientY)
      const grab = cell && borderAt(cell, event.clientX, event.clientY)
      if (grab?.kind !== 'column') return
      event.preventDefault()
      app.editor?.run('table.autoWidth', (edit) => {
        const grid = new TableGrid(grab.table)
        for (const { cell: other } of grid.cellsIn(grid.columnRange(grab.index))) {
          edit.setStyle(other, 'width', null)
        }
      })
    },
    { signal },
  )

  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true
  root.addEventListener('dragover', (event) => hasFiles(event) && event.preventDefault(), {
    signal,
  })
  root.addEventListener(
    'drop',
    (event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      const point = document.caretPositionFromPoint(event.clientX, event.clientY)
      if (point && root.contains(point.offsetNode)) {
        document.getSelection()?.collapse(point.offsetNode, point.offset)
      }
      void insertImages(app, [...(event.dataTransfer?.files ?? [])])
    },
    { signal },
  )

  return () => listeners.abort()
}
