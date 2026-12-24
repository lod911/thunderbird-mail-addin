import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openEditor } from '../../../tests/support/editing'
import type { Transaction } from '../editing/editing-area'
import { History } from './history'

afterEach(closeArea)

describe('Rückgängig und Wiederholen im Editor', () => {
  it('fasst zusammenhängendes Tippen zu einem Schritt zusammen', async () => {
    const { editor, show } = openEditor('<p>a|</p>')

    await userEvent.keyboard('bcd')
    expect(show()).toBe('<p>abcd|</p>')
    editor.undo()
    expect(show()).toBe('<p>a|</p>')
    expect(editor.history.canUndo).toBe(false)
    editor.redo()
    expect(show()).toBe('<p>abcd|</p>')
    expect(editor.history.canRedo).toBe(false)
  })

  it('trennt Tippen, Enter und Löschen', async () => {
    const { editor, show } = openEditor('<p>a|</p>')

    await userEvent.keyboard('b{Enter}cd{Backspace}')
    expect(show()).toBe('<p>ab</p><p>c|</p>')
    editor.undo()
    expect(show()).toBe('<p>ab</p><p>cd|</p>')
    editor.undo()
    expect(show()).toBe('<p>ab</p><p>|<br></p>')
    editor.undo()
    expect(show()).toBe('<p>ab|</p>')
    editor.undo()
    expect(show()).toBe('<p>a|</p>')
  })

  it('beginnt nach einem Cursorsprung einen neuen Schritt', async () => {
    const { editor, root } = openEditor('<p>a|</p>')
    await userEvent.keyboard('b{Home}')
    await userEvent.keyboard('c')
    editor.undo()
    expect(root.innerHTML).toBe('<p>ab</p>')
  })

  it('verwirft Wiederholen, sobald etwas Neues geschrieben wird', async () => {
    const { editor, root } = openEditor('<p>a|</p>')
    await userEvent.keyboard('b')
    editor.undo()
    await userEvent.keyboard('c')
    editor.redo()
    expect(root.innerHTML).toBe('<p>ac</p>')
  })
})

describe('History', () => {
  const typed = (source = 'insertText'): Transaction => {
    const node = document.createTextNode('')
    const point = { node, offset: 0 }
    const selection = { anchor: point, focus: point }
    return { operations: [], selectionBefore: selection, selectionAfter: selection, source }
  }

  it('beginnt nach einer Pause einen neuen Schritt', () => {
    let time = 0
    const history = new History(() => time)
    const transaction = typed()
    history.record(transaction)
    time = 900
    history.record(transaction)
    time = 2000
    history.record(transaction)

    expect(history.takeUndo()).not.toBeNull()
    expect(history.takeUndo()).not.toBeNull()
    expect(history.takeUndo()).toBeNull()
    expect(history.takeRedo()).not.toBeNull()
  })

  it('behält höchstens 500 Schritte', () => {
    const history = new History()
    for (let i = 0; i < 600; i++) history.record(typed('befehl'))
    let count = 0
    while (history.takeUndo()) count++
    expect(count).toBe(500)
    history.clear()
    expect(history.takeRedo()).toBeNull()
  })
})
