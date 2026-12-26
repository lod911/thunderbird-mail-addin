import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'
import { byTitle, type SiblingCommands } from '../../core/commands/siblings'

afterEach(closeApp)

const SEARCH: SiblingCommands = {
  addonId: 'search-addin@lod911',
  name: 'Linus-Suche',
  commands: [
    { id: 'search', title: 'Suche …', keywords: ['finden'] },
    { id: 'quick', title: 'Direkt suchen …', keys: 'Ctrl+Shift+F' },
  ],
}

async function open(groups: SiblingCommands[], ok = true) {
  const siblingCommands = {
    load: vi.fn(async () => groups),
    run: vi.fn(async (_addonId: string, _id: string) => ok),
  }
  const opened = await openApp('<p>Hallo|</p>', {
    services: { ...fakeServices(), siblingCommands },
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
  return { ...opened, siblingCommands, entries }
}

describe('Befehle der anderen Linus-Add-ins im Befehlsmenü des Editors', () => {
  it('reiht sie nach dem Alphabet unter die eigenen Befehle, mit dem Namen des Add-ins', async () => {
    const { entries } = await open([SEARCH])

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
    // Eine Liste für alle: Die fremden stehen nicht mehr als Block am Ende
    const labels = entries().map((entry) => entry.label ?? '')
    expect(labels).toEqual(byTitle(labels, (label) => label))
    const first = entries().findIndex((entry) => entry.origin)
    const last = entries().findLastIndex((entry) => entry.origin)
    expect(last - first).toBeGreaterThan(1)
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
    // Fremde Befehle gehören nicht zu den zuletzt benutzten des Editors
    expect(services.saveSettings).not.toHaveBeenCalled()
  })

  it('sagt es, wenn das andere Add-in den Befehl nicht ausführt', async () => {
    const { app } = await open([SEARCH], false)

    await userEvent.keyboard('direkt suchen{Enter}')
    await vi.waitFor(() => expect(app.view.message?.isError).toBe(true))

    expect(app.view.message?.text).toContain('Linus-Suche')
  })

  it('zeigt ohne andere Add-ins nur die eigenen Befehle, alle und nach dem Alphabet', async () => {
    const { app, entries } = await open([])
    const own = app.commands
      .all()
      .filter((command) => command.id !== 'view.palette' && (command.isEnabled?.(app) ?? true))
    expect(entries()).toHaveLength(own.length)
    const labels = entries().map((entry) => entry.label ?? '')
    expect(labels).toEqual(byTitle(labels, (label) => label))
    expect(entries().some((entry) => entry.origin)).toBe(false)
  })
})
