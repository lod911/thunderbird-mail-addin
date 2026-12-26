import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openEditor } from '../../tests/support/editing'
import { markerForText } from '../editor-module/format/lists'
import {
  applyFormatChoice,
  type FormatChoice,
  previewFormatChoice,
  readFormatState,
} from './format-choice'

afterEach(closeArea)

/** Wendet an, prüft und nimmt mit einem einzigen Rückgängig alles zurück. */
function check(before: string, choice: FormatChoice, verify: (root: HTMLElement) => void): void {
  const { editor, root } = openEditor(before)
  const original = root.innerHTML
  applyFormatChoice(editor, choice)
  verify(root)
  editor.undo()
  expect(root.innerHTML).toBe(original)
  expect(editor.history.canUndo).toBe(false)
}

const styleOf = (root: HTMLElement, selector: string) =>
  (root.querySelector(selector) as HTMLElement).style

describe('Dialog «Formatieren»: Anwenden', () => {
  it('ändert die Schrift der Markierung in einem Schritt', () => {
    check(
      '<p>a[b]c</p>',
      {
        font: 'Georgia, "Times New Roman", serif',
        size: '14pt',
        bold: true,
        underline: true,
        color: '#cf222e',
        highlight: '#fff2a8',
        letterSpacing: '1px',
        uppercase: true,
      },
      (root) => {
        // Wie die Elemente verschachtelt sind, ist hier gleich: Es zählt, was am Text «b» gilt
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        let text = walker.nextNode()
        while (text && text.textContent !== 'b') text = walker.nextNode()
        const holder = text?.parentElement as HTMLElement
        expect(holder.closest('strong')).not.toBeNull()
        expect(holder.closest('u')).not.toBeNull()
        const style = getComputedStyle(holder)
        expect(style.fontFamily).toContain('Georgia')
        expect(Number.parseFloat(style.fontSize)).toBeCloseTo((14 * 96) / 72, 2)
        expect(style.color).toBe('rgb(207, 34, 46)')
        // Der Hintergrund vererbt sich nicht: Er steht an einem der umschliessenden Elemente
        const marked = holder.closest<HTMLElement>('[style*="background"]')
        expect(marked && getComputedStyle(marked).backgroundColor).toBe('rgb(255, 242, 168)')
        expect(marked?.textContent).toBe('b')
        expect(style.letterSpacing).toBe('1px')
        expect(style.textTransform).toBe('uppercase')
        expect(root.textContent).toBe('abc')
      },
    )
  })

  it('lässt unberührt, was nicht gewählt ist', () => {
    check('<p><b>[a</b>b]</p>', { italic: true }, (root) => {
      expect(root.innerHTML).toBe('<p><strong><em>a</em></strong><em>b</em></p>')
    })
  })

  it('nimmt mit «Standard» eine Angabe wieder weg', () => {
    check(
      '<p><span style="color: #cf222e; font-size: 14pt;"><b>[a]</b></span></p>',
      { color: null, size: null, bold: false, script: 'super' },
      (root) => {
        expect(root.innerHTML).toBe('<p><sup>a</sup></p>')
      },
    )
  })

  it('formatiert die Absätze der Markierung', () => {
    check(
      '<p>a|</p><p>b</p>',
      { align: 'center', lineHeight: '1.5', paragraphSpacing: '16px', indent: 28 },
      (root) => {
        const first = styleOf(root, 'p')
        expect(first.textAlign).toBe('center')
        expect(first.lineHeight).toBe('1.5')
        expect(first.marginBottom).toBe('16px')
        expect(first.marginLeft).toBe('28px')
        expect(root.querySelectorAll('p')[1]?.hasAttribute('style')).toBe(false)
      },
    )
    check(
      '<p style="line-height: 2; margin-left: 28px; text-align: right;">a|</p>',
      { align: 'left', lineHeight: null, indent: 0 },
      (root) => {
        expect(root.innerHTML).toBe('<p>a</p>')
      },
    )
  })

  it('setzt das Aufzählungszeichen der Liste am Cursor', () => {
    const list = '<ul style="padding-left: 28px; list-style-type: disc;"><li>a|</li><li>b</li></ul>'
    check(list, { marker: 'square' }, (root) => {
      expect(styleOf(root, 'ul').listStyleType).toBe('square')
    })
    check(list, { marker: markerForText('→') }, (root) => {
      expect(getComputedStyle(root.querySelector('ul') as Element).listStyleType).toBe('"→ "')
    })
  })

  it('setzt Nummerierung und Startwert einer nummerierten Liste', () => {
    check(
      '<ol type="1" style="padding-left: 28px; list-style-type: decimal;"><li>a|</li></ol>',
      { marker: 'upper-alpha', start: 4 },
      (root) => {
        const list = root.querySelector('ol') as HTMLOListElement
        expect(list.style.listStyleType).toBe('upper-alpha')
        expect(list.getAttribute('type')).toBe('A')
        expect(list.start).toBe(4)
      },
    )
  })

  it('merkt die Schrift ohne Markierung für das nächste getippte Zeichen vor', async () => {
    const { editor, root } = openEditor('<p>a|</p>')
    applyFormatChoice(editor, { bold: true, color: '#1a7f37' })
    expect(root.innerHTML).toBe('<p>a</p>')
    await userEvent.keyboard('x')
    const typed = root.querySelector('strong')
    expect(typed?.textContent).toBe('x')
    expect(getComputedStyle(typed as Element).color).toBe('rgb(26, 127, 55)')
  })

  it('legt ohne Wahl keinen Rückgängig-Schritt an', () => {
    const { editor, root } = openEditor('<p>a[b]c</p>')
    applyFormatChoice(editor, {})
    expect(editor.history.canUndo).toBe(false)
    expect(root.innerHTML).toBe('<p>abc</p>')
  })
})

describe('Dialog «Formatieren»: Vorschau', () => {
  it('zeigt die Wahl im Text und nimmt sie spurlos zurück', () => {
    const { editor, root } = openEditor('<p>a[b]c</p><ul><li>d</li></ul>')
    const original = root.innerHTML
    previewFormatChoice(editor, { bold: true, align: 'right' })
    expect(root.querySelector('strong')?.textContent).toBe('b')
    expect(styleOf(root, 'p').textAlign).toBe('right')
    previewFormatChoice(editor, { italic: true })
    expect(root.querySelector('strong')).toBeNull()
    expect(root.querySelector('em')?.textContent).toBe('b')
    editor.endPreview()
    expect(root.innerHTML).toBe(original)
    expect(editor.history.canUndo).toBe(false)
  })
})

describe('Dialog «Formatieren»: Ausgangswerte', () => {
  it('liest Schrift, Absatz und Liste an der Markierung', () => {
    const { editor } = openEditor(
      '<ol start="3" type="a" data-marker="lower-alpha" style="padding-left: 28px; list-style-type: lower-alpha;">' +
        '<li style="text-align: center; line-height: 1.5;">' +
        '<span style="font-family: Georgia, serif; font-size: 12pt; color: rgb(207, 34, 46); letter-spacing: 1px; text-transform: uppercase;">' +
        '<b><i>[ab]</i></b></span></li></ol>',
    )
    expect(readFormatState(editor)).toEqual({
      hasText: true,
      font: 'Georgia, serif',
      size: '12pt',
      bold: true,
      italic: true,
      underline: false,
      strike: false,
      script: null,
      color: '#cf222e',
      highlight: null,
      letterSpacing: '1px',
      uppercase: true,
      align: 'center',
      lineHeight: '1.5',
      paragraphSpacing: null,
      indent: 0,
      list: { kind: 'number', marker: 'lower-alpha', start: 3 },
    })
  })

  it('meldet schlichten Text ohne Liste und ohne Markierung', () => {
    const { editor } = openEditor('<p style="margin-left: 56px; margin-bottom: 4px;">a|</p>')
    const state = readFormatState(editor)
    expect(state).toMatchObject({
      hasText: false,
      font: null,
      size: null,
      bold: false,
      color: null,
      align: 'left',
      lineHeight: null,
      paragraphSpacing: '4px',
      indent: 56,
      list: null,
    })
  })

  it('erkennt eine Aufzählung mit Zeichen der Ebene', () => {
    const { editor } = openEditor(
      '<ul style="padding-left: 28px; list-style-type: disc;"><li>a|</li></ul>',
    )
    expect(readFormatState(editor).list).toEqual({ kind: 'bullet', marker: null, start: 1 })
  })
})
