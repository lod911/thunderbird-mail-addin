// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet: nur der Dialog
// «Einstellungen», derselbe wie im Editor, ohne Mail dahinter.
import { render } from 'preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { DEFAULT_SETTINGS, exportSettings, type Settings } from '../core/settings/settings'
import type { SiblingSettings } from '../core/settings/siblings'
import { type PageServices, SettingsPage } from './SettingsPage'
import '../editor/editor.css'

const CALENDAR = 'calendar-addin@lod911'
const GROUP: SiblingSettings = {
  addonId: CALENDAR,
  name: 'Linus-Kalender',
  sections: [{ id: 'view', title: 'Ansicht', fields: [] }],
}

let host: HTMLElement
const settled = async () => {
  for (let round = 0; round < 3; round += 1) {
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
  }
}
const $ = <T extends HTMLElement = HTMLElement>(selector: string) => host.querySelector<T>(selector)
const $$ = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const select = () => $<HTMLSelectElement>('[data-row="workMode"] select') as HTMLSelectElement

async function show(initial: Settings = DEFAULT_SETTINGS) {
  await page.viewport(1100, 760)
  let receive: (settings: Settings) => void = () => {}
  const services = {
    version: '2.0.0',
    save: vi.fn(),
    onChanged: (listener: (settings: Settings) => void) => {
      receive = listener
    },
    siblingSettings: {
      load: vi.fn(async () => [GROUP]),
      set: vi.fn(async () => null),
      about: vi.fn(async () => null),
    },
    quickActions: {
      load: vi.fn(async () => ({
        accounts: [
          { id: 'account1', name: 'Büro', folders: [{ path: '/Archiv', name: 'Archiv' }] },
        ],
        actions: [],
      })),
      change: vi.fn(async () => null),
    },
    quickActionsTransfer: {
      exportAll: vi.fn(async () => ({ entries: [], leftOut: [] })),
      importAll: vi.fn(async (_file: unknown) => ({
        added: 0,
        replaced: 1,
        leftOut: [],
        tooMany: 0,
        isUnreadable: false,
      })),
    },
    openLink: vi.fn(),
    loadPublishedChangelog: vi.fn(async () => []),
    close: vi.fn(),
  } satisfies PageServices
  render(<SettingsPage initial={initial} services={services} />, host)
  await vi.waitFor(() => expect($('.setd')).not.toBeNull())
  await settled()
  return { services, receive: (settings: Settings) => receive(settings) }
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})
afterEach(() => {
  render(null, host)
  host.remove()
  localStorage.clear()
})

describe('Tab «Einstellungen» (Schraubenschlüssel der Add-on-Verwaltung)', () => {
  it('zeigt nur den Dialog, mit Linus-Mail zuoberst und den anderen darunter', async () => {
    const { services } = await show()
    expect($$('[role="dialog"]')).toHaveLength(1)
    expect($('.lsd')?.classList.contains('page')).toBe(true)
    expect(host.children).toHaveLength(1)
    expect($$('.setn .grp').map((group) => group.textContent)).toEqual([
      'Linus-Mail',
      'Linus-Kalender',
    ])
    expect($$('.setn .subgrp').map((subgroup) => subgroup.textContent)).toEqual(['Linus-Editor'])
    expect($$('.setn [role="tab"]').map((tab) => tab.textContent)).toEqual([
      'Arbeitsweise',
      'Text',
      'Antworten und Senden',
      'Bilder und Sicherung',
      'Übertragen',
      'Quick Actions',
      'Über',
      'Ansicht',
      'Über',
    ])
    // Konten und Ordner liest erst, wer den Eintrag öffnet
    expect(services.quickActions.load).not.toHaveBeenCalled()
  })

  it('zeigt die Quick Actions auch hier', async () => {
    await show()
    await userEvent.click($('#settings-tab-quick-actions') as Element)
    await vi.waitFor(() => expect($('.qacc h4')?.textContent).toBe('Büro'))
    expect($('.qacc .none')?.textContent).toBe('Noch keine Quick Action')
  })

  it('speichert eine Änderung und zeigt sie gleich', async () => {
    const { services } = await show()
    expect(select().value).toBe(DEFAULT_SETTINGS.workMode)
    const other = DEFAULT_SETTINGS.workMode === 'editorOnly' ? 'sideBySide' : 'editorOnly'
    await userEvent.selectOptions(select(), other)
    await settled()
    expect(services.save).toHaveBeenCalledExactlyOnceWith({ ...DEFAULT_SETTINGS, workMode: other })
    expect(select().value).toBe(other)
  })

  it('übernimmt, was ein Editor-Fenster inzwischen geändert hat', async () => {
    const { services, receive } = await show()
    const other = DEFAULT_SETTINGS.workMode === 'editorOnly' ? 'sideBySide' : 'editorOnly'
    receive({ ...DEFAULT_SETTINGS, workMode: other })
    await settled()
    expect(select().value).toBe(other)
    expect(services.save).not.toHaveBeenCalled()
  })

  it('überträgt Einstellungen auch hier: eingefügter Text wird übernommen', async () => {
    const { services } = await show()
    const other = DEFAULT_SETTINGS.workMode === 'editorOnly' ? 'sideBySide' : 'editorOnly'
    await userEvent.click($('#settings-tab-transfer') as Element)
    await settled()
    const field = $<HTMLInputElement>('[data-section="transfer"] input[type="text"]')
    const quickActions = [
      { name: 'Archiv', color: '#1f6feb', address: 'anna@example.com', folderPath: '/Archiv' },
    ]
    const text = exportSettings({ ...DEFAULT_SETTINGS, workMode: other }, quickActions)
    await userEvent.fill(field as Element, text)
    const take = $$('[data-section="transfer"] button').find(
      (button) => button.textContent === 'Einstellungen übernehmen',
    )
    await userEvent.click(take as Element)
    expect(services.save).toHaveBeenCalledExactlyOnceWith({ ...DEFAULT_SETTINGS, workMode: other })
    expect(services.quickActionsTransfer.importAll).toHaveBeenCalledExactlyOnceWith(quickActions)
    await vi.waitFor(() =>
      expect($('[data-section="transfer"] [role="status"]')?.textContent).toBe(
        'Einstellungen übernommen, dazu 1 Quick Action.',
      ),
    )
  })

  it('zeigt unter «Über» die Version des Add-ins', async () => {
    const { services } = await show()
    await userEvent.click($('#settings-tab-about') as Element)
    await vi.waitFor(() => expect($('.abt .ver')?.textContent).toBe('Version 2.0.0'))
    expect(services.loadPublishedChangelog).toHaveBeenCalled()
  })

  it('schliesst den Tab mit «Schliessen» und mit Escape, nicht mit einem Klick daneben', async () => {
    const { services } = await show()
    $('.lsd')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(services.close).not.toHaveBeenCalled()
    await userEvent.click($('.setd .shead .ib') as Element)
    expect(services.close).toHaveBeenCalledTimes(1)
    $('.setd')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(services.close).toHaveBeenCalledTimes(2)
  })
})
