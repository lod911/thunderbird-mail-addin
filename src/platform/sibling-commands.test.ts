import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSiblingCommands, runSiblingCommand } from './sibling-commands'

const CALENDAR = 'calendar-addin@lod911'
const SEARCH = 'search-addin@lod911'

const sendMessage = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined)

beforeEach(() => {
  vi.stubGlobal('messenger', { runtime: { id: 'mail-addin@lod911', sendMessage } })
  sendMessage.mockReset()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Befehle der anderen Linus-Add-ins holen und ausführen', () => {
  it('fragt jedes andere Linus-Add-in und liefert, wer antwortet, in fester Reihenfolge', async () => {
    sendMessage.mockImplementation(async (id) => {
      if (id === SEARCH)
        return { name: 'Linus-Suche', commands: [{ id: 'search', title: 'Suche …' }] }
      if (id === CALENDAR) {
        await new Promise((resolve) => setTimeout(resolve, 5))
        return { name: 'Linus-Kalender', commands: [{ id: 'open', title: 'Kalender öffnen' }] }
      }
      throw new Error('Could not establish connection')
    })

    const groups = await loadSiblingCommands()

    expect(sendMessage.mock.calls.map(([id, request]) => [id, request])).toEqual([
      [CALENDAR, { type: 'commands' }],
      ['mail-viewer-addin@lod911', { type: 'commands' }],
      [SEARCH, { type: 'commands' }],
    ])
    expect(groups.map(({ name, commands }) => [name, commands[0]?.title])).toEqual([
      ['Linus-Kalender', 'Kalender öffnen'],
      ['Linus-Suche', 'Suche …'],
    ])
  })

  it('lässt den Besitzer den Befehl ausführen und meldet, ob er es getan hat', async () => {
    sendMessage.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false })

    expect(await runSiblingCommand(SEARCH, 'quick')).toBe(true)
    expect(await runSiblingCommand(SEARCH, 'gibt-es-nicht')).toBe(false)

    expect(sendMessage.mock.calls[0]).toEqual([SEARCH, { type: 'runCommand', id: 'quick' }])
  })

  it('meldet «nicht ausgeführt», wenn das Add-in nicht antwortet oder kein Linus-Add-in ist', async () => {
    sendMessage.mockRejectedValue(new Error('Could not establish connection'))
    expect(await runSiblingCommand(SEARCH, 'quick')).toBe(false)

    sendMessage.mockClear()
    expect(await runSiblingCommand('fremd@example.com', 'quick')).toBe(false)
    expect(await runSiblingCommand('mail-addin@lod911', 'new-mail')).toBe(false)
    expect(sendMessage).not.toHaveBeenCalled()
  })
})
