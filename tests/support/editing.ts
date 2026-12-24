import { EditingArea, type Transaction } from '../../src/editor-module/editing/editing-area'
import type { Point, SelectionState } from '../../src/editor-module/editing/selection'
import { readSelection, writeSelection } from '../../src/editor-module/editing/selection'
import { Editor, type EditorOptions } from '../../src/editor-module/editor'

export interface TestArea {
  area: EditingArea
  root: HTMLElement
  transactions: Transaction[]
  /** Inhalt mit Cursor `|` bzw. Markierung `[`…`]` */
  show(): string
}

let current: EditingArea | Editor | null = null

/** Bearbeitungsbereich mit Inhalt; `|` setzt den Cursor, `[`…`]` eine Markierung. */
export function openArea(html: string): TestArea {
  closeArea()
  const root = document.createElement('div')
  root.contentEditable = 'true'
  document.body.append(root)
  const transactions: Transaction[] = []
  const area = new EditingArea(root, (transaction) => transactions.push(transaction))
  current = area
  root.innerHTML = html
  const selection = takeMarkers(root)
  area.load(root.innerHTML)
  root.focus()
  if (selection) writeSelection(root, fromPaths(root, selection))
  return { area, root, transactions, show: () => showSelection(root) }
}

/** Ganzer Editor ohne Oberfläche, gleiche Schreibweise wie `openArea`. */
export function openEditor(html: string, options: EditorOptions = {}) {
  closeArea()
  const root = document.createElement('div')
  root.contentEditable = 'true'
  document.body.append(root)
  const editor = new Editor(root, options)
  current = editor
  root.innerHTML = html
  const selection = takeMarkers(root)
  editor.load(root.innerHTML)
  root.focus()
  if (selection) writeSelection(root, fromPaths(root, selection))
  return { editor, root, show: () => showSelection(root) }
}

/** Setzt den Inhalt eines bestehenden Editors, gleiche Schreibweise wie `openEditor`. */
export function setContent(editor: Editor, html: string): void {
  const draft = document.createElement('div')
  draft.innerHTML = html
  const selection = takeMarkers(draft)
  editor.load(draft.innerHTML)
  editor.root.focus()
  if (selection) writeSelection(editor.root, fromPaths(editor.root, selection))
}

export function closeArea(): void {
  current?.destroy()
  current?.root.remove()
  current = null
}

type Path = { steps: number[]; offset: number }

const pathOf = (root: Node, { node, offset }: Point): Path => {
  const steps: number[] = []
  for (let n = node; n !== root; n = n.parentNode as Node) {
    steps.unshift([...(n.parentNode as Node).childNodes].indexOf(n as ChildNode))
  }
  return { steps, offset }
}

const resolve = (root: Node, { steps, offset }: Path): Point => ({
  node: steps.reduce((node: Node, step) => node.childNodes[step] as Node, root),
  offset,
})

const fromPaths = (root: Node, { anchor, focus }: { anchor: Path; focus: Path }) => ({
  anchor: resolve(root, anchor),
  focus: resolve(root, focus),
})

function takeMarkers(root: HTMLElement): { anchor: Path; focus: Path } | null {
  const take = (marker: string): Path | null => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text) {
      const offset = node.data.indexOf(marker)
      if (offset === -1) continue
      node.deleteData(offset, 1)
      if (node.length > 0) return pathOf(root, { node, offset })
      const parent = node.parentNode as Node
      const index = [...parent.childNodes].indexOf(node)
      node.remove()
      return pathOf(root, { node: parent, offset: index })
    }
    return null
  }
  const caret = take('|')
  if (caret) return { anchor: caret, focus: caret }
  const anchor = take('[')
  const focus = take(']')
  return anchor && focus ? { anchor, focus } : null
}

export function showSelection(root: HTMLElement): string {
  const selection: SelectionState | null = readSelection(root)
  const clone = root.cloneNode(true) as HTMLElement
  if (!selection) return clone.innerHTML
  const anchor = pathOf(root, selection.anchor)
  const focus = pathOf(root, selection.focus)
  const collapsed = JSON.stringify(anchor) === JSON.stringify(focus)
  const mark = (path: Path, marker: string) => {
    const { node, offset } = resolve(clone, path)
    if (node instanceof Text) node.insertData(offset, marker)
    else node.insertBefore(document.createTextNode(marker), node.childNodes[offset] ?? null)
  }
  // Hinten zuerst, damit die vordere Stelle gültig bleibt (Tests markieren vorwärts)
  mark(focus, collapsed ? '|' : ']')
  if (!collapsed) mark(anchor, '[')
  return clone.innerHTML
}
