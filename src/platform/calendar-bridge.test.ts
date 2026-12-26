import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../core/settings/settings'
import {
  hostCalendarBridge,
  LINUS_CALENDAR_ID,
  onInsertTable,
  requestFindTime,
} from './calendar-bridge'

type Listener = (message: unknown, sender: { id?: string }) => Promise<unknown> | undefined

let listener: Listener
const api = {
  runtime: {
    getManifest: () => ({ version: '2.3.0' }),
    sendMessage: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
    onMessageExternal: {
      addListener(added: Listener) {
        listener = added
      },
    },
  },
  messages: {
    get: vi.fn(async (..._args: unknown[]): Promise<unknown> => null),
    query: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ messages: [] })),
  },
}
const respond = vi.fn()
const newMail = vi.fn()
let stored: Settings
const saveSettings = vi.fn(async (settings: Settings) => {
  stored = settings
})
const ask = (message: unknown, id: string = LINUS_CALENDAR_ID) => listener(message, { id })

beforeEach(() => {
  vi.stubGlobal('messenger', api)
  respond.mockReset()
  newMail.mockReset()
  api.runtime.sendMessage.mockReset().mockResolvedValue(undefined)
  api.messages.get.mockReset().mockResolvedValue({ headerMessageId: 'a@example.com' })
  api.messages.query.mockReset().mockResolvedValue({ messages: [] })
  stored = { ...DEFAULT_SETTINGS }
  saveSettings.mockClear()
  hostCalendarBridge({ respond, newMail, loadSettings: async () => stored, saveSettings })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Gespräch mit Linus-Kalender', () => {
  it('nennt auf «ping» die eigene Version', async () => {
    expect(await ask({ type: 'ping' })).toEqual({ version: '2.3.0' })
  })

  it('antwortet keinem anderen Add-in', () => {
    expect(ask({ type: 'ping' }, 'fremd@example.com')).toBeUndefined()
    expect(
      ask({ type: 'respond', kind: 'reply', messageId: 4, headerMessageId: 'a@example.com' }, ''),
    ).toBeUndefined()
    expect(respond).not.toHaveBeenCalled()
  })

  it('schweigt auf Fragen, die es nicht kennt, damit der Kalender selbst weitermacht', () => {
    expect(ask({ type: 'unbekannt' })).toBeUndefined()
    expect(ask(null)).toBeUndefined()
  })
})

describe('«respond»: Antworten und Weiterleiten im Editor', () => {
  it('öffnet die Antwort auf die Mail mit dieser Nummer', async () => {
    const answer = await ask({
      type: 'respond',
      kind: 'replyAll',
      messageId: 4,
      headerMessageId: 'a@example.com',
    })

    expect(answer).toEqual({ handled: true })
    expect(respond.mock.calls).toEqual([['replyAll', 4]])
  })

  it('sucht die Mail über ihre Kennung, wenn die Nummer hier eine andere Mail meint', async () => {
    api.messages.get.mockResolvedValue({ headerMessageId: 'andere@example.com' })
    api.messages.query.mockResolvedValue({ messages: [{ id: 9 }] })

    const answer = await ask({
      type: 'respond',
      kind: 'forward',
      messageId: 4,
      headerMessageId: 'a@example.com',
    })

    expect(answer).toEqual({ handled: true })
    expect(api.messages.query.mock.calls).toEqual([[{ headerMessageId: 'a@example.com' }]])
    expect(respond.mock.calls).toEqual([['forward', 9]])
  })

  it('sucht auch, wenn es die Nummer hier nicht gibt', async () => {
    api.messages.get.mockRejectedValue(new Error('Message not found'))
    api.messages.query.mockResolvedValue({ messages: [{ id: 9 }] })

    await ask({ type: 'respond', kind: 'reply', messageId: 4, headerMessageId: 'a@example.com' })

    expect(respond.mock.calls).toEqual([['reply', 9]])
  })

  it('meldet «nicht übernommen», wenn es die Mail nicht findet', async () => {
    api.messages.get.mockResolvedValue({ headerMessageId: 'andere@example.com' })

    const answer = await ask({
      type: 'respond',
      kind: 'reply',
      messageId: 4,
      headerMessageId: 'a@example.com',
    })

    expect(answer).toEqual({ handled: false })
    expect(respond).not.toHaveBeenCalled()
  })

  it('meldet «nicht übernommen» bei einer unbekannten Art oder ohne Kennung', async () => {
    expect(
      await ask({ type: 'respond', kind: 'junk', messageId: 4, headerMessageId: 'a@example.com' }),
    ).toEqual({ handled: false })
    expect(await ask({ type: 'respond', kind: 'reply', messageId: 4 })).toEqual({ handled: false })
    expect(respond).not.toHaveBeenCalled()
  })
})

describe('«settings» und «setSetting»: die Einstellungen im Dialog von Linus-Kalender', () => {
  interface Described {
    name?: string
    changed?: boolean
    sections: { id: string; title: string; fields: { key: string; value: unknown }[] }[]
  }
  const shown = (answer: Described, key: string) =>
    answer.sections.flatMap((section) => section.fields).find((field) => field.key === key)?.value

  it('beschreibt die Einstellungen in Abschnitten', async () => {
    const answer = (await ask({ type: 'settings' })) as Described

    expect(answer.sections.map((section) => section.title)).toEqual([
      'Arbeitsweise',
      'Text',
      'Antworten und Senden',
      'Bilder und Sicherung',
    ])
    expect(shown(answer, 'font')).toBe('Arial')
    expect(saveSettings).not.toHaveBeenCalled()
    // Unter diesem Namen steht die Gruppe im Dialog der anderen Add-ins
    expect(answer.name).toBe('Linus-Editor')
  })

  it('gibt jedem Linus-Add-in Auskunft über die Einstellungen, alles andere nur Linus-Kalender', async () => {
    for (const id of ['search-addin@lod911', 'mail-viewer-addin@lod911']) {
      expect(shown((await ask({ type: 'settings' }, id)) as Described, 'font')).toBe('Arial')
      expect(ask({ type: 'ping' }, id)).toBeUndefined()
      expect(
        ask({ type: 'respond', kind: 'reply', messageId: 4, headerMessageId: 'a@example.com' }, id),
      ).toBeUndefined()
    }
    const answer = (await ask(
      { type: 'setSetting', key: 'replyHeader', value: false },
      'search-addin@lod911',
    )) as Described
    expect(answer.changed).toBe(true)
    expect(answer.name).toBe('Linus-Editor')
    expect(stored.replyHeader).toBe(false)
    expect(respond).not.toHaveBeenCalled()
  })

  it('ändert ein Feld, speichert und beschreibt den neuen Stand', async () => {
    const answer = (await ask({
      type: 'setSetting',
      key: 'workMode',
      value: 'sideBySide',
    })) as Described

    expect(answer.changed).toBe(true)
    expect(saveSettings.mock.calls).toEqual([[{ ...DEFAULT_SETTINGS, workMode: 'sideBySide' }]])
    expect(shown(answer, 'workMode')).toBe('sideBySide')
    // Das Ausblenden der Knöpfe steht bei dieser Arbeitsweise nicht mehr zur Wahl
    expect(shown(answer, 'hideOriginalButtons')).toBeUndefined()
  })

  it('speichert nichts, was nicht zur Wahl steht, und nennt den alten Stand', async () => {
    const answer = (await ask({ type: 'setSetting', key: 'font', value: 'Wingdings' })) as Described

    expect(answer.changed).toBe(false)
    expect(shown(answer, 'font')).toBe('Arial')
    expect(saveSettings).not.toHaveBeenCalled()
    expect(
      ((await ask({ type: 'setSetting', key: 'recentColors', value: [] })) as Described).changed,
    ).toBe(false)
  })

  it('antwortet auch hier keinem anderen Add-in', () => {
    expect(ask({ type: 'settings' }, 'fremd@example.com')).toBeUndefined()
    expect(
      ask({ type: 'setSetting', key: 'replyHeader', value: false }, 'fremd@example.com'),
    ).toBeUndefined()
    expect(saveSettings).not.toHaveBeenCalled()
  })
})

describe('«commands» und «runCommand»: die Befehle im Befehlsmenü der anderen Linus-Add-ins', () => {
  interface Listed {
    name: string
    commands: { id: string; title: string; keywords?: string[] }[]
  }

  it('nennt jedem Linus-Add-in die Befehle, die von aussen gehen', async () => {
    for (const id of [LINUS_CALENDAR_ID, 'search-addin@lod911']) {
      const answer = (await ask({ type: 'commands' }, id)) as Listed
      expect(answer.name).toBe('Linus-Editor')
      expect(answer.commands.map((command) => command.id)).toEqual(['new-mail'])
      expect(answer.commands[0]?.title).toBe('Neue Mail im Linus-Editor')
      expect(answer.commands[0]?.keywords).toContain('schreiben')
    }
    expect(newMail).not.toHaveBeenCalled()
  })

  it('öffnet auf «runCommand» eine neue Mail und sagt bei Unbekanntem nein', async () => {
    expect(await ask({ type: 'runCommand', id: 'new-mail' }, 'search-addin@lod911')).toEqual({
      ok: true,
    })
    expect(newMail).toHaveBeenCalledTimes(1)

    expect(await ask({ type: 'runCommand', id: 'format-disk' })).toEqual({ ok: false })
    expect(await ask({ type: 'runCommand' })).toEqual({ ok: false })
    expect(newMail).toHaveBeenCalledTimes(1)
  })

  it('antwortet auch hier keinem anderen Add-in', () => {
    expect(ask({ type: 'commands' }, 'fremd@example.com')).toBeUndefined()
    expect(ask({ type: 'runCommand', id: 'new-mail' }, 'fremd@example.com')).toBeUndefined()
    expect(newMail).not.toHaveBeenCalled()
  })
})

describe('«Zeit finden» für die offene Mail (K8.9)', () => {
  it('bittet Linus-Kalender um «Zeit finden», mit Fenster und Betreff', async () => {
    api.runtime.sendMessage.mockResolvedValueOnce({ handled: true })

    expect(await requestFindTime(12, 'Offerte Dach')).toBe(true)

    expect(api.runtime.sendMessage).toHaveBeenCalledExactlyOnceWith(LINUS_CALENDAR_ID, {
      type: 'findTime',
      editorWindowId: 12,
      subject: 'Offerte Dach',
    })
  })

  it('meldet, wenn Linus-Kalender fehlt, schweigt oder ablehnt', async () => {
    api.runtime.sendMessage.mockRejectedValueOnce(new Error('Could not establish connection'))
    expect(await requestFindTime(12, '')).toBe(false)

    api.runtime.sendMessage.mockResolvedValueOnce(undefined)
    expect(await requestFindTime(12, '')).toBe(false)

    api.runtime.sendMessage.mockResolvedValueOnce({ handled: false })
    expect(await requestFindTime(12, '')).toBe(false)
  })

  it('nimmt die Tabelle an, wenn sie für dieses Fenster bestimmt ist', async () => {
    const insert = vi.fn((_html: string) => true)
    onInsertTable(12, insert)

    expect(await ask({ type: 'insertTable', editorWindowId: 12, html: '<table></table>' })).toEqual(
      {
        inserted: true,
      },
    )
    expect(insert.mock.calls).toEqual([['<table></table>']])
  })

  it('meldet, wenn sich die Tabelle nicht einfügen liess', async () => {
    onInsertTable(12, () => false)

    expect(await ask({ type: 'insertTable', editorWindowId: 12, html: '<p></p>' })).toEqual({
      inserted: false,
    })
    expect(await ask({ type: 'insertTable', editorWindowId: 12, html: 5 })).toEqual({
      inserted: false,
    })
  })

  it('schweigt bei einem anderen Fenster und bei fremden Add-ins: Dort antwortet ein anderer', () => {
    const insert = vi.fn(() => true)
    onInsertTable(12, insert)

    expect(ask({ type: 'insertTable', editorWindowId: 13, html: '<p>a</p>' })).toBeUndefined()
    expect(
      ask({ type: 'insertTable', editorWindowId: 12, html: '<p>a</p>' }, 'fremd@example.com'),
    ).toBeUndefined()
    expect(ask({ type: 'ping' })).toBeUndefined()
    expect(insert).not.toHaveBeenCalled()
  })
})
