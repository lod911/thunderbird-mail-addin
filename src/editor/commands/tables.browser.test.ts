import { afterEach, describe, expect, it } from 'vitest'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import { paletteEntries } from '../ui/Palette'

afterEach(closeApp)

type Opened = Awaited<ReturnType<typeof openApp>>

const row = (...cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`
const table = (...rows: string[]) => `<table><tbody>${rows.join('')}</tbody></table>`
/** 2 × 2 Zellen, der Cursor in der ersten */
const SMALL = table(row('a|', 'b'), row('c', 'd'))

function runTyped({ app }: Opened, query: string): string {
  const [entry] = paletteEntries(app, query)
  if (!entry) throw new Error(`Kein Befehl für «${query}»`)
  app.run(entry.command.id, entry.argument)
  return entry.label
}
const texts = (opened: Opened) =>
  [...opened.root.querySelectorAll('tr')].map((line) =>
    [...line.cells].map((cell) => cell.textContent?.replaceAll('\u00a0', '').trim()),
  )
const isEnabled = ({ app }: Opened, id: string) =>
  app.commands
    .all()
    .find((command) => command.id === id)
    ?.isEnabled?.(app) ?? true
const selected = (opened: Opened) => opened.app.editor?.cells.map((cell) => cell.textContent)

describe('Tabellen über Befehle', () => {
  it('versteht «Tabelle 3x2» als 3 Spalten und 2 Zeilen; ohne Mass fragt der Befehl nach', async () => {
    const opened = await openApp('<p>oben|</p>')

    opened.app.run('table.insert')
    expect(opened.app.view.dialog).toEqual({ kind: 'table', rows: 4, cols: 3 })
    expect(opened.root.querySelector('table')).toBeNull()
    opened.app.update({ dialog: null })

    expect(runTyped(opened, 'Tabelle 3x2')).toBe('Tabelle einfügen: 3 Spalten × 2 Zeilen')

    const lines = opened.root.querySelectorAll('tr')
    expect(lines).toHaveLength(2)
    expect(lines[0]?.cells).toHaveLength(3)
  })

  it('bietet Tabellen-Befehle nur in einer Tabelle an', async () => {
    const outside = await openApp('<p>Text|</p>')
    expect(isEnabled(outside, 'table.selectAll')).toBe(false)
    expect(isEnabled(outside, 'table.saveLayout')).toBe(false)

    const inside = await openApp(SMALL)
    expect(isEnabled(inside, 'table.selectAll')).toBe(true)
    expect(isEnabled(inside, 'table.saveLayout')).toBe(true)
    // Verbinden braucht mehr als eine Zelle
    expect(isEnabled(inside, 'table.merge')).toBe(false)
  })

  it('markiert Spalte und ganze Tabelle von der Cursorzelle aus', async () => {
    const opened = await openApp(SMALL)

    opened.app.run('table.selectColumn')
    expect(selected(opened)).toEqual(['a', 'c'])

    opened.app.run('table.selectAll')
    expect(selected(opened)).toEqual(['a', 'b', 'c', 'd'])

    // Erst mit markierten Zellen gehört Shift+Leertaste der Tabelle
    expect(isEnabled(opened, 'table.selectRow')).toBe(true)
  })

  it('verbindet markierte Zellen, behält alle Texte und teilt die Zelle wieder', async () => {
    const opened = await openApp(SMALL)
    opened.app.run('table.selectAll')
    await nextFrame()
    expect(isEnabled(opened, 'table.merge')).toBe(true)

    opened.app.run('table.merge')

    const cells = opened.root.querySelectorAll('td')
    expect(cells).toHaveLength(1)
    expect(cells[0]?.colSpan).toBe(2)
    for (const text of ['a', 'b', 'c', 'd']) expect(cells[0]?.textContent).toContain(text)
    // Danach ist genau die verbundene Zelle markiert
    expect(opened.app.editor?.cells).toHaveLength(1)

    opened.app.editor?.undo()
    expect(texts(opened)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
  })

  it('teilt eine Zelle nebeneinander und untereinander', async () => {
    const side = await openApp(SMALL)
    side.app.run('table.split')
    expect(side.root.querySelectorAll('tr')[0]?.cells).toHaveLength(3)
    expect(side.root.querySelectorAll('tr')).toHaveLength(2)

    const below = await openApp(SMALL)
    below.app.run('table.splitRows')
    expect(below.root.querySelectorAll('tr')).toHaveLength(3)
    expect(texts(below).flat()).toContain('a')
  })

  it('schaltet die Kopfzeile ein und wieder aus', async () => {
    const opened = await openApp(SMALL)
    const active = () =>
      opened.app.commands
        .all()
        .find(({ id }) => id === 'table.header')
        ?.isActive?.(opened.app)
    expect(active()).toBe(false)

    opened.app.run('table.header')
    expect(opened.root.querySelectorAll('th')).toHaveLength(2)
    expect(active()).toBe(true)

    opened.app.run('table.header')
    expect(opened.root.querySelectorAll('th')).toHaveLength(0)
    expect(texts(opened)[0]).toEqual(['a', 'b'])
  })

  it('färbt die Zelle nach Farbname und nimmt die Farbe ohne Angabe wieder weg', async () => {
    const opened = await openApp(SMALL)

    expect(runTyped(opened, 'Zellfarbe gelb')).toBe('Zellfarbe: Gelb')
    const [first, second] = opened.root.querySelectorAll<HTMLElement>('td')
    expect(getComputedStyle(first as HTMLElement).backgroundColor).toBe('rgb(255, 242, 168)')
    expect(second?.style.backgroundColor).toBe('')

    opened.app.run('table.fill')
    expect(first?.style.backgroundColor).toBe('')
  })

  it('richtet die markierten Zellen senkrecht aus', async () => {
    const opened = await openApp(SMALL)
    opened.app.run('table.selectColumn')

    opened.app.run('table.valign.bottom')

    const [a, b, c] = opened.root.querySelectorAll<HTMLElement>('td')
    expect(a?.style.verticalAlign).toBe('bottom')
    expect(c?.style.verticalAlign).toBe('bottom')
    expect(b?.style.verticalAlign).toBe('')
  })

  it('macht die Tabelle fürs Handy seitlich scrollbar und wieder normal', async () => {
    const opened = await openApp(SMALL)
    const wrapper = () => opened.root.querySelector('table')?.parentElement as HTMLElement

    opened.app.run('table.mobile')
    expect(wrapper().style.overflowX).toBe('auto')
    expect(wrapper()).not.toBe(opened.root)

    opened.app.run('table.mobile')
    expect(opened.root.querySelector('table')?.parentElement).toBe(opened.root)
  })

  it('verteilt die Spalten gleich breit und gibt die Breite wieder dem Inhalt', async () => {
    const opened = await openApp(table(row('kurz|', 'ein deutlich längerer Text in dieser Zelle')))
    const widths = () =>
      [...opened.root.querySelectorAll<HTMLElement>('td')].map(
        (cell) => cell.getBoundingClientRect().width,
      )
    const [narrow, wide] = widths() as [number, number]
    expect(wide).toBeGreaterThan(narrow * 2)

    opened.app.run('table.equalWidths')
    const [left, right] = widths() as [number, number]
    expect(Math.abs(left - right)).toBeLessThan(2)

    opened.app.run('table.autoWidth')
    const [again, againWide] = widths() as [number, number]
    expect(againWide).toBeGreaterThan(again * 2)
  })

  it('versteht «Layout blau» und zeigt bei unbekanntem Layout die Auswahl', async () => {
    const opened = await openApp(SMALL)
    const before = opened.root.innerHTML

    expect(runTyped(opened, 'Layout blau')).toBe('Tabellen-Layout: blau')
    expect(opened.root.innerHTML).not.toBe(before)
    expect(opened.app.view.popover).not.toBe('layouts')

    opened.app.run('table.layout', 'gibt-es-nicht')
    expect(opened.app.view.popover).toBe('layouts')
  })
})
