import { replaceElement } from '../editor-module/format/blocks'
import type { App, Painter } from './app'

const PARAGRAPH = /^(P|H[1-6]|DIV)$/

/** Nimmt das Format an der aktuellen Stelle auf: Zeichen, Absatz und (in Tabellen) Zelle. */
export function pickFormat(app: App, locked: boolean): Painter | null {
  const { editor, table } = app
  if (!editor) return null
  const block = editor.blocks.find(({ tagName }) => PARAGRAPH.test(tagName))
  return {
    // Das Linkziel gehört zum Inhalt, nicht zum Aussehen
    format: { ...editor.inlineFormat, link: null },
    block: block ? { tag: block.tagName.toLowerCase(), style: block.getAttribute('style') } : null,
    cell: table ? { style: table.active.cell.getAttribute('style') } : null,
    locked,
  }
}

/** Eigenschaften der Zelle, die nicht zum Aussehen gehören und bleiben */
const CELL_KEEPS = ['width', 'height']

/**
 * Überträgt das aufgenommene Format auf die Markierung. Alles Bisherige wird überschrieben,
 * auch versteckte Formatreste: Quelle und Ziel haben danach dasselbe HTML.
 */
export function applyPainter(app: App): void {
  const { editor, view, table } = app
  const { painter } = view
  if (!editor || !painter) return
  const isCells = editor.cells.length > 0
  if (editor.isCollapsed && !isCells) return
  const cells = [...editor.cells]
  const blocks = editor.blocks
  const isWholeBlock = isCells || blocks.length > 1 || coversBlock(blocks[0] ?? null)
  editor.run('format.paint', (edit) => {
    editor.changeFormatIn(edit, (format) => ({ ...painter.format, link: format.link }))
    if (painter.block && isWholeBlock) {
      const { tag, style } = painter.block
      for (const block of blocks) {
        if (!PARAGRAPH.test(block.tagName) || !block.isConnected) continue
        if (block.tagName.toLowerCase() === tag) edit.setAttribute(block, 'style', style)
        else replaceElement(edit, block, tag, style)
      }
    }
    if (painter.cell && table && isCells) {
      for (const cell of cells) {
        const kept = CELL_KEEPS.map((name) => [name, cell.style.getPropertyValue(name)] as const)
        edit.setAttribute(cell, 'style', painter.cell.style)
        for (const [name, value] of kept) edit.setStyle(cell, name, value || null)
      }
    }
  })
  if (!painter.locked) app.update({ painter: null })
}

/** Ist der ganze Absatz markiert? Nur dann gilt auch das Absatzformat. */
function coversBlock(block: Element | null): boolean {
  const text = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, '')
  return block !== null && text(document.getSelection()?.toString()) === text(block.textContent)
}
