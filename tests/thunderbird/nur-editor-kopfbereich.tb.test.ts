// S7.3 im echten Thunderbird: Absender, Empfänger und Betreff im Editor sind ausgefüllt und
// stehen geändert in der gesendeten Mail.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

const SIMPLE = 'einfache-mail@example.com'
const SEVERAL = 'mehrere-empfaenger@example.com'
const BEN = 'Ben Muster <ben.muster@example.com>'
const CLUB = 'Verein Beispiel <verein@example.com>'
const WITH_BCC = 'Archiv Beispiel <archiv@example.com>'

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.importMail('mehrere-empfaenger.eml', 'Testmails')
  await mail.useSmtpServer(smtp.port)
  await mail.setWorkMode('editorOnly')
  await mail.addIdentity({
    name: 'Verein Beispiel',
    email: 'verein@example.com',
    signature: 'Verein Beispiel<br>Vorstand',
  })
  await mail.addIdentity({
    name: 'Archiv Beispiel',
    email: 'archiv@example.com',
    signature: '',
    bcc: 'ablage@example.com',
  })
  await mail.addIdentity({
    name: 'Kanzlei Beispiel',
    email: 'kanzlei@example.com',
    signature: 'Kanzlei Beispiel',
    isSignatureBelow: true,
  })
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

async function respond(choose: string, messageId = SIMPLE): Promise<void> {
  await mail.showMail(messageId)
  await mail.respondFromHeader(choose)
  expect(await mail.waitForEditor()).toBe(1)
}

/** Kopfzeile der zuletzt gesendeten Mail, Umbrüche zusammengefügt */
function sentHeader(name: string): string | undefined {
  const [head = ''] = (smtp.received.at(-1) ?? '').split('\r\n\r\n')
  const lines = head.replace(/\r\n[ \t]+/g, ' ').split('\r\n')
  return lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2)
}

/** HTML-Teil der zuletzt gesendeten Mail; Thunderbird bricht lange Zeilen um */
function sentHtml(): string {
  const [, html = ''] = (smtp.received.at(-1) ?? '').split('Content-Type: text/html')
  return html.replace(/\s+/g, ' ')
}

/** Sendet und prüft, dass genau eine Mail beim Server ankam. */
async function send(): Promise<void> {
  const before = smtp.received.length
  expect(await mail.clickSend()).toBeNull()
  expect(smtp.received).toHaveLength(before + 1)
}

describe('Ausgefüllter Kopfbereich', () => {
  it('Antwort: Absender, Empfänger und Betreff; der Cursor steht im Text', async () => {
    await respond('Antworten')

    expect(await mail.editorHeader()).toEqual({
      sender: BEN,
      senders: [BEN, CLUB, WITH_BCC, 'Kanzlei Beispiel <kanzlei@example.com>'],
      to: ['Anna Beispiel <anna.beispiel@example.com>'],
      cc: null,
      bcc: null,
      subject: 'Re: Projekt Beispiel',
      focus: 'editing-area',
    })
  })

  it('Allen antworten: auch die übrigen Empfänger', async () => {
    await respond('Allen antworten', SEVERAL)

    const header = await mail.editorHeader()
    expect([...(header?.to ?? []), ...(header?.cc ?? [])].sort()).toEqual([
      '"Muster, Carla" <carla@example.com>',
      'Anna Beispiel <anna.beispiel@example.com>',
      'beat@example.com',
    ])
    expect(header?.subject).toBe('Re: Sitzung im Januar')
  })

  it('Weiterleitung: ohne Empfänger, der Cursor steht im Feld «An»', async () => {
    await respond('Weiterleiten')

    expect(await mail.editorHeader()).toMatchObject({
      to: [],
      subject: 'Fwd: Projekt Beispiel',
      focus: 'An',
    })
  })
})

describe('Geänderter Kopfbereich', () => {
  it('steht laufend im Verfassen-Fenster und danach in der gesendeten Mail', async () => {
    await respond('Antworten')
    await mail.typeInHeader('Betreff', 'Neuer Betreff', { replace: true })
    await mail.typeInHeader('Cc', `beat@example.com${KEY_ENTER}`)
    await mail.typeInHeader('Bcc', `"Muster, Carla" <carla@example.com>${KEY_ENTER}`)

    expect(await mail.editorTitle()).toContain('Neuer Betreff')
    expect(await mail.composeHeader()).toEqual({
      to: 'Anna Beispiel <anna.beispiel@example.com>',
      cc: 'beat@example.com',
      bcc: '"Muster, Carla" <carla@example.com>',
      subject: 'Neuer Betreff',
    })

    await mail.typeInEditor('Danke.')
    await send()
    expect(sentHeader('Subject')).toBe('Neuer Betreff')
    expect(sentHeader('To')).toBe('Anna Beispiel <anna.beispiel@example.com>')
    expect(sentHeader('Cc')).toBe('beat@example.com')
    expect(sentHeader('Bcc')).toBeUndefined()
    expect(sentHeader('In-Reply-To')).toBe(`<${SIMPLE}>`)
    expect(smtp.envelopes.at(-1)?.sort()).toEqual([
      'anna.beispiel@example.com',
      'beat@example.com',
      'carla@example.com',
    ])
    expect(smtp.received.at(-1)).toContain('Danke.')
  })

  it('nimmt bei der Weiterleitung auch einen erst getippten Empfänger mit', async () => {
    await respond('Weiterleiten')
    await mail.pressKeysInEditor([...'carla@example.com'])

    await send()

    expect(sentHeader('To')).toBe('carla@example.com')
  })

  it('sendet nicht mit ungültiger Adresse, nach der Korrektur schon', async () => {
    await respond('Antworten')
    // Nicht «carla@»: An sie ging schon eine Mail, Thunderbird hat ihre Adresse also gesammelt
    await mail.typeInHeader('Cc', `niemand@${KEY_ENTER}`)
    const before = smtp.received.length

    expect(await mail.clickSend()).toContain('«niemand@» ist keine gültige Adresse')
    expect(smtp.received).toHaveLength(before)

    await mail.editorPage(
      `content.document.querySelector('.recipient.invalid .recipient-remove').click();`,
    )
    await send()
    expect(sentHeader('Cc')).toBeUndefined()
  })

  it('gilt beim Schliessen als Änderung und wandert in eine neue Mail mit', async () => {
    await respond('Antworten')
    await mail.typeInHeader('Betreff', 'Anderer Betreff', { replace: true })
    await mail.typeInHeader('Cc', 'beat@example.com')

    await mail.closeCompose()
    expect(await mail.editorText('dialog[open] h1')).toContain('geschlossen')
    await mail.answerQuestion('Als neue Mail öffnen')
    await mail.waitForCompose()

    expect(await mail.composeHeader()).toEqual({
      to: 'Anna Beispiel <anna.beispiel@example.com>',
      cc: 'beat@example.com',
      bcc: '',
      subject: 'Anderer Betreff',
    })
  })
})

describe('Absenderwechsel', () => {
  it('tauscht die Signatur, behält den eigenen Text und lässt sich senden', async () => {
    await respond('Antworten')
    await mail.typeInEditor('Danke, passt so.')

    await mail.chooseSender('verein@example.com')

    const { ownText } = await mail.editorSnapshot()
    expect(ownText).toContain('Danke, passt so.')
    expect(ownText).toContain('Vorstand')
    expect(ownText).not.toContain('Beispielstrasse 1')
    expect((await mail.editorHeader())?.focus).toBe('Absender')

    await send()
    const source = smtp.received.at(-1)
    expect(sentHeader('From')).toBe(CLUB)
    expect(source).toContain('Danke, passt so.')
    expect(source).toContain('Vorstand')
    expect(source).not.toContain('Beispielstrasse 1')
  })

  it('klappt auch, wenn der Text schon im Verfassen-Fenster steht, und hält es aktuell', async () => {
    await respond('Antworten')
    await mail.typeInEditor('Danke, passt so.')
    // So lange braucht der Editor, bis er den Text hinübergeschrieben hat
    await new Promise((resolve) => setTimeout(resolve, 2000))
    expect(await mail.composeBodyHtml()).toContain('Danke, passt so.')
    await mail.focusEditor()

    await mail.chooseSender('verein@example.com')
    // Das versteckte Fenster darf beim Wechsel den Fokus nicht holen
    expect(await mail.editorPage<boolean>('return content.document.hasFocus();')).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const inCompose = await mail.composeBodyHtml()
    expect(inCompose.match(/Vorstand/g)).toHaveLength(1)
    expect(inCompose).not.toContain('Beispielstrasse 1')

    await mail.typeInEditor(' Bis bald.')

    await send()
    const html = sentHtml()
    expect(html).toContain('Danke, passt so. Bis bald.')
    expect(html.match(/Vorstand/g)).toHaveLength(1)
    expect(html).not.toContain('Beispielstrasse 1')
  })

  it('übernimmt eine Signatur unter dem Zitat und wieder zurück', async () => {
    await respond('Antworten')
    await mail.typeInEditor('Danke, passt so.')

    await mail.chooseSender('kanzlei@example.com')
    const { ownText, originalText } = await mail.editorSnapshot()
    expect(ownText).toBe('Danke, passt so.')
    expect(originalText).toContain('Kanzlei Beispiel')

    await mail.chooseSender('ben.muster@example.com')
    const back = await mail.editorSnapshot()
    expect(back.ownText).toContain('Beispielstrasse 1')
    expect(back.originalText).not.toContain('Kanzlei Beispiel')

    await mail.chooseSender('kanzlei@example.com')
    await send()
    expect(sentHtml()).toMatch(/Danke, passt so\..*<\/blockquote>.*Kanzlei Beispiel/)
    expect(sentHtml()).not.toMatch(/Beispielstrasse 1/)
  })

  it('zeigt feste Bcc-Empfänger des neuen Absenders und entfernt dessen fehlende Signatur', async () => {
    await respond('Weiterleiten')
    await mail.typeInHeader('An', `carla@example.com${KEY_ENTER}`)

    await mail.chooseSender('archiv@example.com')

    expect(await mail.editorHeader()).toMatchObject({
      to: ['carla@example.com'],
      bcc: ['ablage@example.com'],
    })
    expect((await mail.editorSnapshot()).ownText).not.toContain('Beispielstrasse 1')
    await send()
    expect(smtp.envelopes.at(-1)?.sort()).toEqual(['ablage@example.com', 'carla@example.com'])
  })
})
