import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'

afterEach(closeApp)

type Opened = Awaited<ReturnType<typeof openApp>>

async function openPicker(html: string, popover: string) {
  const opened = await openApp(html)
  opened.app.update({ popover })
  await nextFrame()
  return opened
}
const hex = ({ find }: Opened) => find<HTMLInputElement>('.hex')
const field = ({ find }: Opened) => find<HTMLInputElement>('.custom-color input[type="color"]')
const active = ({ container }: Opened) =>
  [...container.querySelectorAll('.swatch.active')].map((swatch) => swatch.getAttribute('title'))

describe('Farbauswahl beim Rahmen', () => {
  const html = '<table><tbody><tr><td>|a</td></tr></tbody></table>'

  it('zeigt die gewählte Farbe in Palette, Farbfeld und Hex-Wert', async () => {
    const opened = await openPicker(html, 'borders')
    expect(hex(opened).value).toBe(opened.app.borderLine.color)

    await userEvent.click(opened.find('.swatch[title="Rot"]'))
    await nextFrame()
    expect(opened.app.borderLine.color).toBe('#cf222e')
    expect(active(opened)).toContain('Rot')
    expect([hex(opened).value, field(opened).value]).toEqual(['#cf222e', '#cf222e'])
    expect(opened.app.view.popover).toBe('borders')
  })

  it('übernimmt einen Hex-Wert ohne weiteren Knopf', async () => {
    const opened = await openPicker(html, 'borders')
    await userEvent.fill(hex(opened), '1f5fa8')
    await nextFrame()
    expect(opened.app.borderLine.color).toBe('#1f5fa8')
    expect(field(opened).value).toBe('#1f5fa8')
    expect(active(opened)).toContain('Blau')
    expect(opened.container.textContent).not.toContain('Verwenden')
  })

  it('verwirft eine unvollständige Eingabe', async () => {
    const opened = await openPicker(html, 'borders')
    const before = opened.app.borderLine.color
    await userEvent.fill(hex(opened), '#12')
    expect(hex(opened).getAttribute('aria-invalid')).toBe('true')
    hex(opened).blur()
    await nextFrame()
    expect(opened.app.borderLine.color).toBe(before)
    expect(hex(opened).value).toBe(before)
  })
})

describe('Farbauswahl beim Text', () => {
  it('zeigt die Farbe an der Cursorstelle', async () => {
    const opened = await openPicker('<p><span style="color: #1a7f37">[a]</span></p>', 'text.color')
    expect(hex(opened).value).toBe('#1a7f37')
    expect(active(opened)).toContain('Grün')
  })

  it('färbt beim Tippen sofort und schliesst mit Enter, als ein einziger Schritt', async () => {
    const opened = await openPicker('<p>[abc]</p>', 'text.color')
    const { app, root } = opened
    await userEvent.click(hex(opened))
    await userEvent.keyboard('#8250df')
    await nextFrame()
    expect(root.querySelector('span')?.style.color).toBe('rgb(130, 80, 223)')
    expect(app.view.popover).toBe('text.color')

    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(app.view.popover).toBeNull()
    expect(root.querySelectorAll('p')).toHaveLength(1)
    app.editor?.undo()
    expect(root.querySelector('span')).toBeNull()
  })
})
