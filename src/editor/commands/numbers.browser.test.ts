import { afterEach, describe, expect, it } from 'vitest'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import { makeBulletproof } from '../../core/content/bulletproof'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'

afterEach(closeApp)

const row = (...cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`
const table = (...rows: string[]) =>
  `<table><tbody><tr><th>Artikel</th><th>Preis</th></tr>${rows.join('')}</tbody></table>`
const text = (cell: Element) => cell.textContent?.replaceAll('\u00a0', ' ')

describe('In der aktuellen Zelle rechnen', () => {
  it('schreibt das Ergebnis der Zellen darüber und rechnet weiter mit', async () => {
    const { app, cell, root } = await openApp(
      table(row('a', '1.50'), row('b', '2.50'), row('', '|<br>')),
    )
    app.run('calcHere.sum')
    expect(cell(7).textContent).toBe('4.00')
    expect(root.querySelectorAll('tr')).toHaveLength(4)

    app.editor?.undo()
    expect(cell(7).textContent).toBe('')
  })

  it('zählt andere Ergebnisse in der Spalte nicht mit', async () => {
    const { app, cell, root } = await openApp(
      table(row('a', '10'), row('b', '20'), row('', '|<br>'), row('', '<br>')),
    )
    app.run('calcHere.sum')
    getSelection()?.collapse(cell(9), 0)
    app.editor?.notify()
    app.run('calcHere.average')
    expect([cell(7), cell(9)].map(text)).toEqual(['30', '15'])
    expect(root.querySelectorAll('tr')).toHaveLength(5)
  })

  it('meldet, wenn darüber keine Zahlen stehen', async () => {
    const { app, cell } = await openApp(table(row('a', '1'), row('|b', '2')))
    app.run('calcHere.sum')
    expect(cell(4).textContent).toBe('b')
    expect(app.view.message?.text).toContain('keine Zahlen')
  })
})

describe('Zahlenformate', () => {
  it.each([
    ['integer', '1234.5', "1'235"],
    ['decimal', '1234.5', "1'234.50"],
    ['general', "CHF 1'234.50", '1234.50'],
    ['chf', '1234.5', "CHF 1'234.50"],
    ['eur', 'CHF 5', '€ 5.00'],
    ['percent', '0.125', '12.5 %'],
    ['percentSign', '12.5', '12.5 %'],
    ['moreDecimals', '12.5 %', '12.50 %'],
    ['fewerDecimals', '12.55', '12.6'],
    ['integer', '-1234.4 kg', "-1'234 kg"],
    ['decimal', '1.005', '1.01'],
    ['date', '1. März 2026', '01.03.2026'],
    ['dateLong', '19.12.2026', '19. Dezember 2026'],
  ])('%s: %s → %s', async (id, before, after) => {
    const { app, cell } = await openApp(table(row('a', `|${before}`)))
    app.run(`number.${id}`)
    expect(text(cell(3))).toBe(after)
  })

  it('verliert beim Runden keine Stellen, solange der Editor offen ist', async () => {
    const { app, cell, root } = await openApp(table(row('a', '|3.456')))
    app.run('number.integer')
    expect(text(cell(3))).toBe('3')
    app.run('number.decimal')
    expect(text(cell(3))).toBe('3.46')
    expect(makeBulletproof(root.innerHTML, DEFAULT_SETTINGS)).not.toMatch(/data-(value|format)/)
  })

  it('behält das Format einer Ergebniszelle beim Neurechnen', async () => {
    const { app, cell } = await openApp(table(row('a', '10'), row('b', '20.5'), row('', '|<br>')))
    app.run('calcHere.sum')
    app.run('number.chf')
    expect(text(cell(7))).toBe('CHF 30.50')

    getSelection()?.selectAllChildren(cell(3))
    app.editor?.notify()
    app.editor?.pastePlainText('1000')
    expect(text(cell(7))).toBe("CHF 1'020.50")
  })

  it('bietet Formate nur an, wo sie passen', async () => {
    const { app, container } = await openApp(table(row('|Text', '1')))
    app.update({ popover: 'number-format' })
    await nextFrame()
    const items = container.querySelectorAll<HTMLButtonElement>('[data-command^="number."]')
    expect(items).toHaveLength(11)
    expect([...items].every((item) => item.disabled)).toBe(true)
  })
})
