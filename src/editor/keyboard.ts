import { shortcutFromKey } from '../core/commands/shortcut'
import { insertPlainText } from '../editor-module/editing/insert'
import { handleCellKey, moveToNextCell } from '../editor-module/table/cell-selection'
import { cellText } from '../editor-module/table/grid'
import type { App } from './app'

/** Tab im Fliesstext: ein breites Leerzeichen, weil Tabulatoren in Mails verschwinden */
const EM_SPACE = '\u2003'

/** Tastendruck im Bearbeitungsbereich. True = verarbeitet. */
export function handleEditorKey(app: App, event: KeyboardEvent): boolean {
  const { editor, view } = app
  if (!editor || event.isComposing) return false
  if (event.key === 'Escape' && (view.pen || view.painter)) {
    app.update({ pen: null, painter: null })
    return true
  }
  if (handleCellKey(editor, event)) return true
  if (event.key === 'Tab' && !event.ctrlKey && !event.altKey) {
    handleTab(app, event.shiftKey)
    return true
  }
  const { table } = app
  if (table && event.key === 'Escape') {
    editor.setCells([table.active.cell])
    return true
  }
  if (table && event.ctrlKey && event.key === 'a') {
    // Wie in Word: zuerst der Inhalt der Zelle, beim zweiten Mal die ganze Tabelle
    const { cell } = table.active
    const selected = String(document.getSelection() ?? '').trim()
    if (selected === cellText(cell)) {
      editor.setCells([
        cell,
        ...table.grid.cells.map((info) => info.cell).filter((c) => c !== cell),
      ])
    } else document.getSelection()?.selectAllChildren(cell)
    return true
  }
  return handleShortcut(app, event)
}

/** Kürzel aus dem Befehlsregister; gilt im ganzen Fenster. */
export function handleShortcut(app: App, event: KeyboardEvent): boolean {
  const shortcut = shortcutFromKey(event)
  const commands = shortcut ? app.commands.forShortcut(shortcut) : []
  if (commands.length === 0) return false
  // Ein gerade unmöglicher Befehl lässt die Taste durch (z. B. Umschalt+Leertaste im Text)
  return commands.some(({ id }) => app.run(id)) || event.ctrlKey
}

/** Kürzel, die zur ganzen Mail gehören: gelten auch in Eingabefeldern. */
export function handleMailShortcut(app: App, event: KeyboardEvent): boolean {
  const shortcut = shortcutFromKey(event)
  const commands = shortcut ? app.commands.forShortcut(shortcut) : []
  // Dazu die Suche im Text: Ctrl+F und Ctrl+G gelten auch im Suchfeld selbst
  const ofMail = commands.filter(({ id }) => id.startsWith('file.') || id.startsWith('view.find'))
  if (ofMail.length === 0) return false
  ofMail.some(({ id }) => app.run(id))
  // Auch wenn gerade keiner möglich ist: Ctrl+S soll nie die Seite speichern
  return true
}

function handleTab(app: App, isBackward: boolean): void {
  const { editor } = app
  if (!editor) return
  const isListInCell = editor.selectedItems.length > 0
  if (isListInCell) {
    editor.shiftListLevel(isBackward ? 'out' : 'in')
    return
  }
  if (moveToNextCell(editor, isBackward ? -1 : 1)) return
  if (isBackward) return
  const text = editor.closest('pre') ? '  ' : EM_SPACE
  editor.run('insertTab', (edit) => insertPlainText(edit, text))
}
