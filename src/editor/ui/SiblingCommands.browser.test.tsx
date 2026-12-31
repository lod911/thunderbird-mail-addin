import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'
import { byTitle, type SiblingCommands } from '../../core/commands/siblings'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'

afterEach(closeApp)

const SEARCH: SiblingCommands = {
  addonId: 'search-addin@lod911',
  name: 'Linus-Suche',
  commands: [
    { id: 'search', title: 'Suche …', keywords: ['finden'] },
    { id: 'quick', title: 'Direkt suchen …', keys: 'Ctrl+Shift+F' },
  ],
}

async function open(
  groups: SiblingCommands[],
  ok = true,
  recentCommands: string[] = [],
  html = '<p>Hallo|</p>',
) {
  const siblingCommands = {
    load: vi.fn(async () => groups),
    run: vi.fn(async (_addonId: string, _id: string) => ok),
  }
  // Die Dienste, die die App wirklich bekommt: Nur an ihnen lässt sich prüfen, was gespeichert wurde
  const services = { ...fakeServices(), siblingCommands }
  const opened = await openApp(html, {
    services,
    settings: { ...DEFAULT_SETTINGS, recentCommands },
  })
  await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
  await nextFrame()
  await nextFrame()
  const entries = () =>
    [...opened.container.querySelectorAll<HTMLElement>('.palette .entry')].map((entry) => ({
      command: entry.dataset.command,
      label: entry.querySelector('.menu-label')?.textContent,
      origin: entry.querySelector('.origin')?.textContent,
      keys: entry.querySelector('kbd')?.textContent,
    }))
  /** Die Überschriften der Gruppen, wie sie ohne Suchwort stehen */
  const groupTitles = () =>
    [...opened.container.querySelectorAll('.palette .list .group')].map(
      (heading) => heading.textContent,
    )
  /** Die Zeilen in ihrer Reihenfolge: Überschriften in eckigen Klammern */
  const lines = () =>
    [...opened.container.querySelectorAll('.palette .list > *')].map((line) =>
      line.getAttribute('role') === 'option'
        ? line.querySelector('.menu-label')?.textContent
        : `[${line.textContent}]`,
    )
  return { ...opened, services, siblingCommands, entries, groupTitles, lines }
}

describe('Befehle der anderen Linus-Add-ins im Befehlsmenü des Editors', () => {
  it('zeigt sie nach den eigenen, je Add-in eine Gruppe, mit dem Namen des Add-ins', async () => {
    const { entries, groupTitles } = await open([SEARCH])

    const foreign = entries().filter((entry) => entry.origin)
    expect(foreign).toEqual([
      {
        command: 'sibling:search-addin@lod911:quick',
        label: 'Direkt suchen …',
        origin: 'Linus-Suche',
        keys: 'Ctrl+Shift+F',
      },
      {
        command: 'sibling:search-addin@lod911:search',
        label: 'Suche …',
        origin: 'Linus-Suche',
        keys: undefined,
      },
    ])
    expect(groupTitles()).toEqual(['Linus-Editor', 'Linus-Suche'])
    expect(entries().findIndex((entry) => entry.origin)).toBe(entries().length - 2)
    const own = entries()
      .slice(0, -2)
      .map((entry) => entry.label ?? '')
    expect(own).toEqual(byTitle(own, (label) => label))
  })

  it('ordnet die anderen Add-ins nach ihrem Namen', async () => {
    const calendar: SiblingCommands = {
      addonId: 'calendar-addin@lod911',
      name: 'Linus-Kalender',
      commands: [{ id: 'new-event', title: 'Neuer Termin …' }],
    }
    const { groupTitles, lines } = await open([SEARCH, calendar])

    expect(groupTitles()).toEqual(['Linus-Editor', 'Linus-Kalender', 'Linus-Suche'])
    expect(lines().slice(-5)).toEqual([
      '[Linus-Kalender]',
      'Neuer Termin …',
      '[Linus-Suche]',
      'Direkt suchen …',
      'Suche …',
    ])
  })

  it('stellt die zuletzt verwendeten aller Add-ins zuoberst, den jüngsten zuerst, jeden nur einmal', async () => {
    const { lines, entries, container } = await open([SEARCH], true, [
      'sibling:search-addin@lod911:search',
      'text.bold',
      'gibt.es.nicht',
    ])

    expect(lines().slice(0, 4)).toEqual([
      '[Zuletzt verwendet]',
      'Suche …',
      'Fett',
      '[Linus-Editor]',
    ])
    expect(entries().filter((entry) => entry.command === 'text.bold')).toHaveLength(1)
    expect(lines().slice(-2)).toEqual(['[Linus-Suche]', 'Direkt suchen …'])
    // Keine Vorauswahl, auch nicht, nachdem «Suche …» nachgekommen ist
    expect(container.querySelector('.palette .entry.active')).toBeNull()
    expect(container.querySelector('.palette input')?.getAttribute('aria-activedescendant')).toBe(
      null,
    )
  })

  it('zeigt die Befehle zur Tabelle als eigene Gruppe, solange der Cursor in einer steht', async () => {
    const inTable = await open(
      [SEARCH],
      true,
      [],
      '<table><tbody><tr><td>a|</td><td>b</td></tr></tbody></table>',
    )

    expect(inTable.groupTitles()).toEqual(['Tabelle', 'Linus-Editor', 'Linus-Suche'])
    const first = inTable.entries()[0]?.command ?? ''
    expect(inTable.app.commands.all().find(({ id }) => id === first)?.group).toBe('table')
  })

  it('wandert mit den Pfeiltasten über die Gruppen hinweg; Überschriften sind nicht wählbar', async () => {
    const { container } = await open([SEARCH], true, ['text.bold'])
    const active = () => container.querySelector('.palette .entry.active .menu-label')?.textContent

    expect(active()).toBeUndefined()
    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    expect(active()).toBe('Fett')
    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    expect(active()).not.toBe('Fett')
    expect(container.querySelector('.palette .entry.active')?.id).toBe('palette-1')
    await userEvent.keyboard('{ArrowUp}')
    await nextFrame()
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(container.querySelector('.palette')).toBeNull()
  })

  it('wählt mit dem Pfeil nach oben zuerst die letzte Zeile, nach dem Tippen die oberste, nach dem Leeren keine', async () => {
    const { container, entries } = await open([SEARCH], true, ['text.bold'])
    const active = () =>
      container.querySelector<HTMLElement>('.palette .entry.active')?.dataset.command

    await userEvent.keyboard('{ArrowUp}')
    await nextFrame()
    expect(active()).toBe(entries().at(-1)?.command)

    await userEvent.keyboard('direkt suchen')
    await nextFrame()
    expect(active()).toBe('sibling:search-addin@lod911:quick')

    await userEvent.keyboard('{Control>}a{/Control}{Backspace}')
    await nextFrame()
    expect(active()).toBeUndefined()
  })

  it('geht mit den Pfeiltasten von der obersten weiter und wählt sie mit dem nächsten Buchstaben wieder', async () => {
    const { container, entries } = await open([SEARCH])
    const active = () =>
      container.querySelector<HTMLElement>('.palette .entry.active')?.dataset.command

    await userEvent.keyboard('tabell')
    await nextFrame()
    expect(active()).toBe(entries()[0]?.command)
    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    expect(active()).toBe(entries()[1]?.command)

    await userEvent.keyboard('e')
    await nextFrame()
    expect(active()).toBe(entries()[0]?.command)
  })

  it('tut mit Enter nichts, solange keine Zeile gewählt ist', async () => {
    const { container, siblingCommands, root } = await open([SEARCH], true, ['text.bold'])

    await userEvent.keyboard('{Enter}')
    await nextFrame()
    await userEvent.keyboard('direkt suchen{Control>}a{/Control}{Backspace}')
    await nextFrame()
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    // Kein Treffer
    await userEvent.keyboard('zzzzzz')
    await nextFrame()
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(container.querySelector('.palette')).not.toBeNull()
    expect(siblingCommands.run).not.toHaveBeenCalled()
    expect(root.querySelector('strong, b')).toBeNull()
  })

  it('zeigt mit Suchwort keine Gruppen: der beste Treffer zuerst', async () => {
    const { groupTitles, entries } = await open([SEARCH], true, ['text.bold'])

    await userEvent.keyboard('direkt suchen')
    await nextFrame()

    expect(groupTitles()).toEqual([])
    expect(entries()[0]?.command).toBe('sibling:search-addin@lod911:quick')
  })

  it('findet sie über Titel, Suchwort und den Namen des Add-ins', async () => {
    const { entries } = await open([SEARCH])

    await userEvent.keyboard('direkt suchen')
    await nextFrame()
    expect(entries()[0]?.command).toBe('sibling:search-addin@lod911:quick')

    await userEvent.keyboard('{Control>}a{/Control}finden')
    await nextFrame()
    expect(entries().map((entry) => entry.command)).toContain('sibling:search-addin@lod911:search')

    await userEvent.keyboard('{Control>}a{/Control}Linus-Suche')
    await nextFrame()
    expect(entries().filter((entry) => entry.origin)).toHaveLength(2)
  })

  it('lässt das andere Add-in den Befehl ausführen und schliesst das Menü', async () => {
    const { siblingCommands, container, services } = await open([SEARCH])

    await userEvent.keyboard('direkt suchen')
    await nextFrame()
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(siblingCommands.run.mock.calls).toEqual([['search-addin@lod911', 'quick']])
    expect(container.querySelector('.palette')).toBeNull()
    // Auch der Befehl eines anderen Add-ins zählt zu den zuletzt verwendeten
    expect(vi.mocked(services.saveSettings).mock.lastCall?.[0].recentCommands[0]).toBe(
      'sibling:search-addin@lod911:quick',
    )
  })

  it('sagt es, wenn das andere Add-in den Befehl nicht ausführt', async () => {
    const { app } = await open([SEARCH], false)

    await userEvent.keyboard('direkt suchen')
    await nextFrame()
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(app.view.message?.isError).toBe(true))

    expect(app.view.message?.text).toContain('Linus-Suche')
  })

  it('zeigt ohne andere Add-ins nur die eigenen Befehle, alle und nach dem Alphabet', async () => {
    const { app, entries, groupTitles } = await open([])
    const own = app.commands
      .all()
      .filter((command) => command.id !== 'view.palette' && (command.isEnabled?.(app) ?? true))
    expect(entries()).toHaveLength(own.length)
    const labels = entries().map((entry) => entry.label ?? '')
    expect(labels).toEqual(byTitle(labels, (label) => label))
    expect(entries().some((entry) => entry.origin)).toBe(false)
    expect(groupTitles()).toEqual(['Linus-Editor'])
  })
})
