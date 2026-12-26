import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSiblingAbout, loadSiblingSettings, setSiblingSetting } from './sibling-settings'

const CALENDAR = 'calendar-addin@lod911'
const SEARCH = 'search-addin@lod911'

const described = (name: string, value: boolean) => ({
  name,
  sections: [
    { id: 'view', title: 'Ansicht', fields: [{ key: 'weeks', kind: 'check', label: 'KW', value }] },
  ],
})

const sendMessage = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined)

beforeEach(() => {
  vi.stubGlobal('messenger', { runtime: { id: 'mail-addin@lod911', sendMessage } })
  sendMessage.mockReset()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Einstellungen der anderen Linus-Add-ins holen', () => {
  it('fragt jedes andere Linus-Add-in, nicht sich selbst', async () => {
    sendMessage.mockRejectedValue(new Error('Could not establish connection'))

    expect(await loadSiblingSettings()).toEqual([])

    expect(sendMessage.mock.calls).toEqual([
      [CALENDAR, { type: 'settings' }],
      ['mail-viewer-addin@lod911', { type: 'settings' }],
      [SEARCH, { type: 'settings' }],
    ])
  })

  it('liefert, wer antwortet, in der festen Reihenfolge; wer fehlt oder Unsinn sagt, fällt weg', async () => {
    sendMessage.mockImplementation(async (id) => {
      if (id === SEARCH) return described('Linus-Suche', true)
      if (id === CALENDAR) {
        // Antwortet später als die Suche und steht trotzdem zuerst
        await new Promise((resolve) => setTimeout(resolve, 5))
        return described('Linus-Kalender', false)
      }
      // Der Viewer hat keine Einstellungen: Er kennt die Frage nicht
      return undefined
    })

    const groups = await loadSiblingSettings()

    expect(groups.map(({ addonId, name }) => [addonId, name])).toEqual([
      [CALENDAR, 'Linus-Kalender'],
      [SEARCH, 'Linus-Suche'],
    ])
    expect(groups[0]?.sections[0]?.fields[0]).toEqual({
      key: 'weeks',
      kind: 'check',
      label: 'KW',
      value: false,
    })
  })

  it('ändert ein Feld beim Add-in, dem es gehört, und liefert dessen neuen Stand', async () => {
    sendMessage.mockResolvedValue({ ...described('Linus-Kalender', true), changed: true })

    const group = await setSiblingSetting(CALENDAR, 'weeks', true)

    expect(sendMessage.mock.calls).toEqual([
      [CALENDAR, { type: 'setSetting', key: 'weeks', value: true }],
    ])
    expect(group?.sections[0]?.fields[0]?.value).toBe(true)
  })

  it('fragt für «Über» das Add-in nach seiner Beschreibung', async () => {
    sendMessage.mockResolvedValue({
      name: 'Linus-Kalender',
      version: '1.7.0',
      changelog: [],
      newer: 'kaputt',
    })

    expect(await loadSiblingAbout(CALENDAR)).toMatchObject({
      name: 'Linus-Kalender',
      version: '1.7.0',
      newer: null,
    })
    expect(sendMessage.mock.calls).toEqual([[CALENDAR, { type: 'about' }]])
  })

  it('hat für «Über» nichts, wenn das Add-in fehlt, schweigt oder kein Linus-Add-in ist', async () => {
    sendMessage.mockRejectedValue(new Error('Could not establish connection'))
    expect(await loadSiblingAbout(CALENDAR)).toBeNull()
    sendMessage.mockReset().mockResolvedValue(undefined)
    expect(await loadSiblingAbout(CALENDAR)).toBeNull()
    sendMessage.mockReset()
    expect(await loadSiblingAbout('fremd@example.com')).toBeNull()
    expect(await loadSiblingAbout('mail-addin@lod911')).toBeNull()
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('liefert nichts, wenn das Add-in nicht mehr antwortet', async () => {
    sendMessage.mockRejectedValue(new Error('Could not establish connection'))
    expect(await setSiblingSetting(CALENDAR, 'weeks', true)).toBeNull()
  })

  it('schickt nichts an ein Add-in, das kein Linus-Add-in ist, und nichts an sich selbst', async () => {
    expect(await setSiblingSetting('fremd@example.com', 'weeks', true)).toBeNull()
    expect(await setSiblingSetting('mail-addin@lod911', 'font', 'Arial')).toBeNull()
    expect(sendMessage).not.toHaveBeenCalled()
  })
})
