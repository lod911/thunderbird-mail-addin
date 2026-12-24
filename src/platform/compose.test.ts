import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyComposeBody,
  type BeforeSendDecision,
  loadComposeBody,
  loadComposeMail,
  onBeforeSend,
  openNewMail,
  sendMail,
} from './compose'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubComposeDetails(details: Record<string, unknown>) {
  const getComposeDetails = vi.fn(async (_tabId: number) => details)
  vi.stubGlobal('messenger', { compose: { getComposeDetails } })
  return getComposeDetails
}

describe('loadComposeBody', () => {
  it('liefert den HTML-Mailtext des Verfassen-Fensters', async () => {
    const getComposeDetails = stubComposeDetails({ body: '<p>Hallo</p>', isPlainText: false })

    await expect(loadComposeBody(7)).resolves.toEqual({ html: '<p>Hallo</p>', isPlainText: false })
    expect(getComposeDetails).toHaveBeenCalledWith(7)
  })

  it('meldet eine Nur-Text-Mail ohne HTML', async () => {
    stubComposeDetails({ isPlainText: true })

    await expect(loadComposeBody(7)).resolves.toEqual({ html: null, isPlainText: true })
  })
})

describe('sendMail', () => {
  function stubSend(result: object, isComposeOpen: boolean) {
    const sendMessage = vi.fn(async (_tabId: number, _options?: object) => result)
    const get = vi.fn(async (id: number) => {
      if (!isComposeOpen) throw new Error(`Invalid tab ID: ${id}`)
      return { id }
    })
    vi.stubGlobal('messenger', { compose: { sendMessage }, tabs: { get } })
    return sendMessage
  }

  it('gilt als gesendet, wenn Thunderbird die Kennung der Nachricht nennt', async () => {
    // Das Verfassen-Fenster kann noch offen sein, etwa für die Kopie im Gesendet-Ordner
    const sendMessage = stubSend({ mode: 'sendNow', headerMessageId: 'a@example.com' }, true)
    await expect(sendMail(7)).resolves.toBeUndefined()
    expect(sendMessage).toHaveBeenCalledWith(7)
  })

  it('gilt als gesendet, wenn sich das Verfassen-Fenster geschlossen hat', async () => {
    stubSend({ mode: 'sendLater', messages: [] }, false)
    await expect(sendMail(7)).resolves.toBeUndefined()
  })

  it('glaubt einer Erfolgsmeldung ohne Kennung bei offenem Fenster nicht', async () => {
    stubSend({ mode: 'sendNow', messages: [] }, true)
    await expect(sendMail(7, 'now', 50)).rejects.toThrow('nicht gesendet')
  })

  it('legt die Mail auf Wunsch in den Postausgang', async () => {
    const sendMessage = stubSend({ mode: 'sendLater', messages: [] }, false)
    await sendMail(7, 'later')
    expect(sendMessage).toHaveBeenCalledWith(7, { mode: 'sendLater' })
  })
})

describe('loadComposeMail', () => {
  it('nennt die Original-Mail bei Antworten und Weiterleitungen', async () => {
    stubComposeDetails({ type: 'reply', relatedMessageId: 12, subject: 'Re: Zahlen' })
    expect(await loadComposeMail(7)).toMatchObject({ originalMessageId: 12, subject: 'Re: Zahlen' })
  })

  it('liest Priorität und Lesebestätigung', async () => {
    stubComposeDetails({ priority: 'low', returnReceipt: true })
    expect((await loadComposeMail(7)).options).toEqual({ priority: 'low', returnReceipt: true })

    stubComposeDetails({})
    expect((await loadComposeMail(7)).options).toEqual({ priority: 'normal', returnReceipt: false })
  })

  it('nimmt bei einem Entwurf nicht den Entwurf selbst als Original-Mail', async () => {
    stubComposeDetails({ type: 'draft', relatedMessageId: 12 })
    expect(await loadComposeMail(7)).toMatchObject({ originalMessageId: null })
  })
})

describe('openNewMail', () => {
  const mail = {
    html: '',
    isPlainText: false,
    subject: 'Offerte',
    originalMessageId: null,
    identityId: 'id1',
    recipients: { to: ['anna@example.com'], cc: [], bcc: [] },
    options: { priority: 'high', returnReceipt: true } as const,
  }

  it('nimmt Anhänge mit', async () => {
    const beginNew = vi.fn(async () => undefined)
    vi.stubGlobal('messenger', { compose: { beginNew } })
    const file = new File(['x'], 'plan.pdf')

    await openNewMail(mail, '<p>Text</p>', [file])

    expect(beginNew).toHaveBeenCalledWith(expect.objectContaining({ attachments: [{ file }] }))
  })

  it('übernimmt Empfänger, Betreff und Absender', async () => {
    const beginNew = vi.fn(async () => undefined)
    vi.stubGlobal('messenger', { compose: { beginNew } })

    await openNewMail(mail, '<p>Text</p>')

    expect(beginNew).toHaveBeenCalledWith({
      to: ['anna@example.com'],
      cc: [],
      bcc: [],
      subject: 'Offerte',
      priority: 'high',
      returnReceipt: true,
      identityId: 'id1',
      isPlainText: false,
      body: '<p>Text</p>',
    })
  })
})

describe('onBeforeSend', () => {
  type Details = { deliveryFormat?: string; body?: string; isPlainText?: boolean }
  type BeforeSend = (tab: { id: number }, details: Details) => unknown

  function stubBeforeSend(decision: BeforeSendDecision) {
    let registered: BeforeSend | null = null
    const addListener = vi.fn((listener: BeforeSend) => {
      registered = listener
    })
    vi.stubGlobal('messenger', { compose: { onBeforeSend: { addListener } } })
    const rule = vi.fn(async () => decision)
    onBeforeSend(rule)
    return { rule, send: (details: Details) => registered?.({ id: 3 }, details) }
  }

  it('gibt eine gewünschte Änderung des Versandformats an Thunderbird zurück', async () => {
    const { send } = stubBeforeSend({ deliveryFormat: 'both' })

    expect(await send({ deliveryFormat: 'auto' })).toEqual({ details: { deliveryFormat: 'both' } })
  })

  it('lässt die Mail unverändert, wenn keine Änderung nötig ist', async () => {
    const { send } = stubBeforeSend({})

    expect(await send({ deliveryFormat: 'plaintext' })).toEqual({})
  })

  it('bricht das Senden ab, wenn die Regel es verlangt', async () => {
    const { send } = stubBeforeSend({ cancel: true })

    expect(await send({ deliveryFormat: 'auto' })).toEqual({ cancel: true })
  })

  it('reicht Fenster, Mailtext und Versandformat an die Regel weiter', async () => {
    const { rule, send } = stubBeforeSend({})

    await send({ deliveryFormat: 'html', body: '<p>Hallo</p>' })
    expect(rule).toHaveBeenCalledWith({
      composeTabId: 3,
      deliveryFormat: 'html',
      html: '<p>Hallo</p>',
    })

    await send({ isPlainText: true })
    expect(rule).toHaveBeenLastCalledWith(expect.objectContaining({ html: null }))
  })
})

describe('applyComposeBody', () => {
  it('schreibt nur den HTML-Mailtext ins Verfassen-Fenster zurück', async () => {
    const setComposeDetails = vi.fn(async () => undefined)
    vi.stubGlobal('messenger', { compose: { setComposeDetails } })

    await applyComposeBody(7, '<html><body><p>Neu</p></body></html>')

    expect(setComposeDetails).toHaveBeenCalledWith(7, {
      body: '<html><body><p>Neu</p></body></html>',
    })
  })
})
