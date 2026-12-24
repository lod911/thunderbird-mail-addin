import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openEditor } from '../../../tests/support/editing'
import type { Editor } from '../editor'
import { handleCellKey, moveToNextCell, pasteTable, selectBetween } from './cell-selection'
import { addCalculation } from './content'
import { cellText, TableGrid } from './grid'
import { DEFAULT_LAYOUT } from './layouts'

afterEach(closeArea)

const HTML =
  '<table><tbody><tr><td>a|</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table><p>danach</p>'

function open(html = HTML) {
  const { editor, root } = openEditor(html, {
    onPasteTable: (target, content, own) => {
      pasteTable(target, content, own, DEFAULT_LAYOUT)
      return true
    },
  })
  const cells = () => [...root.querySelectorAll<HTMLTableCellElement>('td, th')]
  return {
    editor,
    root,
    cell: (index: number) => cells()[index] as HTMLTableCellElement,
    texts: () => [...root.querySelectorAll('table')].map((t) => new TableGrid(t).texts()),
    select: (a: number, b: number) =>
      selectBetween(editor, cells()[a] as HTMLTableCellElement, cells()[b] as HTMLTableCellElement),
  }
}

const marked = (editor: Editor) => editor.cells.map((cell) => cellText(cell)).join('')
const key = (name: string, shiftKey = false, ctrlKey = false) => ({
  key: name,
  shiftKey,
  ctrlKey,
  altKey: false,
})

/** Echte Tasten: Nur so reicht Firefox die Zwischenablage durch. Liefert den kopierten Text. */
async function press(letter: 'c' | 'x' | 'v'): Promise<string> {
  let text = ''
  const read = (event: ClipboardEvent) => {
    text = event.clipboardData?.getData('text/plain') ?? ''
  }
  document.addEventListener('copy', read, { once: true })
  await userEvent.keyboard(`{Control>}${letter}{/Control}`)
  document.removeEventListener('copy', read)
  return text
}

const input = (root: HTMLElement, inputType: string, data?: string) =>
  root.dispatchEvent(
    new InputEvent('beforeinput', {
      inputType,
      data: data ?? null,
      bubbles: true,
      cancelable: true,
    }),
  )

describe('Zellmarkierung', () => {
  it('bewegt und erweitert die Markierung mit den Pfeiltasten', () => {
    const { editor, cell } = open()
    editor.setCells([cell(0)])
    expect(handleCellKey(editor, key('ArrowRight'))).toBe(true)
    expect(marked(editor)).toBe('b')
    handleCellKey(editor, key('ArrowDown', true))
    expect(marked(editor)).toBe('bd')
    handleCellKey(editor, key('ArrowLeft', true))
    expect(marked(editor)).toBe('bacd')
    handleCellKey(editor, key('ArrowUp', true))
    expect(marked(editor)).toBe('ba')
    handleCellKey(editor, key('ArrowUp'))
    expect(marked(editor)).toBe('ba')
    handleCellKey(editor, key('a', false, true))
    expect(marked(editor)).toBe('abcd')
    handleCellKey(editor, key('Escape'))
    expect(editor.cells).toEqual([])
    expect(handleCellKey(editor, key('ArrowUp'))).toBe(false)
  })

  it('F2 und Enter setzen den Cursor ans Ende der Zelle', () => {
    const { editor, cell } = open()
    editor.setCells([cell(1)])
    handleCellKey(editor, key('F2'))
    expect(editor.cells).toEqual([])
    const selection = getSelection() as Selection
    expect(cell(1).contains(selection.anchorNode)).toBe(true)
    expect(selection.isCollapsed).toBe(true)
  })

  it('Entf leert die Zellen, Tippen ersetzt den Inhalt', () => {
    const { editor, root, select, texts } = open()
    select(0, 1)
    handleCellKey(editor, key('Delete'))
    expect(texts()).toEqual([
      [
        ['', ''],
        ['c', 'd'],
      ],
    ])
    select(2, 3)
    input(root, 'insertText', 'x')
    expect(texts()).toEqual([
      [
        ['', ''],
        ['x', 'd'],
      ],
    ])
    input(root, 'insertText', 'y')
    expect(texts()).toEqual([
      [
        ['', ''],
        ['xy', 'd'],
      ],
    ])
    select(2, 3)
    input(root, 'deleteContentBackward')
    expect(texts()).toEqual([
      [
        ['', ''],
        ['', ''],
      ],
    ])
  })

  it('Tab springt weiter und legt am Ende eine Zeile an', () => {
    const { editor, texts } = open()
    moveToNextCell(editor, 1)
    expect(editor.closest('td')?.textContent).toBe('b')
    moveToNextCell(editor, 1)
    moveToNextCell(editor, 1)
    moveToNextCell(editor, 1)
    expect(texts()[0]).toHaveLength(3)
    moveToNextCell(editor, -1)
    expect(editor.closest('td')?.textContent).toBe('d')
  })
})

describe('Zellen kopieren und einfügen', () => {
  it('kopiert eine Zeile als HTML und Text und fügt sie darunter ein', async () => {
    const { root, select, texts } = open()
    select(0, 1)
    expect(await press('c')).toBe('a\tb')
    await press('v')
    expect(texts()).toEqual([
      [
        ['a', 'b'],
        ['a', 'b'],
        ['c', 'd'],
      ],
    ])
    expect(root.innerHTML).not.toContain('data-copy')
  })

  it('schneidet ganze Spalten aus', async () => {
    const { editor, select, texts } = open()
    select(0, 2)
    await press('x')
    expect(texts()).toEqual([[['b'], ['d']]])
    await press('v')
    expect(texts()).toEqual([
      [
        ['b', 'a'],
        ['d', 'c'],
      ],
    ])
    editor.undo()
    editor.undo()
    expect(texts()).toEqual([
      [
        ['a', 'b'],
        ['c', 'd'],
      ],
    ])
  })

  it('schneidet einzelne Zellen nur leer', async () => {
    const { select, texts } = open()
    select(0, 0)
    await press('x')
    expect(texts()).toEqual([
      [
        ['', 'b'],
        ['c', 'd'],
      ],
    ])
  })

  it('macht aus Excel-Text eine gestaltete Tabelle', () => {
    const { editor, root, texts } = open('<p>|</p>')
    const data = new DataTransfer()
    data.setData('text/plain', 'Name\tBetrag\r\nA\t12.50\r\n')
    editor.paste(data)
    expect(texts()).toEqual([
      [
        ['Name', 'Betrag'],
        ['A', '12.50'],
      ],
    ])
    const cells = root.querySelectorAll('th')
    expect(cells.length).toBe(2)
    expect(cells[1]?.style.textAlign).toBe('right')
    expect(root.querySelector('table')?.style.borderCollapse).toBe('collapse')
    expect(editor.closest('p')).not.toBeNull()
  })

  it('fügt Excel-Daten in eine bestehende Tabelle ein und erweitert sie', () => {
    const { editor, texts, cell } = open()
    editor.setCells([cell(3)])
    const data = new DataTransfer()
    data.setData('text/html', '<table><tr><td bgcolor="red">1</td><td>2</td></tr></table>')
    editor.paste(data)
    expect(texts()).toEqual([
      [
        ['a', 'b', ''],
        ['c', '1', '2'],
      ],
    ])
    expect(marked(editor)).toBe('12')
  })
})

describe('Mitrechnende Ergebnisse', () => {
  it('rechnet beim Tippen mit, bis das Ergebnis von Hand geändert wird', () => {
    const { editor, root, texts, cell } = open(
      '<table><tbody><tr><td>x</td><td>1|</td></tr><tr><td>y</td><td>2</td></tr></tbody></table>',
    )
    const table = root.querySelector('table') as HTMLTableElement
    editor.run('table.sum', (edit) => addCalculation(edit, table, [1], 'sum'))
    expect(texts()[0]?.at(-1)).toEqual(['Summe', '3'])
    input(root, 'insertText', '0')
    expect(texts()[0]?.at(-1)).toEqual(['Summe', '12'])
    editor.undo()
    expect(texts()[0]?.at(-1)).toEqual(['Summe', '3'])
    editor.setCells([cell(5)])
    input(root, 'insertText', '9')
    expect(root.querySelector('[data-calc]')).toBeNull()
    expect(texts()[0]?.at(-1)).toEqual(['Summe', '9'])
  })
})
