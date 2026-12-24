import { useState } from 'preact/hooks'
import type { Edit } from '../../editor-module/editing/edit'
import { type CellContext, selectRange } from '../../editor-module/table/cell-selection'
import { fillRange, isSortedAscending } from '../../editor-module/table/content'
import { type CellRange, hasHeaderRow, TableGrid } from '../../editor-module/table/grid'
import {
  canMoveColumns,
  canMoveRows,
  moveColumns,
  moveRows,
} from '../../editor-module/table/structure'
import type { App } from '../app'
import { toggleSort } from '../commands/tables'
import { activeCrop } from '../crop'
import { selectedImage } from '../images'
import { cellAt, trackDrag } from '../mouse'
import { CropFrame } from './CropFrame'

interface Box {
  left: number
  top: number
  width: number
  height: number
}

interface DropLine extends Box {
  isCopy: boolean
}

const MIN_IMAGE_WIDTH = 16

/**
 * Bedienelemente über dem Text: markierte Zellen, Griffe für Zeilen und Spalten, Ausfüllen
 * und Bildgrösse. Sie liegen neben dem Bearbeitungsbereich, damit nichts davon in die Mail gerät.
 */
export function EditorOverlay({ app, host }: { app: App; host: HTMLElement | null }) {
  const [dropLine, setDropLine] = useState<DropLine | null>(null)
  const { editor } = app
  if (!editor || !host) return null
  const origin = host.getBoundingClientRect()
  const boxOf = (element: Element): Box => {
    const { left, top, width, height } = element.getBoundingClientRect()
    return { left: left - origin.left, top: top - origin.top, width, height }
  }
  const image = selectedImage(app)
  const crop = activeCrop(app)
  const { table } = app
  return (
    <div class="overlay">
      {editor.cells.map((cell, index) => (
        <div
          key={index}
          class={index === 0 ? 'cell-mark first' : 'cell-mark'}
          style={px(boxOf(cell))}
        />
      ))}
      {table && !app.view.pen && (
        <TableHandles
          app={app}
          context={table}
          boxOf={boxOf}
          origin={origin}
          onDropLine={setDropLine}
        />
      )}
      {dropLine && (
        <div class={dropLine.isCopy ? 'drop-line copy' : 'drop-line'} style={px(dropLine)} />
      )}
      {crop ? (
        <CropFrame app={app} crop={crop} box={boxOf(crop.image)} />
      ) : (
        image && <ImageHandle app={app} image={image} box={boxOf(image)} />
      )}
    </div>
  )
}

const px = ({ left, top, width, height }: Box) => ({
  left: `${left}px`,
  top: `${top}px`,
  width: `${width}px`,
  height: `${height}px`,
})

/** Linke Kanten aller Spalten (bzw. obere Kanten der Zeilen) samt Schlusskante. */
function edgesOf(grid: TableGrid, boxOf: (element: Element) => Box) {
  const table = boxOf(grid.table)
  const columns = Array.from({ length: grid.width }, (_, col) => {
    const own = grid.cells.find((info) => info.col === col)
    return own ? boxOf(own.cell).left : null
  })
  // Spalten ohne eigene Zelle (überall verbunden) liegen auf der nächsten Kante
  const right = table.left + table.width
  const x = [...columns, right]
  for (let col = x.length - 2; col >= 0; col--) x[col] ??= x[col + 1] ?? right
  const y = [...grid.rows.map((row) => boxOf(row).top), table.top + table.height]
  return { table, x: x as number[], y }
}

interface HandlesProps {
  app: App
  context: CellContext
  boxOf: (element: Element) => Box
  origin: DOMRect
  onDropLine: (line: DropLine | null) => void
}

function TableHandles({ app, context, boxOf, origin, onDropLine }: HandlesProps) {
  const { editor } = app
  if (!editor) return null
  const { grid, range } = context
  const { table, x, y } = edgesOf(grid, boxOf)
  const isSelected = editor.cells.length > 0
  const isFullHeight = range.top === 0 && range.bottom === grid.height - 1
  const isFullWidth = range.left === 0 && range.right === grid.width - 1
  const hasHeader = hasHeaderRow(context.table)

  const startMove = (axis: 'row' | 'column', index: number, event: MouseEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    const isRow = axis === 'row'
    const inSelection = isRow
      ? isSelected && isFullWidth && index >= range.top && index <= range.bottom
      : isSelected && isFullHeight && index >= range.left && index <= range.right
    let from = index
    let to = index
    if (event.shiftKey) {
      from = Math.min(index, isRow ? context.active.row : context.active.col)
      to = Math.max(index, isRow ? context.active.row : context.active.col)
    } else if (inSelection) {
      from = isRow ? range.top : range.left
      to = isRow ? range.bottom : range.right
    }
    editor.focus()
    selectRange(editor, grid, isRow ? grid.rowRange(from, to) : grid.columnRange(from, to))
    const edges = isRow ? y : x
    let target: number | null = null
    let moved = false
    trackDrag(
      (current) => {
        const distance = Math.abs(
          isRow ? current.clientY - event.clientY : current.clientX - event.clientX,
        )
        moved ||= distance > 4
        if (!moved) return
        const position = isRow ? current.clientY - origin.top : current.clientX - origin.left
        target = nearestIndex(edges, position)
        const canMove = isRow
          ? canMoveRows(grid, from, to, target)
          : canMoveColumns(grid, from, to, target)
        if (!canMove) target = null
        const at = target === null ? null : (edges[target] ?? 0)
        onDropLine(
          at === null
            ? null
            : isRow
              ? {
                  left: table.left,
                  top: at - 1,
                  width: table.width,
                  height: 3,
                  isCopy: current.ctrlKey,
                }
              : {
                  left: at - 1,
                  top: table.top,
                  width: 3,
                  height: table.height,
                  isCopy: current.ctrlKey,
                },
        )
      },
      (current) => {
        onDropLine(null)
        if (!moved) {
          // Ein Klick ohne Ziehen markiert genau diese Zeile bzw. Spalte
          if (inSelection && !event.shiftKey) {
            selectRange(editor, grid, isRow ? grid.rowRange(index) : grid.columnRange(index))
          }
          return
        }
        if (target === null) {
          app.showMessage('Dort trennt eine verbundene Zelle den Bereich.', true)
          return
        }
        const wanted = target
        let first: number | null = null
        const move = isRow ? moveRows : moveColumns
        editor.run(isRow ? 'table.moveRows' : 'table.moveColumns', (edit: Edit) => {
          first = move(edit, context.table, from, to, wanted, current.ctrlKey)
        })
        if (first === null) return
        const next = new TableGrid(context.table)
        const last = first + to - from
        selectRange(
          editor,
          next,
          isRow ? next.rowRange(first, last) : next.columnRange(first, last),
        )
      },
    )
  }

  const startFill = (event: MouseEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    let target: CellRange | null = null
    trackDrag(
      ({ clientX, clientY }) => {
        const cell = cellAt(editor.root, clientX, clientY)
        const info = cell && grid.find(cell)
        target = info ? fillTarget(range, info.row, info.col) : null
        if (target) {
          const filled = target
          editor.showPreview((edit) => fillRange(edit, context.table, range, filled))
        } else editor.endPreview()
        app.refresh()
      },
      () => {
        editor.endPreview()
        if (!target) return
        const filled = target
        editor.run('table.fill', (edit) => fillRange(edit, context.table, range, filled))
        selectRange(editor, new TableGrid(context.table), {
          top: Math.min(range.top, filled.top),
          left: Math.min(range.left, filled.left),
          bottom: Math.max(range.bottom, filled.bottom),
          right: Math.max(range.right, filled.right),
        })
      },
    )
  }

  // Einzeln mit Ctrl markierte Zellen bilden kein Rechteck: kein Ausfüllen
  const isRectangle = grid.cellsIn(range).length === context.cells.length
  return (
    <>
      <button
        type="button"
        class="corner-handle"
        tabIndex={-1}
        title="Ganze Tabelle markieren"
        style={{ left: `${table.left - 16}px`, top: `${table.top - 16}px` }}
        onMouseDown={(event) => {
          event.preventDefault()
          editor.focus()
          selectRange(editor, grid, grid.fullRange)
        }}
      />
      {x.slice(0, -1).map((left, col) => {
        const width = (x[col + 1] ?? left) - left
        if (width <= 0) return null
        const isActive = isSelected && isFullHeight && col >= range.left && col <= range.right
        return (
          <div
            key={`c${col}`}
            class={isActive ? 'handle column active' : 'handle column'}
            style={{ left: `${left}px`, top: `${table.top - 8}px`, width: `${width}px` }}
          >
            <button
              type="button"
              class="grip"
              tabIndex={-1}
              data-column={col}
              title="Klick: Spalte markieren · Ziehen: verschieben · Ctrl+Ziehen: kopieren"
              onMouseDown={(event) => startMove('column', col, event)}
            />
            {hasHeader && (
              <button
                type="button"
                class="sort"
                tabIndex={-1}
                data-sort={col}
                title="Nach dieser Spalte sortieren"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => toggleSort(app, context.table, col)}
              >
                {isSortedAscending(context.table, col) ? '▼' : '▲'}
              </button>
            )}
          </div>
        )
      })}
      {y.slice(0, -1).map((top, row) => {
        const isActive = isSelected && isFullWidth && row >= range.top && row <= range.bottom
        return (
          <div
            key={`r${row}`}
            class={isActive ? 'handle row active' : 'handle row'}
            style={{
              left: `${table.left - 16}px`,
              top: `${top}px`,
              height: `${(y[row + 1] ?? top) - top}px`,
            }}
          >
            <button
              type="button"
              class="grip"
              tabIndex={-1}
              data-row={row}
              title="Klick: Zeile markieren · Ziehen: verschieben · Ctrl+Ziehen: kopieren"
              onMouseDown={(event) => startMove('row', row, event)}
            />
          </div>
        )
      })}
      {isRectangle && (
        <button
          type="button"
          class="fill-handle"
          tabIndex={-1}
          title="Ziehen: Muster fortsetzen (1, 2, 3 … / Montag, Dienstag …)"
          style={{
            left: `${(x[range.right + 1] ?? 0) - 4}px`,
            top: `${(y[range.bottom + 1] ?? 0) - 4}px`,
          }}
          onMouseDown={startFill}
        />
      )}
    </>
  )
}

function nearestIndex(edges: readonly number[], position: number): number {
  let best = 0
  edges.forEach((edge, index) => {
    if (Math.abs(edge - position) < Math.abs((edges[best] ?? 0) - position)) best = index
  })
  return best
}

/** Bereich zum Ausfüllen: nur in die Richtung, in die am weitesten gezogen wurde. */
export function fillTarget(source: CellRange, row: number, col: number): CellRange | null {
  const down = row - source.bottom
  const up = source.top - row
  const right = col - source.right
  const left = source.left - col
  const most = Math.max(down, up, right, left)
  if (most <= 0) return null
  if (most === down) return { ...source, top: source.bottom + 1, bottom: row }
  if (most === up) return { ...source, top: row, bottom: source.top - 1 }
  if (most === right) return { ...source, left: source.right + 1, right: col }
  return { ...source, left: col, right: source.left - 1 }
}

function ImageHandle({ app, image, box }: { app: App; image: HTMLImageElement; box: Box }) {
  const startResize = (event: MouseEvent) => {
    event.preventDefault()
    const { editor } = app
    if (!editor) return
    const { width } = image.getBoundingClientRect()
    const change = (current: MouseEvent) => (edit: Edit) => {
      const next = Math.max(MIN_IMAGE_WIDTH, Math.round(width + current.clientX - event.clientX))
      edit.setStyle(image, 'width', `${next}px`)
      if (image.hasAttribute('height')) edit.setAttribute(image, 'height', null)
      if (image.hasAttribute('width')) edit.setAttribute(image, 'width', null)
      if (image.style.height) edit.setStyle(image, 'height', null)
    }
    trackDrag(
      (current) => {
        editor.showPreview(change(current))
        app.refresh()
      },
      (current) => {
        editor.endPreview()
        if (current.clientX !== event.clientX) editor.run('image.resize', change(current))
      },
    )
  }
  return (
    <div class="image-mark" style={px(box)}>
      <button
        type="button"
        class="image-handle"
        tabIndex={-1}
        title="Ziehen: Grösse ändern"
        onMouseDown={startResize}
      />
      <span class="image-size">
        {Math.round(box.width)} × {Math.round(box.height)}
      </span>
    </div>
  )
}
