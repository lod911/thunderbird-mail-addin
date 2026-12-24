import { afterEach, describe, expect, it } from 'vitest'
import { closeArea, openEditor } from '../../../tests/support/editing'
import {
  BUTTON_STYLES,
  calloutById,
  createButton,
  createCallout,
  createCodeBlock,
} from '../blocks/blocks'

afterEach(closeArea)

/** Löscht alles, prüft das Ergebnis und dass Rückgängig exakt den Anfang liefert. */
function check(before: string, after: string): void {
  const { editor, root, show } = openEditor(before)
  const original = root.innerHTML
  editor.clearAllFormatting('clear')
  expect(/[[|]/.test(after) ? show() : root.innerHTML).toBe(after)
  while (editor.history.canUndo) editor.undo()
  expect(root.innerHTML).toBe(original)
}

describe('Alle Formatierungen löschen', () => {
  it.each<[string, string, string]>([
    [
      'Zeichenformate',
      '<p>[<b>a</b> <span style="font-size: 8pt; color: red;">b <i>c</i></span>]</p>',
      '<p>[a b c]</p>',
    ],
    [
      'Ausrichtung und Abstände',
      '<p style="text-align: center; line-height: 1.5;">[a</p><p align="right">b]</p>',
      '<p>a</p><p>b</p>',
    ],
    ['Überschriften', '<h1 style="font-size: 20pt;">[a]</h1>', '<p>[a]</p>'],
    [
      'Listen samt Unterpunkten',
      '<ul style="margin: 8px 0px;"><li>[a<ul><li><b>b</b></li></ul></li><li>c]</li></ul>',
      '<p>a</p><p>b</p><p>c</p>',
    ],
    [
      'Listenpunkte mit mehreren Absätzen',
      '<ul><li><h2>[a</h2><p>b</p></li><li><p>c]</p></li></ul>',
      '<p>a</p><p>b</p><p>c</p>',
    ],
    [
      'Checklisten mit ihren Kästchen',
      '<ul style="list-style-type: none;"><li>☐&nbsp;[a]</li></ul>',
      '<p>a</p>',
    ],
    [
      'Formate umgebender Bereiche',
      '<div align="center" style="color: red;"><p>[a</p><p>b]</p></div><center><p>c</p></center>',
      '<div><p>a</p><p>b</p></div><center><p>c</p></center>',
    ],
    [
      'eingerückte Bereiche',
      '<blockquote style="margin-left: 40px;"><p>[a]</p></blockquote>',
      '<div><p>a</p></div>',
    ],
  ])('entfernt %s', (_, before, after) => check(before, after))

  it.each<[string, string, string]>([
    [
      'Links, aber ohne ihr Aussehen',
      '<p>[<a href="https://example.com/" style="color: red;"><b>a</b></a>]</p>',
      '<p><a href="https://example.com/">a</a></p>',
    ],
    ['Zeilenumbrüche', '<pre style="color: red;">[a\nb]</pre>', '<pre>a\nb</pre>'],
    [
      'Tabellen samt Zellfarben',
      '<table><tbody><tr><td style="background-color: red;"><p align="right">[<b>a</b></p></td><td><b>b</b>]</td></tr></tbody></table>',
      '<table><tbody><tr><td style="background-color: red;"><p>a</p></td><td>b</td></tr></tbody></table>',
    ],
    [
      'die Signatur als solche',
      '<div class="moz-signature" style="color: red;">[<b>a</b>]</div>',
      '<div class="moz-signature">a</div>',
    ],
    [
      'Original-Zitate',
      '<blockquote type="cite"><p>[<b>a</b>]</p></blockquote>',
      '<blockquote type="cite"><p>a</p></blockquote>',
    ],
  ])('behält %s', (_, before, after) => check(before, after))

  it.each<[string, string, string]>([
    ['im Absatz', '<h1 align="center">a<b>[b]c</b></h1>', '<h1 align="center">a[b]<b>c</b></h1>'],
    ['über Absätze', '<h1>a[b</h1><h2>c</h2><h3>d]e</h3>', '<h1>ab</h1><p>c</p><h3>de</h3>'],
    [
      'in einem Listenpunkt',
      '<ul><li>[a]b</li><li>c</li></ul>',
      '<ul><li>[a]b</li><li>c</li></ul>',
    ],
    ['bis an den Anfang des nächsten Absatzes', '<h1>[a</h1><h2>]b</h2>', '<p>a</p><h2>b</h2>'],
  ])('lässt Absatzformate stehen, wenn nur ein Teil markiert ist: %s', (_, before, after) =>
    check(before, after),
  )

  it('wirkt ohne Markierung auf den Absatz mit dem Cursor', () => {
    check('<h1>a<b>b|</b></h1><h2>c</h2>', '<p>ab|</p><h2>c</h2>')
    check(
      '<ul><li>a|<ul><li><b>b</b></li></ul></li></ul>',
      '<p>a</p><ul style="margin: 8px 0px; padding-left: 28px; list-style-type: disc;"><li><b>b</b></li></ul>',
    )
  })

  it('wirkt auf markierte Zellen', () => {
    const { editor, root } = openEditor(
      '<table><tbody><tr><td><h1><b>a</b></h1></td><td><b>b</b></td></tr></tbody></table>',
    )
    editor.setCells([root.querySelector('td') as HTMLTableCellElement])
    editor.clearAllFormatting('clear')
    expect(root.querySelector('tr')?.innerHTML).toBe('<td><p>a</p></td><td><b>b</b></td>')
  })

  it('lässt Code-Blöcke und Buttons ganz, Hinweis-Boxen behalten ihren Rahmen', () => {
    const [buttonStyle] = BUTTON_STYLES
    if (!buttonStyle) throw new Error('Kein Button-Stil')
    const bold = document.createElement('b')
    bold.textContent = 'wichtig'
    const code = createCodeBlock('const a = 1', 'js').outerHTML
    const button = createButton('Los', 'https://example.com/', buttonStyle).outerHTML
    const callout = createCallout([bold], calloutById('info')).outerHTML
    const { editor, root } = openEditor(`<p>[a</p>${code}${button}${callout}<p><b>z</b>]</p>`)

    editor.clearAllFormatting('clear')

    expect(root.innerHTML).toContain(code)
    expect(root.innerHTML).toContain(button)
    expect(root.querySelector('.block-callout')?.innerHTML).toBe(
      createCallout([], calloutById('info')).innerHTML.replace(
        '<p style="margin: 0px;"><br></p>',
        '<p>wichtig</p>',
      ),
    )
    expect(root.lastElementChild?.outerHTML).toBe('<p>z</p>')
  })
})
