// Logik des Dialogs «Formatieren»: liest, was an der Markierung gilt, und wendet eine Wahl aus
// Schrift, Absatz und Liste in einem Zug an (ein Rückgängig-Schritt) oder zeigt sie als Vorschau.
import { toHex } from '../editor-module/color'
import type { Edit } from '../editor-module/editing/edit'
import type { Editor } from '../editor-module/editor'
import { type Alignment, alignBlocks, setParagraphSpacing } from '../editor-module/format/blocks'
import type { InlineFormat } from '../editor-module/format/inline-format'
import {
  itemOf,
  type ListKind,
  listKindOf,
  listMarkerOf,
  setListMarker,
  setListStart,
} from '../editor-module/format/lists'

/**
 * Was im Dialog gewählt wurde. Nur gesetzte Felder werden angewendet; `null` nimmt eine Angabe
 * weg (zurück zum Standard).
 */
export interface FormatChoice {
  /** Schriftart mit Ersatzschriften */
  font?: string | null
  size?: string | null
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  script?: 'super' | 'sub' | null
  color?: string | null
  highlight?: string | null
  letterSpacing?: string | null
  uppercase?: boolean
  align?: Alignment
  lineHeight?: string | null
  /** Abstand vor und nach dem Absatz */
  paragraphSpacing?: string | null
  /** Einzug links in Pixel */
  indent?: number
  /** Aufzählungszeichen bzw. Nummerierung, siehe `setListMarker` */
  marker?: string | null
  /** Erste Nummer einer nummerierten Liste */
  start?: number
}

export interface FormatState {
  /** Ist Text markiert? Sonst gilt die Schrift für das, was als Nächstes getippt wird. */
  hasText: boolean
  font: string | null
  size: string | null
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  script: 'super' | 'sub' | null
  color: string | null
  highlight: string | null
  letterSpacing: string | null
  uppercase: boolean
  align: Alignment
  lineHeight: string | null
  paragraphSpacing: string | null
  indent: number
  list: { kind: ListKind; marker: string | null; start: number } | null
}

const ALIGNMENTS: readonly Alignment[] = ['left', 'center', 'right', 'justify']
const STYLE_OF = {
  font: 'font-family',
  size: 'font-size',
  color: 'color',
  highlight: 'background-color',
  letterSpacing: 'letter-spacing',
} as const
const FLAGS = ['bold', 'italic', 'underline', 'strike'] as const

const hasText = (editor: Editor) => editor.cells.length > 0 || !editor.isCollapsed
const colorOf = (value: string | undefined) => (value ? toHex(value) : null)

/** Was an der Markierung gilt; bei gemischtem Text der Anfang. */
export function readFormatState(editor: Editor): FormatState {
  const format = editor.inlineFormat
  const [block] = editor.blocks
  const style = block instanceof HTMLElement ? block.style : null
  const align = ALIGNMENTS.find(
    (value) => value === (style?.textAlign || block?.getAttribute('align')),
  )
  const list = block ? (itemOf(block, editor.root)?.parentElement ?? null) : null
  return {
    hasText: hasText(editor),
    font: format.styles['font-family'] ?? null,
    size: format.styles['font-size'] ?? null,
    bold: format.bold,
    italic: format.italic,
    underline: format.underline,
    strike: format.strike,
    script: format.script,
    color: colorOf(format.styles.color),
    highlight: colorOf(format.styles['background-color']),
    letterSpacing: format.styles['letter-spacing'] ?? null,
    uppercase: format.styles['text-transform'] === 'uppercase',
    align: align ?? 'left',
    lineHeight: style?.lineHeight || null,
    paragraphSpacing: style?.marginBottom || null,
    indent: Number.parseFloat(style?.marginLeft ?? '') || 0,
    list: list && {
      kind: listKindOf(list),
      marker: listMarkerOf(list),
      start: list instanceof HTMLOListElement ? list.start : 1,
    },
  }
}

/** Die Änderung am Zeichenformat; `null`, wenn dazu nichts gewählt ist. */
function inlineChange(choice: FormatChoice): ((format: InlineFormat) => InlineFormat) | null {
  const styles = new Map<string, string | null>()
  for (const [key, property] of Object.entries(STYLE_OF)) {
    const value = choice[key as keyof typeof STYLE_OF]
    if (value !== undefined) styles.set(property, value)
  }
  if (choice.uppercase !== undefined) {
    styles.set('text-transform', choice.uppercase ? 'uppercase' : null)
  }
  const flags = FLAGS.filter((flag) => choice[flag] !== undefined)
  if (styles.size === 0 && flags.length === 0 && choice.script === undefined) return null
  return (format) => {
    const next: Record<string, string> = { ...format.styles }
    for (const [property, value] of styles) {
      if (value) next[property] = value
      else delete next[property]
    }
    return {
      ...format,
      ...Object.fromEntries(flags.map((flag) => [flag, choice[flag]])),
      script: choice.script === undefined ? format.script : choice.script,
      styles: next,
    }
  }
}

const hasBlockChoice = ({
  align,
  lineHeight,
  paragraphSpacing,
  indent,
  marker,
  start,
}: FormatChoice) =>
  [align, lineHeight, paragraphSpacing, indent, marker, start].some((value) => value !== undefined)

function changeBlocks(editor: Editor, edit: Edit, choice: FormatChoice): void {
  const blocks = editor.blocksIn(edit)
  const { align, lineHeight, paragraphSpacing, indent, marker, start } = choice
  if (align) alignBlocks(edit, blocks, align)
  for (const block of blocks as HTMLElement[]) {
    if (lineHeight !== undefined) edit.setStyle(block, 'line-height', lineHeight)
    const isLoose = !(block instanceof HTMLTableCellElement || block instanceof HTMLLIElement)
    if (indent !== undefined && isLoose) {
      edit.setStyle(block, 'margin-left', indent > 0 ? `${indent}px` : null)
    }
  }
  if (paragraphSpacing !== undefined) setParagraphSpacing(edit, blocks, paragraphSpacing ?? '')
  if (marker === undefined && start === undefined) return
  const lists = new Set<HTMLElement>()
  for (const block of blocks) {
    const list = itemOf(block, edit.root)?.parentElement
    if (list) lists.add(list)
  }
  for (const list of lists) {
    if (marker !== undefined) setListMarker(edit, list, marker)
  }
  const numbered = [...lists].find((list) => list instanceof HTMLOListElement)
  if (start !== undefined && numbered) setListStart(edit, numbered, start)
}

function changeIn(editor: Editor, edit: Edit, choice: FormatChoice): void {
  // Der Dialog hat den Fokus: Es gilt die letzte Markierung im Text
  edit.selection ??= editor.selection
  const inline = inlineChange(choice)
  if (inline && hasText(editor)) editor.changeFormatIn(edit, inline)
  if (hasBlockChoice(choice)) changeBlocks(editor, edit, choice)
}

/** Wendet die Wahl als einen Rückgängig-Schritt an. */
export function applyFormatChoice(editor: Editor, choice: FormatChoice): void {
  const inline = inlineChange(choice)
  const isCaret = !hasText(editor)
  if ((inline && !isCaret) || hasBlockChoice(choice)) {
    editor.run('format.dialog', (edit) => changeIn(editor, edit, choice))
  }
  // Ohne Markierung gilt die Schrift für das, was als Nächstes getippt wird
  if (inline && isCaret) editor.changeFormat('format.dialog', inline)
}

/** Zeigt die Wahl probeweise im Text; `editor.endPreview()` nimmt sie zurück. */
export function previewFormatChoice(editor: Editor, choice: FormatChoice): void {
  if (!inlineChange(choice) && !hasBlockChoice(choice)) editor.endPreview()
  else editor.showPreview((edit) => changeIn(editor, edit, choice))
}
