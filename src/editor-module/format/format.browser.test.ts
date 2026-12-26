import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openEditor } from '../../../tests/support/editing'
import type { Editor } from '../editor'
import {
  alignBlocks,
  applyParagraphStyle,
  insertBlock,
  PARAGRAPH_STYLES,
  paragraphStyleOf,
  setLineHeight,
  setParagraphSpacing,
} from './blocks'
import type { InlineFormat } from './inline-format'
import {
  type ListKind,
  listMarkerOf,
  markerForText,
  setListMarker,
  setListStart,
  toggleCheckMark,
  toggleList,
} from './lists'
import { INLINE_CODE_STYLE, withFallbackFonts } from './styles'

afterEach(closeArea)

const set = (editor: Editor, patch: Partial<InlineFormat>) =>
  editor.changeFormat('format', (format) => ({ ...format, ...patch }))
const style = (editor: Editor, name: string, value: string) =>
  editor.changeFormat('format', (format) => ({
    ...format,
    styles: { ...format.styles, [name]: value },
  }))

/** Führt aus, prüft das Ergebnis und dass Rückgängig exakt den Anfang liefert. */
function check(before: string, action: (editor: Editor) => void, after: string): void {
  const { editor, root, show } = openEditor(before)
  const original = root.innerHTML
  action(editor)
  expect(/[[|]/.test(after) ? show() : root.innerHTML).toBe(after)
  while (editor.history.canUndo) editor.undo()
  expect(root.innerHTML).toBe(original)
}

describe('Zeichenformat', () => {
  it.each<[string, string, Partial<InlineFormat>, string]>([
    ['fett', '<p>a[b]c</p>', { bold: true }, '<p>a<strong>[b]</strong>c</p>'],
    ['Text mit b-Element entfetten', '<p>a<b>[b]c</b></p>', { bold: false }, '<p>a[b]<b>c</b></p>'],
    [
      'über Absätze',
      '<p>a[b</p><p>c]d</p>',
      { italic: true },
      '<p>a<em>[b</em></p><p><em>c]</em>d</p>',
    ],
    [
      'teilweise formatiert wird einheitlich',
      '<p>[a<b>b</b><strong>c</strong>d]</p>',
      { bold: true },
      '<p><strong>[abcd]</strong></p>',
    ],
    [
      'verschachtelt wird flach',
      '<p><i><b>[a]b</b></i></p>',
      { underline: true },
      '<p><strong><em><u>[a]</u></em></strong><i><b>b</b></i></p>',
    ],
    ['hochgestellt', '<p>m[2]</p>', { script: 'super' }, '<p>m<sup>[2]</sup></p>'],
    [
      'Inline-Code',
      '<p>[x]</p>',
      { code: true },
      `<p><code style="${INLINE_CODE_STYLE.replaceAll('"', '&quot;')}">[x]</code></p>`,
    ],
    [
      'Link',
      '<p>[x]</p>',
      { link: 'https://example.com' },
      '<p><a href="https://example.com">[x]</a></p>',
    ],
    [
      'Link entfernen',
      '<p><a href="https://example.com">[x]</a></p>',
      { link: null },
      '<p>[x]</p>',
    ],
  ])('%s', (_, before, patch, after) => {
    check(before, (editor) => set(editor, patch), after)
  })

  it('schreibt gleiches Format immer gleich, egal in welcher Reihenfolge', () => {
    const { editor, root } = openEditor('<p>[x]</p>')
    set(editor, { italic: true })
    style(editor, 'color', 'red')
    set(editor, { bold: true })
    const first = root.innerHTML
    const other = openEditor('<p>[x]</p>')
    set(other.editor, { bold: true })
    set(other.editor, { italic: true })
    style(other.editor, 'color', 'red')
    expect(other.root.innerHTML).toBe(first)
    expect(first).toBe('<p><span style="color: red;"><strong><em>x</em></strong></span></p>')
  })

  it('liest alte und versteckte Schreibweisen', () => {
    const { editor } = openEditor(
      '<p><font color="#ff0000" size="5"><span style="font-weight:700; mso-x: 1; text-decoration: underline line-through">[x]</span></font></p>',
    )
    const format = editor.inlineFormat
    expect(format).toMatchObject({ bold: true, underline: true, strike: true })
    expect(format.styles).toEqual({ color: '#ff0000', 'font-size': '18pt' })
  })

  it('merkt sich ein Format ohne Markierung für den nächsten Text', async () => {
    const { editor, show } = openEditor('<p>a|</p>')
    set(editor, { bold: true })
    expect(editor.inlineFormat.bold).toBe(true)
    await userEvent.keyboard('bc')
    expect(show()).toBe('<p>a<strong>bc|</strong></p>')
    set(editor, { bold: false })
    await userEvent.keyboard('d')
    expect(show()).toBe('<p>a<strong>bc</strong>d|</p>')
  })

  it('gilt nur als aktiv, wenn die ganze Markierung so formatiert ist', () => {
    expect(openEditor('<p><b>[a</b>b]</p>').editor.inlineFormat.bold).toBe(false)
    expect(openEditor('<p><b>[a</b><strong>b]</strong></p>').editor.inlineFormat.bold).toBe(true)
  })

  it('ergänzt Ersatzschriften', () => {
    expect(withFallbackFonts('Calibri')).toBe('Calibri, Carlito, Arial, sans-serif')
    expect(withFallbackFonts('"Comic Sans MS"')).toBe(
      '"Comic Sans MS", Arial, Helvetica, sans-serif',
    )
    expect(withFallbackFonts('Foo, serif')).toBe('Foo, serif')
  })
})

describe('Absätze', () => {
  const styles = Object.fromEntries(PARAGRAPH_STYLES.map((entry) => [entry.id, entry]))

  it('Vorlage setzt Aussehen fest und entfernt widersprechende Formate', () => {
    const { editor, root } = openEditor(
      '<p>a <span style="font-size: 8pt; color: red;"><b>b</b> <i>c|</i></span></p>',
    )
    editor.changeBlocks('style', (edit, blocks) => {
      if (styles.heading1) applyParagraphStyle(edit, blocks, styles.heading1)
    })
    expect(root.innerHTML).toBe(`<h1 style="${styles.heading1?.style}">a b <em>c</em></h1>`)
    expect(paragraphStyleOf(root.children[0] as Element)?.id).toBe('heading1')
    editor.undo()
    expect(root.innerHTML).toContain('<b>b</b>')
  })

  it('macht aus losem Text Absätze', () => {
    check(
      'a<br>b|<br>c',
      (editor) =>
        editor.changeBlocks('align', (edit, blocks) => alignBlocks(edit, blocks, 'right')),
      'a<br><p style="margin: 0px; text-align: right;">b</p>c',
    )
  })

  it('richtet aus und setzt Abstände', () => {
    check(
      '<p>a[b</p><p>c]</p>',
      (editor) => {
        editor.changeBlocks('x', (edit, blocks) => alignBlocks(edit, blocks, 'center'))
        editor.changeBlocks('x', (edit, blocks) => alignBlocks(edit, blocks, 'left'))
        editor.changeBlocks('x', (edit, blocks) => setLineHeight(edit, blocks, '1.5'))
        editor.changeBlocks('x', (edit, blocks) => setParagraphSpacing(edit, blocks, '0px'))
      },
      '<p style="line-height: 1.5; margin-top: 0px; margin-bottom: 0px;">ab</p><p style="line-height: 1.5; margin-top: 0px; margin-bottom: 0px;">c</p>',
    )
  })

  it('setzt Blöcke nach dem Absatz ein und lässt Platz zum Weiterschreiben', () => {
    const insert = (editor: Editor) =>
      editor.run('block', (edit) => insertBlock(edit, document.createElement('hr')))
    check('<p>a|</p>', insert, '<p>a</p><hr><p><br></p>')
    check('<p>a</p><p>|<br></p><p>b</p>', insert, '<p>a</p><hr><p>b</p>')
    check('a|<br>b', insert, 'a<br><hr><p><br></p>b')
    check('', insert, '<hr><p><br></p>')
  })
})

describe('Listen', () => {
  const toggle = (editor: Editor, kind: ListKind) =>
    editor.changeBlocks('list', (edit, blocks) => toggleList(edit, blocks, kind))
  const plain = (html: string) => html.replace(/ (style|type)="[^"]*"/g, '')

  it('schaltet Absätze zu einer Liste und zurück', () => {
    const { editor, root } = openEditor('<p>[a</p><p>b</p><p>c]</p>')
    toggle(editor, 'bullet')
    expect(plain(root.innerHTML)).toBe('<ul><li>a</li><li>b</li><li>c</li></ul>')
    toggle(editor, 'number')
    expect(plain(root.innerHTML)).toBe('<ol><li>a</li><li>b</li><li>c</li></ol>')
    toggle(editor, 'number')
    expect(root.innerHTML).toBe('<p>a</p><p>b</p><p>c</p>')
  })

  it('hält mehrere Absätze eines Punkts beim Ausschalten auseinander', () => {
    check(
      '<ul><li><p>[a</p><p>b</p></li><li>c<p>d]</p></li></ul>',
      (editor) => toggle(editor, 'bullet'),
      '<p>a</p><p>b</p><p>c</p><p>d</p>',
    )
  })

  it('nimmt einen mittleren Punkt heraus und teilt die Liste', () => {
    const { editor, root } = openEditor('<ul><li>a</li><li>b|</li><li>c</li></ul>')
    toggle(editor, 'bullet')
    expect(plain(root.innerHTML)).toBe('<ul><li>a</li></ul><p>b</p><ul><li>c</li></ul>')
  })

  it('rückt ein und aus, mit passender Nummerierung je Ebene', () => {
    const { editor, root, show } = openEditor('<ol><li>a</li><li>b|</li><li>c</li></ol>')
    editor.shiftListLevel('in')
    expect(plain(root.innerHTML)).toBe('<ol><li>a<ol><li>b</li></ol></li><li>c</li></ol>')
    expect(root.querySelector('ol ol')?.getAttribute('type')).toBe('a')
    editor.shiftListLevel('out')
    expect(plain(show())).toBe('<ol><li>a</li><li>b|</li><li>c</li></ol>')
  })

  it('lässt sich am ersten Punkt nicht einrücken', () => {
    const { editor, root } = openEditor('<ul><li>a|</li></ul>')
    expect(editor.shiftListLevel('in')).toBe(true)
    expect(root.innerHTML).toBe('<ul><li>a</li></ul>')
    expect(openEditor('<p>a|</p>').editor.shiftListLevel('in')).toBe(false)
  })

  it('behält beim Herausrücken nachfolgende Punkte als Unterpunkte', () => {
    const { editor, root } = openEditor('<ul><li>a<ul><li>b|</li><li>c</li></ul></li></ul>')
    editor.shiftListLevel('out')
    expect(plain(root.innerHTML)).toBe('<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>')
  })

  it('Enter im leeren Punkt und Backspace am Anfang beenden die Liste', async () => {
    const first = openEditor('<ul><li>a|</li></ul>')
    await userEvent.keyboard('{Enter}')
    expect(first.show()).toBe('<ul><li>a</li><li>|<br></li></ul>')
    await userEvent.keyboard('{Enter}x')
    expect(first.show()).toBe('<ul><li>a</li></ul><p>x|</p>')

    const second = openEditor('<ul><li>|a</li></ul>')
    await userEvent.keyboard('{Backspace}')
    expect(second.show()).toBe('<p>|a</p>')
  })

  it('führt Checklisten mit Kästchen', async () => {
    const { editor, root } = openEditor('<p>a|</p>')
    toggle(editor, 'check')
    expect(plain(root.innerHTML)).toBe('<ul><li>☐&nbsp;a</li></ul>')
    await userEvent.keyboard('{End}{Enter}b')
    expect(plain(root.innerHTML)).toBe('<ul><li>☐&nbsp;a</li><li>☐ b</li></ul>')
    editor.run('check', (edit) => toggleCheckMark(edit, root.querySelector('li') as Element))
    expect(root.textContent).toBe('☑\u00a0a☐ b')
    await userEvent.keyboard('{Enter}{Enter}')
    expect(plain(root.innerHTML)).toMatch(/<\/ul><p><br><\/p>$/)
    while (editor.history.canUndo) editor.undo()
    expect(root.innerHTML).toBe('<p>a</p>')
  })

  describe('Aufzählungszeichen und Nummerierung', () => {
    const listOf = (root: HTMLElement, selector = 'ul, ol') =>
      root.querySelector(selector) as HTMLElement
    const mark = (editor: Editor, list: HTMLElement, marker: string | null) =>
      editor.run('list.marker', (edit) => setListMarker(edit, list, marker))

    it('setzt ein anderes Zeichen und behält es beim Ein- und Ausrücken', () => {
      const { editor, root } = openEditor('<p>[a</p><p>b]</p>')
      toggle(editor, 'bullet')
      expect(listMarkerOf(listOf(root))).toBeNull()
      expect(listOf(root).style.listStyleType).toBe('disc')

      mark(editor, listOf(root), 'square')
      expect(listOf(root).style.listStyleType).toBe('square')
      expect(listMarkerOf(listOf(root))).toBe('square')

      document.getSelection()?.collapse(root.querySelectorAll('li')[1] as Node, 0)
      editor.shiftListLevel('in')
      editor.shiftListLevel('out')
      expect(listOf(root).style.listStyleType).toBe('square')
    })

    it('zeigt ein eigenes Zeichen als Aufzählungszeichen', () => {
      const { editor, root } = openEditor('<p>a|</p>')
      toggle(editor, 'bullet')
      mark(editor, listOf(root), markerForText('–'))
      expect(getComputedStyle(listOf(root)).listStyleType).toBe('"– "')
      // Anführungszeichen und Rückstriche brechen den Stil nicht auf
      mark(editor, listOf(root), markerForText('"\\'))
      expect(getComputedStyle(listOf(root)).listStyleType).toBe('"\\"\\\\ "')
      expect(listOf(root).style.paddingLeft).toBe('28px')
    })

    it('stellt mit «automatisch» das Zeichen der Ebene wieder her', () => {
      const { editor, root } = openEditor('<p>a|</p>')
      toggle(editor, 'bullet')
      mark(editor, listOf(root), 'circle')
      mark(editor, listOf(root), null)
      expect(listOf(root).style.listStyleType).toBe('disc')
      expect(listMarkerOf(listOf(root))).toBeNull()
      while (editor.history.canUndo) editor.undo()
      expect(root.innerHTML).toBe('<p>a</p>')
    })

    it.each([
      ['upper-alpha', 'A'],
      ['lower-alpha', 'a'],
      ['upper-roman', 'I'],
      ['lower-roman', 'i'],
      ['decimal', '1'],
    ])('nummeriert mit %s auch für Outlook (type="%s")', (marker, type) => {
      const { editor, root } = openEditor('<p>a|</p>')
      toggle(editor, 'number')
      mark(editor, listOf(root), marker)
      expect(listOf(root).style.listStyleType).toBe(marker)
      expect(listOf(root).getAttribute('type')).toBe(type)
    })

    it('nimmt für eine Liste nur Zeichen ihrer Art an', () => {
      const { editor, root } = openEditor('<p>a|</p>')
      toggle(editor, 'number')
      mark(editor, listOf(root), 'square')
      expect(listOf(root).style.listStyleType).toBe('decimal')
      toggle(editor, 'bullet')
      mark(editor, listOf(root), 'upper-roman')
      expect(listOf(root).style.listStyleType).toBe('disc')
      mark(editor, listOf(root), 'url(x)')
      expect(listOf(root).style.listStyleType).toBe('disc')
    })

    it('verliert das gewählte Zeichen beim Wechsel der Listenart', () => {
      const { editor, root } = openEditor('<p>a|</p>')
      toggle(editor, 'bullet')
      mark(editor, listOf(root), 'square')
      toggle(editor, 'number')
      expect(listOf(root).style.listStyleType).toBe('decimal')
      expect(listMarkerOf(listOf(root))).toBeNull()
    })

    it('lässt die Nummerierung bei einer anderen Zahl beginnen', () => {
      const { editor, root } = openEditor('<p>a|</p>')
      toggle(editor, 'number')
      const list = listOf(root) as HTMLOListElement
      editor.run('list.start', (edit) => setListStart(edit, list, 5))
      expect(list.start).toBe(5)
      editor.run('list.start', (edit) => setListStart(edit, list, 1))
      expect(list.hasAttribute('start')).toBe(false)
    })
  })
})
