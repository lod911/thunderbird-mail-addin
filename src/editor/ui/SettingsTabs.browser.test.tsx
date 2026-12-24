import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import pkg from '../../../package.json'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'

afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
})

const entry = (version: string, change: string) => ({
  version,
  date: '2026-01-31',
  changes: [change],
})

async function open(version = '2.0.0', published: () => Promise<unknown> = async () => []) {
  const services = { ...fakeServices(), loadPublishedChangelog: vi.fn(published) }
  const opened = await openApp(undefined, { version, services })
  opened.app.run('view.settings')
  await nextFrame()
  const tab = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      ({ textContent }) => textContent === label,
    ) as HTMLElement
  const panel = () => document.querySelector('[role="tabpanel"]') as HTMLElement
  const show = async (label: string) => {
    await userEvent.click(tab(label))
    await vi.waitFor(() => expect(panel().querySelector('.about')).not.toBeNull())
  }
  return { ...opened, services, tab, panel, show }
}

describe('Laschen der Einstellungen', () => {
  it('beginnt mit «Allgemein» und fragt noch nichts im Netz ab', async () => {
    const { services, tab, panel } = await open()
    const labels = [...document.querySelectorAll('[role="tab"]')].map((e) => e.textContent)
    expect(labels).toEqual(['Allgemein', 'Change-Log', '3rd-Party Libraries', 'Über'])
    expect(tab('Allgemein').getAttribute('aria-selected')).toBe('true')
    expect(panel().querySelector('.settings')).not.toBeNull()
    expect(services.loadPublishedChangelog).not.toHaveBeenCalled()
  })

  it('wechselt mit den Pfeiltasten, auch rundherum', async () => {
    const { tab, panel } = await open()
    tab('Allgemein').focus()
    await userEvent.keyboard('{ArrowLeft}')
    await nextFrame()
    expect(document.activeElement).toBe(tab('Über'))
    expect(panel().getAttribute('aria-labelledby')).toBe('tab-about')
    await userEvent.keyboard('{ArrowRight}')
    await nextFrame()
    expect(document.activeElement).toBe(tab('Allgemein'))
  })
})

describe('Change-Log', () => {
  const versions = (scope: Element) =>
    [...scope.querySelectorAll('.changelog-entry h3')].map(
      ({ firstChild }) => firstChild?.textContent,
    )

  it('listet die Neuerungen bis zur installierten Version, neueste zuerst', async () => {
    const { panel, show } = await open('2.0.0')
    await show('Change-Log')
    expect(versions(panel())).toEqual(['2.0.0', '1.1.0', '1.0.1', '1.0.0'])
    await vi.waitFor(() => expect(panel().textContent).toContain('Du hast die neueste Version'))
    expect(panel().querySelector('time')?.textContent).toBe('22.12.2026')
  })

  it('zeigt eine neuere Version mit allem, was seither dazukommt', async () => {
    const { panel, show } = await open('2.0.0', async () => [
      entry('2.0.0', 'Schon da'),
      entry('2.1.1', '<b>Vorschau</b>'),
      entry('2.10.0', 'Ganz neu'),
    ])
    await show('Change-Log')
    const note = await vi.waitFor(() => {
      const element = panel().querySelector('.update-note')
      if (!element) throw new Error('Noch kein Hinweis')
      return element
    })
    expect(note.querySelector('h2')?.textContent).toBe('Version 2.10.0 steht bereit')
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
    const { panel, show } = await open('1.0.0', published)
    await show('Change-Log')
    await vi.waitFor(() => expect(panel().textContent).toContain('liess sich nicht feststellen'))
    expect(versions(panel())).toEqual(['1.0.0'])
  })
})

describe('3rd-Party Libraries', () => {
  it('nennt alle Pakete und öffnet npm-Seite und Quellcode im Browser', async () => {
    const { services, panel, show } = await open()
    await show('3rd-Party Libraries')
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

describe('Über', () => {
  it('zeigt Version, Urhebervermerk und die Adresse des Repositories', async () => {
    const { services, panel, show } = await open('2.2.2')
    await show('Über')
    expect(panel().textContent).toContain('Version 2.2.2')
    expect(panel().querySelector('.copyright')?.textContent).toContain('Copyright (C) 2026 Li.O.')

    await userEvent.click(panel().querySelector('.copyright a') as Element)
    expect(services.openLink).toHaveBeenLastCalledWith(
      'https://github.com/lod911/thunderbird-mail-addin',
    )
  })

  it('bringt NOTICE und den Lizenztext selbst mit, ohne Netz', async () => {
    const { panel, show } = await open()
    await show('Über')
    const [notice, license] = [...panel().querySelectorAll('.legal-text')].map(
      ({ textContent }) => textContent,
    )
    expect(notice).toContain('Based on Linus-Mail, Copyright (C) 2026 Li.O.')
    expect(license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(license).toContain('END OF TERMS AND CONDITIONS')
  })
})
