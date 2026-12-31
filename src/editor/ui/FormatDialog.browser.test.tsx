import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import { EDITOR_MENU } from '../context-menu'

afterEach(closeApp)

type Opened = Awaited<ReturnType<typeof openApp>>

const dialog = (app: Opened) => app.container.querySelector<HTMLDialogElement>('dialog.format')
const field = <T extends HTMLElement = HTMLInputElement>(app: Opened, name: string) =>
  app.find<T>(`dialog.format [name="${name}"]`)
const button = (app: Opened, label: string) => {
  const found = [...app.container.querySelectorAll<HTMLButtonElement>('dialog.format button')].find(
    (entry) => entry.textContent?.trim() === label || entry.getAttribute('aria-label') === label,
  )
  if (!found) throw new Error(`Kein Knopf «${label}»`)
  return found
}
const settled = async () => {
  await nextFrame()
  await nextFrame()
}

async function open(html: string): Promise<Opened> {
  const app = await openApp(html)
  app.app.run('format.dialog')
  await settled()
  return app
}

async function choose(app: Opened, name: string, value: string): Promise<void> {
  await userEvent.selectOptions(field<HTMLSelectElement>(app, name), value)
  await settled()
}

describe('Dialog «Formatieren»', () => {
  it('lässt sich über das Befehlsmenü finden und öffnen', async () => {
    const app = await openApp('<p>[Hallo]</p>')

    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await settled()
    await userEvent.keyboard('Aufzählungszeichen')
    await settled()
    await userEvent.keyboard('{ArrowDown}')
    await settled()
    expect(app.find('.palette .entry.active').dataset.command).toBe('format.dialog')
    await userEvent.keyboard('{Enter}')
    await settled()

    expect(dialog(app)?.open).toBe(true)
    expect(app.find('dialog.format h1').textContent).toBe('Formatieren')
  })

  it('steht im Kontextmenü des Textes', () => {
    expect(EDITOR_MENU.find(({ id }) => id === 'format.dialog')?.title).toBe('Formatieren …')
  })

  it('zeigt, was an der Markierung gilt', async () => {
    const app = await open(
      '<p style="text-align: center;"><span style="font-family: Georgia, &quot;Times New Roman&quot;, serif; font-size: 14pt;"><b>[Hallo]</b></span></p>',
    )

    expect(field<HTMLSelectElement>(app, 'font').selectedOptions[0]?.textContent).toBe('Georgia')
    expect(field<HTMLSelectElement>(app, 'size').value).toBe('14pt')
    expect(field(app, 'bold').checked).toBe(true)
    expect(field(app, 'italic').checked).toBe(false)
    expect(field<HTMLSelectElement>(app, 'align').value).toBe('center')
  })

  it('zeigt den Teil «Liste» nur, wenn eine Liste markiert ist', async () => {
    const plain = await open('<p>[Hallo]</p>')
    expect(plain.container.querySelector('dialog.format .format-list')).toBeNull()

    const bullets = await open('<ul><li>[eins</li><li>zwei]</li></ul>')
    expect(bullets.find('dialog.format .format-list h2').textContent).toBe('Aufzählung')
    expect(bullets.container.querySelector('dialog.format [name="start"]')).toBeNull()

    const numbers = await open('<ol><li>[eins</li><li>zwei]</li></ol>')
    expect(numbers.find('dialog.format .format-list h2').textContent).toBe('Nummerierung')
    expect(field(numbers, 'start').value).toBe('1')
  })

  it('zeigt die Wahl sofort im Text und nimmt sie beim Abbrechen spurlos zurück', async () => {
    const app = await open('<ul><li>[eins</li><li>zwei]</li></ul>')
    const before = app.root.innerHTML

    await userEvent.click(button(app, 'Pfeil'))
    await settled()
    expect(app.find<HTMLElement>('.editing-area ul').style.listStyleType).toBe('"→ "')

    await userEvent.click(button(app, 'Abbrechen'))
    await settled()
    expect(dialog(app)).toBeNull()
    expect(app.root.innerHTML).toBe(before)
    expect(app.app.editor?.history.canUndo).toBe(false)
  })

  it('übernimmt mit OK alles in einem Schritt', async () => {
    const app = await open('<ul><li>[eins</li><li>zwei]</li></ul>')
    const before = app.root.innerHTML

    await userEvent.click(button(app, 'Quadrat'))
    await userEvent.click(field(app, 'bold'))
    await choose(app, 'size', '14pt')
    await userEvent.click(button(app, 'OK'))
    await settled()

    expect(dialog(app)).toBeNull()
    expect(app.find<HTMLElement>('.editing-area ul').style.listStyleType).toBe('square')
    const first = app.find<HTMLElement>('.editing-area li')
    expect(first.querySelector('strong, b')?.textContent).toBe('eins')
    expect(first.querySelector<HTMLElement>('[style*="font-size"]')?.style.fontSize).toBe('14pt')
    app.app.editor?.undo()
    expect(app.root.innerHTML).toBe(before)
  })

  it('nimmt ein eigenes Aufzählungszeichen an', async () => {
    const app = await open('<ul><li>[eins]</li></ul>')

    await userEvent.fill(field(app, 'ownMarker'), '»')
    await settled()
    await userEvent.click(button(app, 'OK'))
    await settled()

    expect(app.find<HTMLElement>('.editing-area ul').style.listStyleType).toBe('"» "')
  })

  it('wählt Nummerierung und erste Nummer', async () => {
    const app = await open('<ol><li>[eins</li><li>zwei]</li></ol>')

    await choose(app, 'numbering', 'upper-roman')
    await userEvent.fill(field(app, 'start'), '4')
    await settled()
    await userEvent.click(button(app, 'OK'))
    await settled()

    const list = app.find<HTMLOListElement>('.editing-area ol')
    expect(list.style.listStyleType).toBe('upper-roman')
    expect(list.start).toBe(4)
  })

  it('ändert den Absatz: Ausrichtung, Zeilenabstand, Abstand und Einzug', async () => {
    const app = await open('<p>[Hallo]</p><p>Welt</p>')

    await choose(app, 'align', 'right')
    await choose(app, 'lineHeight', '1.5')
    await choose(app, 'paragraphSpacing', '16px')
    await userEvent.fill(field(app, 'indent'), '40')
    await settled()
    await userEvent.click(button(app, 'OK'))
    await settled()

    const [first, second] = app.root.querySelectorAll<HTMLElement>('p')
    expect(first?.style.textAlign).toBe('right')
    expect(first?.style.lineHeight).toBe('1.5')
    expect(first?.style.marginBottom).toBe('16px')
    expect(first?.style.marginLeft).toBe('40px')
    expect(second?.getAttribute('style')).toBeNull()
  })

  it('setzt Farbe und Hervorhebung und nimmt sie mit «Standard» wieder weg', async () => {
    const app = await open('<p>[Hallo]</p>')
    await userEvent.click(button(app, 'Schriftfarbe Rot'))
    await userEvent.click(button(app, 'Hervorhebung Gelb'))
    await userEvent.click(button(app, 'OK'))
    await settled()
    const colored = app.find<HTMLElement>('.editing-area [style*="color"]')
    expect(getComputedStyle(colored).color).toBe('rgb(207, 34, 46)')
    expect(app.root.querySelector<HTMLElement>('[style*="background"]')).not.toBeNull()

    app.app.run('format.dialog')
    await settled()
    expect(button(app, 'Schriftfarbe Rot').classList.contains('active')).toBe(true)
    await userEvent.click(button(app, 'Schriftfarbe Standard'))
    await userEvent.click(button(app, 'Hervorhebung Keine'))
    await userEvent.click(button(app, 'OK'))
    await settled()

    expect(app.root.innerHTML).toBe('<p>Hallo</p>')
  })

  it('gilt ohne Markierung für den Text, der als Nächstes getippt wird', async () => {
    const app = await open('<p>Hallo |</p>')
    expect(app.find('dialog.format .hint').textContent).toContain('als Nächstes')

    await userEvent.click(field(app, 'italic'))
    await userEvent.click(button(app, 'OK'))
    await settled()
    await userEvent.keyboard('neu')

    expect(app.root.querySelector('em, i')?.textContent).toBe('neu')
  })

  it('schliesst mit Esc, ohne den Text zu ändern und ohne das Fenster zu schliessen', async () => {
    const app = await open('<p>[Hallo]</p>')

    await userEvent.click(field(app, 'underline'))
    await settled()
    expect(app.root.querySelector('u')).not.toBeNull()
    await userEvent.keyboard('{Escape}')
    await settled()

    expect(dialog(app)).toBeNull()
    expect(app.root.innerHTML).toBe('<p>Hallo</p>')
    expect(app.services.closeWindow).not.toHaveBeenCalled()
  })
})
