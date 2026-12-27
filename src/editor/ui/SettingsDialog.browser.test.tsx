import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import pkg from '../../../package.json'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'
import { DEFAULT_SETTINGS, exportSettings } from '../../core/settings/settings'
import type { SiblingField, SiblingSettings } from '../../core/settings/siblings'
import type { LinusAbout } from '../../linus-common/about'

afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
  localStorage.clear()
})

const CALENDAR = 'calendar-addin@lod911'
const OWN_TABS = [
  'Arbeitsweise',
  'Text',
  'Antworten und Senden',
  'Bilder und Sicherung',
  'Übertragen',
  'Über',
]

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
  addonId: CALENDAR,
  name: 'Linus-Kalender',
  sections: [{ id: 'view', title: 'Ansicht', fields }],
})

interface Options {
  version?: string
  published?: () => Promise<unknown>
  groups?: SiblingSettings[]
  answer?: SiblingSettings | null
  /** Was die anderen Add-ins unter «Über» von sich sagen, je Kennung */
  abouts?: Record<string, LinusAbout>
}

async function open({
  version = '2.0.0',
  published,
  groups = [],
  answer = null,
  abouts = {},
}: Options = {}) {
  // Breit genug für Seitenleiste und Inhalt nebeneinander; schmaler stehen sie übereinander
  await page.viewport(1100, 760)
  const siblingSettings = {
    load: vi.fn(async () => groups),
    set: vi.fn(async (_id: string, _key: string, _value: string | boolean) => answer),
    about: vi.fn(async (id: string) => abouts[id] ?? null),
  }
  const services = {
    ...fakeServices(),
    loadPublishedChangelog: vi.fn(published ?? (async () => [])),
    siblingSettings,
  }
  const opened = await openApp(undefined, { version, services })
  opened.app.run('view.settings')
  // Der Dialog wird erst beim Öffnen nachgeladen
  await vi.waitFor(() => expect(document.querySelector('.setd')).not.toBeNull())
  await nextFrame()
  await nextFrame()
  const dialog = () => document.querySelector('.setd') as HTMLElement
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => [
    ...(dialog()?.querySelectorAll<T>(selector) ?? []),
  ]
  const tabs = () => all('.setn [role="tab"]').map((tab) => tab.textContent)
  const groupNames = () => all('button.grp').map((group) => group.textContent)
  const panel = () => dialog().querySelector('[role="tabpanel"]') as HTMLElement
  const show = async (label: string) => {
    const tab = all('[role="tab"]').find(({ textContent }) => textContent === label)
    if (!tab) throw new Error(`Kein Abschnitt «${label}»`)
    await userEvent.click(tab)
    await nextFrame()
    await nextFrame()
  }
  /** «Über» der eigenen Gruppe, darin einer der drei Tabs; ohne Angabe «Change-Log» */
  const showAbout = async (inner = 'Change-Log') => {
    await show('Über')
    await vi.waitFor(() => expect(all('.abt [role="tab"]')).toHaveLength(3))
    const tab = all('.abt [role="tab"]').find(({ textContent }) => textContent === inner)
    if (!tab) throw new Error(`Kein Tab «${inner}»`)
    await userEvent.click(tab)
    await nextFrame()
  }
  /** Das Feld zu einer Beschriftung: im Label selbst oder über `for` daneben */
  const field = <T extends HTMLElement = HTMLInputElement>(label: string) => {
    const row = [...panel().querySelectorAll('label')].find((entry) =>
      entry.textContent?.startsWith(label),
    )
    const control =
      row?.querySelector<T>('input, select') ??
      (row?.htmlFor ? (document.getElementById(row.htmlFor) as T | null) : null)
    if (!control) throw new Error(`Kein Feld «${label}»`)
    return control
  }
  const button = (label: string) =>
    [...panel().querySelectorAll('button')].find(
      (entry) => entry.textContent?.trim() === label,
    ) as HTMLButtonElement
  const status = () => panel().querySelector('[role="status"]')?.textContent
  return {
    ...opened,
    services,
    siblingSettings,
    dialog,
    tabs,
    groupNames,
    panel,
    show,
    showAbout,
    field,
    button,
    status,
  }
}

describe('Dialog «Einstellungen» des Editors: der gemeinsame der Linus-Add-ins', () => {
  it('zeigt die eigenen Abschnitte links in der Seitenleiste und fragt noch nichts im Netz ab', async () => {
    const { services, dialog, tabs, groupNames, panel } = await open()

    expect(groupNames()).toEqual(['Linus-Editor'])
    expect(tabs()).toEqual(OWN_TABS)
    expect(dialog().querySelector('[aria-selected="true"]')?.textContent).toBe('Arbeitsweise')
    expect(panel().querySelector('label')?.textContent).toContain('Mails schreiben')
    expect(services.loadPublishedChangelog).not.toHaveBeenCalled()
    // Seitenleiste links, Inhalt rechts daneben
    const nav = dialog().querySelector('.setn') as HTMLElement
    expect(nav.getBoundingClientRect().right).toBeLessThanOrEqual(
      panel().getBoundingClientRect().left + 1,
    )
  })

  it('speichert eine Auswahl sofort, Zahlen als Zahl', async () => {
    const { app, services, show, field } = await open()
    await show('Text')

    await userEvent.selectOptions(field<HTMLSelectElement>('Abstand nach einem Absatz'), '14')
    await userEvent.selectOptions(field<HTMLSelectElement>('Schriftart'), 'Georgia')

    expect(app.settings.paragraphSpacing).toBe(14)
    expect(app.settings.font).toBe('Georgia')
    expect(services.saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ paragraphSpacing: 14, font: 'Georgia' }),
    )
  })

  it('schliesst mit Escape; der Cursor steht danach wieder im Text', async () => {
    const { app, dialog } = await open()

    await userEvent.keyboard('{Escape}')
    await nextFrame()
    await nextFrame()

    expect(dialog()).toBeNull()
    expect(app.view.dialog).toBeNull()
    expect(document.activeElement?.closest('[contenteditable]')).not.toBeNull()
  })
})

describe('Abschnitt «Übertragen»', () => {
  it('übernimmt eingefügte Einstellungen von einem anderen Computer', async () => {
    const { app, show, field, button, status } = await open()
    await show('Übertragen')
    const other = exportSettings({ ...DEFAULT_SETTINGS, font: 'Verdana', sendCheck: 'off' })
    const pasted = field('Oder kopierten Text einfügen')

    // `fill` statt Tippen: Geschweifte Klammern sind für die Tastatur Sonderzeichen
    await userEvent.fill(pasted, other)
    await userEvent.click(button('Einstellungen übernehmen'))
    await nextFrame()

    expect(app.settings.font).toBe('Verdana')
    expect(app.settings.sendCheck).toBe('off')
    expect(status()).toBe('Einstellungen übernommen.')
    // Das Feld ist wieder leer, der Knopf weg
    expect(pasted.value).toBe('')
    expect(button('Einstellungen übernehmen')).toBeUndefined()
    await show('Text')
    expect(field<HTMLSelectElement>('Schriftart').value).toBe('Verdana')
  })

  it('lehnt Text ab, der keine Einstellungen enthält, und ändert nichts', async () => {
    const { app, services, show, field, button, status } = await open()
    await show('Übertragen')
    // Das Öffnen des Dialogs merkt sich den Befehl; hier zählt nur, was danach geschieht
    const before = app.settings
    vi.mocked(services.saveSettings).mockClear()

    await userEvent.fill(field('Oder kopierten Text einfügen'), 'nur Text')
    await userEvent.click(button('Einstellungen übernehmen'))
    await nextFrame()

    expect(status()).toBe('Das ist keine Einstellungs-Datei des Linus-Editors.')
    expect(app.settings).toEqual(before)
    expect(services.saveSettings).not.toHaveBeenCalled()
  })

  it('kopiert die Einstellungen so, dass sie sich wieder einlesen lassen', async () => {
    const { app, show, button, status } = await open()
    await show('Übertragen')
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()

    await userEvent.click(button('Kopieren'))
    await vi.waitFor(() => expect(status()).toBe('In die Zwischenablage kopiert.'))

    expect(writeText).toHaveBeenCalledWith(exportSettings(app.settings))
  })
})

describe('«Über», Tab «Change-Log»', () => {
  const entry = (version: string, change: string) => ({
    version,
    date: '2026-01-31',
    changes: [change],
  })
  const versions = (scope: Element) =>
    [...scope.querySelectorAll('.clog h4')].map(({ firstChild }) => firstChild?.textContent)
  it('listet die Neuerungen bis zur installierten Version, neueste zuerst', async () => {
    const { panel, showAbout } = await open({ version: '2.0.0' })
    await showAbout()
    expect(versions(panel())).toEqual(['2.0.0', '1.1.0', '1.0.1', '1.0.0'])
    await vi.waitFor(() => expect(panel().textContent).toContain('Du hast die neueste Version'))
    expect(panel().querySelector('time')?.textContent).toBe('22.12.2026')
  })

  it('zeigt eine neuere Version mit allem, was seither dazukommt', async () => {
    const { panel, showAbout } = await open({
      version: '2.0.0',
      published: async () => [
        entry('2.0.0', 'Schon da'),
        entry('2.1.1', '<b>Vorschau</b>'),
        entry('2.10.0', 'Ganz neu'),
      ],
    })
    await showAbout()
    const note = await vi.waitFor(() => {
      const element = panel().querySelector('.upd')
      if (!element) throw new Error('Noch kein Hinweis')
      return element
    })
    expect(note.querySelector('h3')?.textContent).toBe('Version 2.10.0 steht bereit')
    expect(versions(note)).toEqual(['2.10.0', '2.1.1'])
    // Aus dem Netz: nur Text, nie HTML
    expect(note.textContent).toContain('<b>Vorschau</b>')
    expect(note.textContent).not.toContain('Schon da')
  })

  it.each([
    ['ohne Verbindung', () => Promise.reject(new Error('offline'))],
    ['bei fremden Daten', async () => ({ foo: 1 })],
  ])('zeigt die Liste auch %s', async (_, published) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { panel, showAbout } = await open({ version: '1.0.0', published })
    await showAbout()
    await vi.waitFor(() => expect(panel().textContent).toContain('liess sich nicht feststellen'))
    expect(versions(panel())).toEqual(['1.0.0'])
  })
})

describe('«Über», Tab «3rd-Party Libraries»', () => {
  it('nennt alle Pakete und öffnet npm-Seite und Quellcode im Browser', async () => {
    const { services, panel, showAbout } = await open()
    await showAbout('3rd-Party Libraries')
    await vi.waitFor(() => expect(panel().querySelector('tbody th')).not.toBeNull())
    const names = [...panel().querySelectorAll('tbody th')].map((e) => e.textContent).toSorted()
    expect(names).toEqual(
      [...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)].toSorted(),
    )

    const link = (label: string) => panel().querySelector(`a[aria-label="${label}"]`) as Element
    await userEvent.click(link('npm-Seite von preact'))
    expect(services.openLink).toHaveBeenLastCalledWith('https://www.npmjs.com/package/preact')
    await userEvent.click(link('Quellcode von preact'))
    expect(services.openLink).toHaveBeenLastCalledWith('https://github.com/preactjs/preact')
  })
})

describe('«Über», Tab «Über»', () => {
  it('zeigt Version (markierbar zum Kopieren), Urhebervermerk und die Adresse des Repositories', async () => {
    const { services, panel, showAbout } = await open({ version: '2.2.2' })
    await showAbout('Über')
    await vi.waitFor(() => expect(panel().querySelector('.ver')).not.toBeNull())
    const version = panel().querySelector('.ver') as HTMLElement
    expect(version.textContent).toBe('Version 2.2.2')
    expect(panel().querySelector('.abt [role="tabpanel"] h3')?.textContent).toBe(
      'Linus-Mail mit Linus-Editor',
    )
    expect(getComputedStyle(version.closest('.apan') as Element).userSelect).toBe('text')
    expect(panel().querySelector('.copyright')?.textContent).toContain('Copyright (C) 2026 Li.O.')

    await userEvent.click(panel().querySelector('.copyright a') as Element)
    expect(services.openLink).toHaveBeenLastCalledWith(
      'https://github.com/lod911/thunderbird-mail-addin',
    )
  })

  it('bringt NOTICE und den Lizenztext selbst mit, ohne Netz', async () => {
    const { panel, showAbout } = await open()
    await showAbout('Über')
    await vi.waitFor(() => expect(panel().querySelectorAll('.legal')).toHaveLength(2))
    const [notice, license] = [...panel().querySelectorAll('.legal')].map(
      ({ textContent }) => textContent,
    )
    expect(notice).toContain('Based on Linus-Mail, Copyright (C) 2026 Li.O.')
    expect(license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(license).toContain('END OF TERMS AND CONDITIONS')
  })
})

describe('Einstellungen der anderen Linus-Add-ins im Dialog des Editors', () => {
  it('zeigt jedes Add-in, das antwortet, als eigene Gruppe nach den eigenen Einstellungen', async () => {
    const { tabs, groupNames, panel, show, field } = await open({
      groups: [calendar(WEEKS, START, LOCKED)],
    })

    expect(groupNames()).toEqual(['Linus-Editor', 'Linus-Kalender'])
    expect(tabs()).toEqual([...OWN_TABS, 'Ansicht', 'Über'])
    // Zuerst stehen die eigenen Einstellungen da
    expect(panel().querySelector('label')?.textContent).toContain('Mails schreiben')

    await show('Ansicht')

    expect(field('Kalenderwochen').checked).toBe(false)
    expect(field<HTMLSelectElement>('Woche beginnt am').value).toBe('monday')
    expect(panel().textContent).toContain('Gilt für alle Ansichten')
    expect(panel().textContent).toContain('gehören zum Add-in Linus-Kalender')
    expect(field('Gesperrt').disabled).toBe(true)
  })

  it('zeigt «Über» eines anderen Add-ins mit dem, was es von sich sagt', async () => {
    const said: LinusAbout = {
      name: 'Linus-Kalender',
      version: '1.7.0',
      copyright: 'Copyright (C) 2026 Li.O.',
      repository: 'https://github.com/lod911/thunderbird-calendar-addin',
      licenseNote: 'Freie Software.',
      notice: 'NOTICE',
      license: 'LICENSE',
      changelog: [{ version: '1.7.0', date: '2026-12-26', changes: ['Neu: Mail im Ordner'] }],
      newer: [],
      libraries: { bundled: [], tools: [] },
    }
    const { dialog, panel, services } = await open({
      groups: [calendar(WEEKS)],
      abouts: { [CALENDAR]: said },
    })
    expect(services.siblingSettings.about).not.toHaveBeenCalled()

    await userEvent.click(dialog().querySelector('#settings-tab-calendar-about') as Element)

    await vi.waitFor(() => expect(panel().textContent).toContain('Version 1.7.0'))
    expect(panel().textContent).toContain('Freie Software.')
    await userEvent.click(dialog().querySelector('#about-tab-changelog') as Element)
    await vi.waitFor(() => expect(panel().textContent).toContain('Installiert: Version 1.7.0'))
    expect(panel().textContent).toContain('Neu: Mail im Ordner')
    expect(services.siblingSettings.about).toHaveBeenCalledExactlyOnceWith(CALENDAR)
  })

  it('klappt die Gruppe eines Add-ins mit einem Klick auf seinen Namen ein', async () => {
    const { dialog, tabs } = await open({ groups: [calendar(WEEKS)] })

    await userEvent.click(dialog().querySelector('button.grp[data-group="calendar"]') as Element)
    await nextFrame()

    expect(tabs()).toEqual(OWN_TABS)
  })

  it('ändert einen Haken beim anderen Add-in und zeigt dessen neuen Stand', async () => {
    // Der Haken lässt beim Kalender ein weiteres Feld erscheinen
    const after = calendar({ ...WEEKS, value: true }, START)
    const { siblingSettings, show, field, services } = await open({
      groups: [calendar(WEEKS)],
      answer: after,
    })
    await show('Ansicht')
    vi.mocked(services.saveSettings).mockClear()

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
    const { siblingSettings, show, field } = await open({
      groups: [calendar(START)],
      answer: after,
    })
    await show('Ansicht')

    await userEvent.selectOptions(field<HTMLSelectElement>('Woche beginnt am'), 'sunday')
    await nextFrame()

    expect(siblingSettings.set.mock.calls).toEqual([[CALENDAR, 'weekStart', 'sunday']])
    expect(field<HTMLSelectElement>('Woche beginnt am').value).toBe('sunday')
  })

  it('stellt bei einer Farbe mit «Wie vorgegeben» die Vorgabe wieder her', async () => {
    const colored = calendar({ ...TODAY, value: '#ff8800' })
    const { siblingSettings, show, field, panel } = await open({
      groups: [colored],
      answer: calendar(TODAY),
    })
    await show('Ansicht')
    expect(field('Farbe für heute').value).toBe('#ff8800')

    const reset = () => panel().querySelector<HTMLButtonElement>('[data-reset="today"]')
    expect(reset()?.textContent).toBe('Wie vorgegeben')
    await userEvent.click(reset() as Element)

    // Mit der Vorgabe gibt es nichts mehr zurückzustellen
    await vi.waitFor(() => expect(reset()?.disabled).toBe(true))
    expect(siblingSettings.set.mock.calls).toEqual([[CALENDAR, 'today', '']])
  })

  it('räumt die Gruppe weg, wenn das Add-in nicht mehr antwortet', async () => {
    const { tabs, groupNames, show, field, panel } = await open({
      groups: [calendar(WEEKS)],
      answer: null,
    })
    await show('Ansicht')

    await userEvent.click(field('Kalenderwochen'))
    await vi.waitFor(() => expect(groupNames()).toEqual(['Linus-Editor']))

    expect(tabs()).toEqual(OWN_TABS)
    expect(panel().querySelector('label')?.textContent).toContain('Mails schreiben')
  })
})
