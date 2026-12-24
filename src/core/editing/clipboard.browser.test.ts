import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openEditor } from '../../../tests/support/editing'
import { parseTabularText } from '../editor'
import { cleanClipboardHtml, OWN_CLIPBOARD_TYPE } from './clipboard'

afterEach(closeArea)

function clean(html: string): string {
  const holder = document.createElement('div')
  holder.append(cleanClipboardHtml(html))
  return holder.innerHTML
}

describe('Zwischenablage bereinigen', () => {
  it.each([
    [
      'Webseite',
      '<style>p{color:red}</style><div class="x"><h4 style="font-family:Foo">Titel</h4>\n <p style="color:#123;font-size:9px">Text <span style="font-weight:600">fett</span> <a href="https://example.com" onclick="x()">Link</a></p><script>x()</script></div>',
      '<h3>Titel</h3><p>Text <strong>fett</strong> <a href="https://example.com">Link</a></p>',
    ],
    ['gefährliche Links', '<a href="javascript:x()">a</a>', 'a'],
    ['versteckter Text', '<p>a<span style="display:none">geheim</span></p>', '<p>a</p>'],
    ['Outlook-Leerzeile', '<p class="MsoNormal"><o:p>&nbsp;</o:p></p>', '<p><br></p>'],
    ['externe Bilder', '<p>a<img src="https://example.com/x.png"></p>', '<p>a</p>'],
    [
      'Tabelle mit Absätzen',
      '<table style="x" width="5"><thead><tr><th bgcolor="red"><p>A</p><p>B</p></th><td colspan="2">C</td></tr></thead></table>',
      '<table><tbody><tr><th>A<br>B</th><td colspan="2">C</td></tr></tbody></table>',
    ],
    ['div als Absatz', '<div>a</div><div>b</div>', '<p>a</p><p>b</p>'],
  ])('%s', (_, html, expected) => {
    expect(clean(html)).toBe(expected)
  })

  it('macht aus Word-Listen echte Listen', () => {
    const item = (level: number, marker: string, text: string) =>
      `<p class="MsoListParagraph" style="mso-list:l0 level${level} lfo1"><![if !supportLists]><span style="mso-list:Ignore">${marker}<span>&nbsp; </span></span><![endif]>${text}</p>`
    expect(clean(item(1, '1.', 'eins') + item(2, '·', 'innen') + item(1, '2.', 'zwei'))).toBe(
      '<ol><li>eins<ul><li>innen</li></ul></li><li>zwei</li></ol>',
    )
  })
})

describe('Einfügen', () => {
  const paste = (html: string, data: Record<string, string>, options = {}) => {
    const opened = openEditor(html, options)
    const transfer = new DataTransfer()
    for (const [type, value] of Object.entries(data)) transfer.setData(type, value)
    opened.editor.paste(transfer)
    return opened
  }

  it.each([
    ['Satzteil', '<p>a|d</p>', 'b<b>c</b>', '<p>ab<strong>c|</strong>d</p>'],
    ['in leeren Absatz', '<p>|<br></p>', '<p>x</p>', '<p>x|</p>'],
    ['mehrere Absätze', '<p>a|d</p>', '<p>b</p><p>c</p>', '<p>ab</p><p>c|d</p>'],
    ['Liste', '<p>a|</p>', '<ul><li>x</li></ul>', '<p>a</p><ul><li>x</li></ul><p>|<br></p>'],
    ['Überschrift in leeren Absatz', '<p>|<br></p>', '<h1>x</h1>', '<h1>x</h1><p>|<br></p>'],
    [
      'Absätze in Zelle',
      '<table><tbody><tr><td>a|</td></tr></tbody></table>',
      '<p>b</p><p>c</p>',
      '<table><tbody><tr><td>ab<br>c|</td></tr></tbody></table>',
    ],
    ['ersetzt die Markierung', '<p>a[x</p><p>y]d</p>', '<p>b</p>', '<p>ab|d</p>'],
  ])('%s', (_, before, html, after) => {
    const { show, editor, root } = paste(before, { 'text/html': html })
    // Der Cursor darf auch direkt hinter dem Format-Element stehen
    expect(show().replace('</strong>|', '|</strong>')).toBe(after)
    editor.undo()
    expect(root.innerHTML).toBe(before.replace(/[[\]|]/g, ''))
  })

  it('behält die Gestaltung von eigenen Kopien', () => {
    const html = '<span style="color: red;">x</span>'
    const { root } = paste('<p>a|</p>', { [OWN_CLIPBOARD_TYPE]: html, 'text/html': html })
    expect(root.innerHTML).toBe(`<p>a${html}</p>`)
  })

  it('fügt in Code nur Text ein', () => {
    const { root } = paste('<pre>a|</pre>', { 'text/html': '<b>b</b>', 'text/plain': 'b' })
    expect(root.innerHTML).toBe('<pre>ab</pre>')
  })

  it('reicht Bilder und Tabellen weiter', () => {
    const onPasteTable = vi.fn(() => true)
    paste('<p>|</p>', { 'text/html': '<table><tr><td>1</td></tr></table>' }, { onPasteTable })
    expect(onPasteTable).toHaveBeenCalledOnce()
    paste('<p>|</p>', { 'text/plain': 'a\tb\nc\td\n' }, { onPasteTable })
    expect(onPasteTable).toHaveBeenLastCalledWith(
      expect.anything(),
      [
        ['a', 'b'],
        ['c', 'd'],
      ],
      false,
    )
  })

  it('kopiert und verschiebt mit Gestaltung', async () => {
    const { show } = openEditor('<p>a<span style="color: red;">[b]</span>c</p>')
    await userEvent.keyboard('{Control>}x{/Control}')
    expect(show()).toBe('<p>a|c</p>')
    await userEvent.keyboard('{Control>}v{/Control}')
    expect(show().replace('|', '')).toBe('<p>a<span style="color: red;">b</span>c</p>')
  })
})

describe('Tabellentext', () => {
  it('erkennt Excel-Text und CSV mit Anführungszeichen', () => {
    expect(parseTabularText('a\tb\r\n1\t2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
    expect(parseTabularText('a;"b;""c"""\n1;2')).toEqual([
      ['a', 'b;"c"'],
      ['1', '2'],
    ])
  })

  it('hält normalen Text nicht für eine Tabelle', () => {
    expect(parseTabularText('Hallo; wie geht es?')).toBeNull()
    expect(parseTabularText('eins; zwei\ndrei')).toBeNull()
  })
})
