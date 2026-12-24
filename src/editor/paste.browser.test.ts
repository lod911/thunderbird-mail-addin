import { afterEach, describe, expect, it, vi } from 'vitest'
import calcHtml from '../../tests/fixtures/clipboard/libreoffice-calc.html?raw'
import { closeApp, nextFrame, openApp } from '../../tests/support/app'
import type { PasteMode } from '../editor-module/editor'

afterEach(closeApp)

// Künstliche paste-Ereignisse sind in Firefox leer, darum direkt an den Editor
function clipboard(content: Record<string, string>, files: File[] = []): DataTransfer {
  const data = new DataTransfer()
  for (const [type, value] of Object.entries(content)) data.setData(type, value)
  for (const file of files) data.items.add(file)
  return data
}

const calcText = 'Artikel\tMenge\tPreis\nSchrauben\t12\t3.5\nMuttern\t30\t1.2\nTotal\t42\t\n'
const picture = () => new File([new Uint8Array(8)], 'image.png', { type: 'image/png' })

describe('Tabelle aus LibreOffice Calc einfügen', () => {
  it.each([
    ['in eine leere Mail', '<p>|<br></p>'],
    ['in einen Text', '<p>Hallo| Welt</p>'],
    ['in eine Liste', '<ul><li>a|</li></ul>'],
    ['ohne Absatz', '|'],
  ])('%s', async (_, html) => {
    for (const files of [[], [picture()]]) {
      const { root, app } = await openApp(html)
      const data = clipboard({ 'text/html': calcHtml, 'text/plain': calcText }, files)
      expect(data.getData('text/html')).not.toBe('')
      app.editor?.paste(data)
      const table = root.querySelector('table')
      expect(table?.rows.length).toBe(4)
      expect(table?.rows[1]?.cells[2]?.textContent).toBe('3.5')
    }
  })
})

describe('Art des Einfügens', () => {
  const html =
    '<style>.x { color: #ff0000; border-top: 1px solid #00ff00 }</style><table><tr><td class="x" bgcolor="#FFFF00"><font face="Courier">A</font></td><td><b>B</b></td></tr></table>'
  const data = () => clipboard({ 'text/html': html, 'text/plain': 'A\tB\n' })

  /** Ohne Leserecht gilt die Art für das nächste Ctrl+V */
  async function paste(mode: PasteMode, start = '<p>|<br></p>', content = data()) {
    const { app, root } = await openApp(start)
    expect(app.editor?.pasteFromClipboard(mode)).toBe(false)
    app.editor?.paste(content)
    return root
  }

  it('behält mit Originalformatierung Farben, Rahmen und Schrift', async () => {
    const root = await paste('source')
    const { style } = root.querySelector('td') as HTMLElement
    expect(style.color).toBe('rgb(255, 0, 0)')
    expect(style.backgroundColor).toBe('rgb(255, 255, 0)')
    expect(style.borderTopColor).toBe('rgb(0, 255, 0)')
    expect(root.querySelector('td span')?.getAttribute('style')).toContain('Courier')
  })

  it('fügt ohne Formatierung reinen Text ein', async () => {
    const root = await paste('plain')
    expect(root.querySelector('table, strong')).toBeNull()
    expect(root.textContent).toMatch(/A\s+B/)
  })

  it('verteilt Text ohne Formatierung in einer Tabelle auf die Zellen', async () => {
    const root = await paste('plain', '<table><tbody><tr><td>|</td><td></td></tr></tbody></table>')
    expect([...root.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['A', 'B'])
    expect(root.querySelector('strong')).toBeNull()
  })

  it('macht aus Zeilen eine Tabelle', async () => {
    const root = await paste('table', '<p>|<br></p>', clipboard({ 'text/plain': 'eins\nzwei\n' }))
    expect(root.querySelectorAll('tr')).toHaveLength(2)
  })

  it('gilt nur für ein Einfügen', async () => {
    const { app, root } = await openApp('<p>|<br></p>')
    app.editor?.pasteFromClipboard('plain')
    app.editor?.paste(data())
    app.editor?.paste(data())
    expect(root.querySelectorAll('table')).toHaveLength(1)
  })
})

describe('Signatur einfügen', () => {
  it('setzt sie ans Ende und ersetzt eine vorhandene', async () => {
    const { app, root } = await openApp('<p>Hallo|</p>')
    app.run('insert.signature')
    await vi.waitFor(() => expect(root.lastElementChild?.className).toBe('moz-signature'))
    app.run('insert.signature')
    await nextFrame()
    expect(root.querySelectorAll('.moz-signature')).toHaveLength(1)
    expect(root.textContent).toBe('HalloBen Muster')
  })

  it('meldet, wenn keine hinterlegt ist', async () => {
    const { app, services } = await openApp('<p>Hallo|</p>')
    vi.mocked(services.loadSignature).mockResolvedValue('')
    app.run('insert.signature')
    await vi.waitFor(() => expect(app.view.message?.text).toContain('keine Signatur'))
  })
})
