import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'
import { insertFindTable } from './insert'

afterEach(closeApp)

const TABLE =
  '<p>Mir würden diese Zeiten passen:</p>' +
  '<table style="border-collapse:collapse"><tr><th style="border:1px solid #8c959f;padding:3px 9px">Datum</th></tr>' +
  '<tr><td style="border:1px solid #8c959f;padding:3px 9px">Di., 12.01.2027</td></tr></table>'

const withFindTime = (answer: boolean) => {
  const findTime = vi.fn(async () => answer)
  return { services: { ...fakeServices(), findTime }, findTime }
}

describe('Befehl «Zeit finden» im Editor (K8.9)', () => {
  it('bittet Linus-Kalender um «Zeit finden»', async () => {
    const { services, findTime } = withFindTime(true)
    const { app } = await openApp('<p>Hallo|</p>', { services })

    expect(app.run('insert.findTime')).toBe(true)

    await vi.waitFor(() => expect(findTime).toHaveBeenCalledTimes(1))
    expect(app.view.message).toBeNull()
  })

  it('sagt, wenn Linus-Kalender nicht antwortet', async () => {
    const { services } = withFindTime(false)
    const { app } = await openApp('<p>Hallo|</p>', { services })

    app.run('insert.findTime')

    await vi.waitFor(() => expect(app.view.message?.isError).toBe(true))
    expect(app.view.message?.text).toContain('Linus-Kalender')
  })

  it('steht nicht bereit, wo es keine Mail gibt (Signatur)', async () => {
    const { app, container } = await openApp('<p>|<br></p>')

    expect(app.run('insert.findTime')).toBe(false)
    app.update({ popover: 'insert' })
    await nextFrame()
    expect(container.querySelector('.menu-item[data-command="block.quote"]')).not.toBeNull()
    expect(container.querySelector('.menu-item[data-command="insert.findTime"]')).toBeNull()
  })

  it('steht im Menü «Einfügen» der Symbolleiste', async () => {
    const { services, findTime } = withFindTime(true)
    const { app, find } = await openApp('<p>Hallo|</p>', { services })
    app.update({ popover: 'insert' })
    await nextFrame()

    const entry = find<HTMLButtonElement>('.menu-item[data-command="insert.findTime"]')
    expect(entry.textContent).toContain('Zeit finden: Termine vorschlagen …')
    entry.click()

    await vi.waitFor(() => expect(findTime).toHaveBeenCalledTimes(1))
  })
})

describe('Tabelle aus «Zeit finden» an der Schreibmarke (K8.9)', () => {
  it('fügt Satz und Tabelle nach dem Absatz ein und behält die Rahmen', async () => {
    const { app, root } = await openApp('<p>Hallo|</p><p>Gruss</p>')

    expect(insertFindTable(app, TABLE)).toBe(true)

    expect([...root.children].map(({ tagName }) => tagName).slice(0, 3)).toEqual([
      'P',
      'P',
      'TABLE',
    ])
    expect(root.children[1]?.textContent).toBe('Mir würden diese Zeiten passen:')
    expect(root.lastElementChild?.textContent).toBe('Gruss')
    const cell = root.querySelector('td') as HTMLElement
    expect(cell.textContent).toBe('Di., 12.01.2027')
    expect(cell.style.borderTopStyle).toBe('solid')
  })

  it('ist ein Schritt für «Rückgängig»', async () => {
    const { app, root } = await openApp('<p>Hallo|</p>')

    insertFindTable(app, TABLE)
    app.editor?.undo()

    expect(root.innerHTML).toBe('<p>Hallo</p>')
  })

  it('lässt weg, was in einer Mail nichts verloren hat', async () => {
    const { app, root } = await openApp('<p>|<br></p>')

    insertFindTable(app, `<script>alert(1)</script>${TABLE}<img src="https://example.com/x.png">`)

    expect(root.querySelector('script, img')).toBeNull()
    expect(root.querySelector('table')).not.toBeNull()
  })

  it('meldet, wenn nichts einzufügen bleibt', async () => {
    const { app, root } = await openApp('<p>Hallo|</p>')

    expect(insertFindTable(app, '<script>alert(1)</script>')).toBe(false)
    expect(root.innerHTML).toBe('<p>Hallo</p>')
  })
})

describe('Tabelle aus «Zeit finden»: Stelle im Text (K8.9)', () => {
  const shape = (root: HTMLElement) =>
    [...root.children].map((child) => `${child.tagName}:${child.textContent}`)

  it('teilt den Absatz, wenn die Schreibmarke mitten im Text steht', async () => {
    const { app, root } = await openApp('<p>Hal|lo</p>')

    insertFindTable(app, '<p>Satz</p><table><tr><td>A</td></tr></table>')

    expect(shape(root)).toEqual(['P:Hal', 'P:Satz', 'TABLE:A', 'P:lo'])
  })

  it('füllt einen leeren Absatz, statt einen weiteren anzulegen', async () => {
    const { app, root } = await openApp('<p>Hallo</p><p>|<br></p>')

    insertFindTable(app, '<p>Satz</p><table><tr><td>A</td></tr></table>')

    expect(shape(root).slice(0, 3)).toEqual(['P:Hallo', 'P:Satz', 'TABLE:A'])
  })

  it('ersetzt die Markierung', async () => {
    const { app, root } = await openApp('<p>a[xy]</p>')

    insertFindTable(app, '<p>Satz</p><table><tr><td>A</td></tr></table>')

    expect(shape(root).slice(0, 3)).toEqual(['P:a', 'P:Satz', 'TABLE:A'])
  })
})
