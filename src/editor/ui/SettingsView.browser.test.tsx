import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import { DEFAULT_SETTINGS, exportSettings } from '../../core/settings/settings'

afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
})

async function open() {
  const opened = await openApp()
  opened.app.run('view.settings')
  await nextFrame()
  const panel = () => opened.find('.settings')
  const field = <T extends HTMLElement = HTMLSelectElement>(label: string) => {
    const row = [...panel().querySelectorAll('label')].find((entry) =>
      entry.textContent?.startsWith(label),
    )
    const control = row?.querySelector<T>('input, select')
    if (!control) throw new Error(`Kein Feld «${label}»`)
    return control
  }
  const button = (label: string) =>
    [...panel().querySelectorAll('button')].find(
      (entry) => entry.textContent?.trim() === label,
    ) as HTMLButtonElement
  const status = () => panel().querySelector('[role="status"]')?.textContent
  return { ...opened, panel, field, button, status }
}

describe('Einstellungen des Editors', () => {
  it('speichert eine Auswahl sofort, Zahlen als Zahl', async () => {
    const { app, services, field } = await open()

    await userEvent.selectOptions(field('Abstand nach einem Absatz'), '14')
    await userEvent.selectOptions(field('Schriftart'), 'Georgia')

    expect(app.settings.paragraphSpacing).toBe(14)
    expect(app.settings.font).toBe('Georgia')
    expect(services.saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ paragraphSpacing: 14, font: 'Georgia' }),
    )
  })

  it('übernimmt eingefügte Einstellungen von einem anderen Computer', async () => {
    const { app, field, button, status } = await open()
    const other = exportSettings({ ...DEFAULT_SETTINGS, font: 'Verdana', sendCheck: 'off' })
    const pasted = field<HTMLInputElement>('Oder kopierten Text einfügen')

    // `fill` statt Tippen: Geschweifte Klammern sind für die Tastatur Sonderzeichen
    await userEvent.fill(pasted, other)
    await userEvent.click(button('Einstellungen übernehmen'))
    await nextFrame()

    expect(app.settings.font).toBe('Verdana')
    expect(app.settings.sendCheck).toBe('off')
    expect(field('Schriftart').value).toBe('Verdana')
    expect(status()).toBe('Einstellungen übernommen.')
    // Das Feld ist wieder leer, der Knopf weg
    expect(pasted.value).toBe('')
    expect(button('Einstellungen übernehmen')).toBeUndefined()
  })

  it('lehnt Text ab, der keine Einstellungen enthält, und ändert nichts', async () => {
    const { app, services, field, button, status } = await open()
    // Das Öffnen des Dialogs merkt sich den Befehl; hier zählt nur, was danach geschieht
    const before = app.settings
    vi.mocked(services.saveSettings).mockClear()

    await userEvent.fill(field<HTMLInputElement>('Oder kopierten Text einfügen'), 'nur Text')
    await userEvent.click(button('Einstellungen übernehmen'))
    await nextFrame()

    expect(status()).toBe('Das ist keine Einstellungs-Datei des Linus-Editors.')
    expect(app.settings).toEqual(before)
    expect(services.saveSettings).not.toHaveBeenCalled()
  })

  it('kopiert die Einstellungen so, dass sie sich wieder einlesen lassen', async () => {
    const { app, button, status } = await open()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()

    await userEvent.click(button('Kopieren'))
    await vi.waitFor(() => expect(status()).toBe('In die Zwischenablage kopiert.'))

    expect(writeText).toHaveBeenCalledWith(exportSettings(app.settings))
  })
})
