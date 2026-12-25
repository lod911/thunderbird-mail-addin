import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hostCalendarBridge, LINUS_CALENDAR_ID } from './calendar-bridge'

type Listener = (message: unknown, sender: { id?: string }) => Promise<unknown> | undefined

let listener: Listener
const api = {
  runtime: {
    getManifest: () => ({ version: '2.3.0' }),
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
const ask = (message: unknown, id: string = LINUS_CALENDAR_ID) => listener(message, { id })

beforeEach(() => {
  vi.stubGlobal('messenger', api)
  respond.mockReset()
  api.messages.get.mockReset().mockResolvedValue({ headerMessageId: 'a@example.com' })
  api.messages.query.mockReset().mockResolvedValue({ messages: [] })
  hostCalendarBridge({ respond })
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
