import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'

afterEach(closeApp)

type Opened = Awaited<ReturnType<typeof openApp>>

async function openPicker(html: string): Promise<Opened> {
  const opened = await openApp(html)
  opened.app.run('insert.emoji')
  await nextFrame()
  return opened
}
const picker = (opened: Opened) => opened.container.querySelector('.emoji-picker')
const shown = (opened: Opened) =>
  [...opened.container.querySelectorAll('.emoji-picker .emojis button')].map(
    (button) => button.textContent,
  )

describe('Emoji-Auswahl', () => {
  it('öffnet mit dem Fokus im Suchfeld und zeigt die Gruppen', async () => {
    const opened = await openPicker('<p>Hallo |</p>')

    expect(document.activeElement).toBe(opened.find('.emoji-picker input[type="search"]'))
    expect(opened.container.querySelectorAll('.emoji-picker .menu-title').length).toBeGreaterThan(1)
    // Noch nie eines gewählt: kein «Zuletzt verwendet»
    expect(opened.find('.emoji-picker .menu-title').textContent).not.toBe('Zuletzt verwendet')
  })

  it('sucht nach Wörtern; Enter setzt den ersten Treffer an die Schreibmarke', async () => {
    const opened = await openPicker('<p>Gut gemacht|</p>')

    await userEvent.keyboard('daumen')
    await nextFrame()
    expect(shown(opened).slice(0, 2)).toEqual(['👍', '👎'])
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(opened.root.textContent).toBe('Gut gemacht👍')
    expect(picker(opened)).toBeNull()
    // Der Text hat wieder den Fokus: Weiterschreiben geht ohne Klick
    await userEvent.keyboard('!')
    expect(opened.root.textContent).toBe('Gut gemacht👍!')
  })

  it('setzt ein angeklicktes Emoji ein, in einem Schritt', async () => {
    const opened = await openPicker('<p>a|b</p>')
    const button = [...opened.container.querySelectorAll<HTMLElement>('.emojis button')].find(
      (entry) => entry.textContent === '🙏',
    ) as HTMLElement

    await userEvent.click(button)
    await nextFrame()

    expect(opened.root.textContent).toBe('a🙏b')
    opened.app.editor?.undo()
    expect(opened.root.textContent).toBe('ab')
  })

  it('merkt sich die gewählten Emojis und zeigt sie beim nächsten Mal zuoberst', async () => {
    const opened = await openPicker('<p>|<br></p>')
    await userEvent.keyboard('applaus{Enter}')
    await nextFrame()
    expect(opened.app.settings.recentEmojis).toEqual(['👏'])
    expect(opened.services.saveSettings).toHaveBeenCalled()

    opened.app.run('insert.emoji')
    await nextFrame()

    expect(opened.find('.emoji-picker .menu-title').textContent).toBe('Zuletzt verwendet')
    expect(shown(opened)[0]).toBe('👏')
  })

  it('sagt, wenn die Suche nichts findet, und setzt mit Enter nichts ein', async () => {
    const opened = await openPicker('<p>Text|</p>')

    await userEvent.keyboard('gibtesnichtxyz')
    await nextFrame()
    expect(opened.find('.emoji-picker .empty').textContent).toBe('Nichts gefunden.')
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(opened.root.textContent).toBe('Text')
    expect(picker(opened)).not.toBeNull()
  })
})
