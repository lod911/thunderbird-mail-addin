import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'
import type { SiblingField, SiblingSettings } from '../../core/settings/siblings'

afterEach(closeApp)

const CALENDAR = 'calendar-addin@lod911'

const WEEKS: SiblingField = { key: 'weeks', kind: 'check', label: 'Kalenderwochen', value: false }
const START: SiblingField = {
  key: 'weekStart',
  kind: 'select',
  label: 'Woche beginnt am',
  hint: 'Gilt für alle Ansichten',
  value: 'monday',
  options: [
    { value: 'monday', label: 'Montag' },
    { value: 'sunday', label: 'Sonntag' },
  ],
}
const TODAY: SiblingField = { key: 'today', kind: 'color', label: 'Farbe für heute', value: '' }
const LOCKED: SiblingField = {
  key: 'locked',
  kind: 'check',
  label: 'Gesperrt',
  value: true,
  disabled: true,
}

const calendar = (...fields: SiblingField[]): SiblingSettings => ({
  id: CALENDAR,
  name: 'Linus-Kalender',
  sections: [{ id: 'view', title: 'Ansicht', fields }],
})

async function open(groups: SiblingSettings[], answer: SiblingSettings | null = null) {
  const siblingSettings = {
    load: vi.fn(async () => groups),
    set: vi.fn(async (_id: string, _key: string, _value: string | boolean) => answer),
  }
  const opened = await openApp(undefined, { services: { ...fakeServices(), siblingSettings } })
  opened.app.run('view.settings')
  await nextFrame()
  await nextFrame()
  const labels = () => [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
  const panel = () => document.querySelector('[role="tabpanel"]') as HTMLElement
  const show = async (label: string) => {
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      ({ textContent }) => textContent === label,
    )
    if (!tab) throw new Error(`Keine Lasche «${label}»`)
    await userEvent.click(tab)
    await nextFrame()
  }
  const field = <T extends HTMLElement = HTMLInputElement>(label: string) => {
    const row = [...panel().querySelectorAll('label')].find((entry) =>
      entry.textContent?.startsWith(label),
    )
    const control = row?.querySelector<T>('input, select')
    if (!control) throw new Error(`Kein Feld «${label}»`)
    return control
  }
  return { ...opened, siblingSettings, labels, panel, show, field }
}

describe('Einstellungen der anderen Linus-Add-ins im Dialog des Editors', () => {
  it('zeigt jedes Add-in, das antwortet, als eigene Lasche nach den eigenen Einstellungen', async () => {
    const { labels, panel, show, field } = await open([calendar(WEEKS, START, LOCKED)])

    expect(labels()).toEqual([
      'Linus-Editor',
      'Linus-Kalender',
      'Change-Log',
      '3rd-Party Libraries',
      'Über',
    ])
    // Zuerst stehen die eigenen Einstellungen da
    expect(panel().querySelector('.settings h2')?.textContent).toBe('Arbeitsweise')

    await show('Linus-Kalender')

    expect([...panel().querySelectorAll('h2')].map((title) => title.textContent)).toEqual([
      'Ansicht',
    ])
    expect(field('Kalenderwochen').checked).toBe(false)
    expect(field<HTMLSelectElement>('Woche beginnt am').value).toBe('monday')
    expect(panel().querySelector('.hint')?.textContent).toBe('Gilt für alle Ansichten')
    expect(field('Gesperrt').disabled).toBe(true)
  })

  it('heisst ohne andere Add-ins weiter «Allgemein»', async () => {
    const { labels } = await open([])
    expect(labels()).toEqual(['Allgemein', 'Change-Log', '3rd-Party Libraries', 'Über'])
  })

  it('ändert einen Haken beim anderen Add-in und zeigt dessen neuen Stand', async () => {
    // Der Haken lässt beim Kalender ein weiteres Feld erscheinen
    const after = calendar({ ...WEEKS, value: true }, START)
    const { siblingSettings, show, field, services } = await open([calendar(WEEKS)], after)
    await show('Linus-Kalender')

    await userEvent.click(field('Kalenderwochen'))
    await nextFrame()

    expect(siblingSettings.set.mock.calls).toEqual([[CALENDAR, 'weeks', true]])
    expect(field('Kalenderwochen').checked).toBe(true)
    expect(field<HTMLSelectElement>('Woche beginnt am').value).toBe('monday')
    // Die eigenen Einstellungen bleiben unberührt
    expect(services.saveSettings).not.toHaveBeenCalled()
  })

  it('ändert eine Auswahl', async () => {
    const after = calendar({ ...START, value: 'sunday' } as SiblingField)
    const { siblingSettings, show, field } = await open([calendar(START)], after)
    await show('Linus-Kalender')

    await userEvent.selectOptions(field<HTMLSelectElement>('Woche beginnt am'), 'sunday')
    await nextFrame()

    expect(siblingSettings.set.mock.calls).toEqual([[CALENDAR, 'weekStart', 'sunday']])
    expect(field<HTMLSelectElement>('Woche beginnt am').value).toBe('sunday')
  })

  it('setzt eine Farbe und stellt mit «Vorgabe» die Vorgabe wieder her', async () => {
    const colored = calendar({ ...TODAY, value: '#ff8800' })
    const { siblingSettings, show, field, panel } = await open([colored], calendar(TODAY))
    await show('Linus-Kalender')
    expect(field('Farbe für heute').value).toBe('#ff8800')

    const reset = [...panel().querySelectorAll('button')].find(
      (button) => button.textContent === 'Vorgabe',
    ) as HTMLButtonElement
    await userEvent.click(reset)
    await nextFrame()

    expect(siblingSettings.set.mock.calls).toEqual([[CALENDAR, 'today', '']])
    // Mit der Vorgabe gibt es nichts mehr zurückzustellen
    expect([...panel().querySelectorAll('button')].map((button) => button.textContent)).toEqual([])
  })

  it('räumt die Lasche weg, wenn das Add-in nicht mehr antwortet', async () => {
    const { siblingSettings, labels, panel, show, field } = await open([calendar(WEEKS)], null)
    await show('Linus-Kalender')
    siblingSettings.load.mockResolvedValue([])

    await userEvent.click(field('Kalenderwochen'))
    await vi.waitFor(() => expect(labels()).not.toContain('Linus-Kalender'))

    expect(labels()[0]).toBe('Allgemein')
    expect(panel().querySelector('.settings h2')?.textContent).toBe('Arbeitsweise')
  })
})
