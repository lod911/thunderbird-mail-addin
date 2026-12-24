// S7.1 im echten Thunderbird: Der Editor sendet selbst, das Verfassen-Fenster ist nie zu sehen.
// Gesendet wird an einen Testserver auf diesem Rechner; ohne Verbindung in den Postausgang.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

const MESSAGE_ID = 'einfache-mail@example.com'

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.setWorkMode('editorOnly')
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

async function respondHidden(choose = 'Antworten'): Promise<void> {
  await mail.showMail(MESSAGE_ID)
  await mail.watchCompose()
  await mail.respondFromHeader(choose)
  expect(await mail.waitForEditor()).toBe(1)
}

/** Kein Fenster mehr offen, und das Verfassen-Fenster war nie zu sehen. */
async function expectSentUnseen(): Promise<void> {
  expect(await mail.composeWasVisible()).toBe(false)
  expect(await mail.composeWindows()).toEqual({ open: 0, visible: 0 })
}

function expectCompleteReply(source: string | undefined): void {
  expect(source).toContain(`In-Reply-To: <${MESSAGE_ID}>`)
  expect(source).toMatch(new RegExp(`References:[^:]*<${MESSAGE_ID}>`))
  expect(source).toMatch(/Content-Type: multipart\/alternative/i)
  expect(source).toMatch(/Content-Type: text\/plain/i)
  expect(source).toMatch(/Content-Type: text\/html/i)
  expect(source).toContain('Danke, passt so.')
  expect(source).toContain('Anna Beispiel')
}

/** Editor offen, Text da, Meldung im Editor; das Verfassen-Fenster bleibt für den nächsten Versuch. */
async function expectNothingLost(): Promise<void> {
  expect(await mail.editorText('.message.error')).toContain('nicht gesendet')
  expect((await mail.editorSnapshot()).ownText).toContain('Danke, passt so.')
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
}

describe('Senden aus dem Editor', () => {
  it('behält Editor und Text ohne Ausgangsserver, und danach klappt es', async () => {
    await respondHidden()
    await mail.typeInEditor('Danke, passt so.')

    expect(await mail.sendExpectingAlert()).toContain('fehlgeschlagen')
    await expectNothingLost()

    await mail.useSmtpServer(smtp.port)
    expect(await mail.clickSend()).toBeNull()
    expect(smtp.received).toHaveLength(1)
    expectCompleteReply(smtp.received[0])
  })

  it('sendet über den Mailserver und schliesst beide Fenster', async () => {
    const before = smtp.received.length
    await respondHidden()
    await mail.typeInEditor('Danke, passt so.')

    expect(await mail.clickSend()).toBeNull()

    await expectSentUnseen()
    expect(smtp.received).toHaveLength(before + 1)
    expectCompleteReply(smtp.received.at(-1))
  })

  it('behält Editor und Text, wenn der Mailserver ablehnt', async () => {
    smtp.rejectMails(true)
    try {
      await respondHidden()
      await mail.typeInEditor('Danke, passt so.')

      expect(await mail.sendExpectingAlert()).toContain('Der Mail-Server antwortete')
      await expectNothingLost()
    } finally {
      smtp.rejectMails(false)
    }
  })

  it('legt eine Antwort ohne Verbindung vollständig in den Postausgang', async () => {
    await mail.setOffline(true)
    try {
      await respondHidden()
      await mail.typeInEditor('Danke, passt so.')

      expect(await mail.clickSend()).toBeNull()

      await expectSentUnseen()
      expect(await mail.outboxCount()).toBe(1)
      expectCompleteReply(await mail.lastOutboxSource())
    } finally {
      await mail.setOffline(false)
    }
  })

  it('bleibt offen und meldet es, wenn ein Empfänger fehlt', async () => {
    await respondHidden('Weiterleiten')

    expect(await mail.clickSend()).toContain('nicht gesendet')

    expect(await mail.editorWindowCount()).toBe(1)
  })
})
