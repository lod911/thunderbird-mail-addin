// S7.8 im echten Thunderbird: Priorität, Lesebestätigung und der Wechsel ins Thunderbird-Fenster
// und zurück, ohne dass Text oder Kopfzeilen verloren gehen.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

const TEXT = 'Danke, passt so.'
const THUNDERBIRD_WINDOW = 'Im Thunderbird-Fenster weiterschreiben'

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.useSmtpServer(smtp.port)
  await mail.setWorkMode('editorOnly')
  await mail.addIdentity({
    name: 'Verein Beispiel',
    email: 'verein@example.com',
    signature: '',
    returnReceipt: true,
  })
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

async function reply(): Promise<void> {
  await mail.showMail('einfache-mail@example.com')
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
}

function headerIn(source: string | undefined, name: string): string | undefined {
  const [head = ''] = (source ?? '').split(/\r?\n\r?\n/)
  const lines = head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)
  return lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2)
}

/** Sendet und liefert die Kopfzeile der angekommenen Mail. */
async function send(): Promise<(name: string) => string | undefined> {
  const before = smtp.received.length
  expect(await mail.clickSend()).toBeNull()
  expect(smtp.received).toHaveLength(before + 1)
  return (name) => headerIn(smtp.received.at(-1), name)
}

const shownOptions = () => mail.editorText('.mail-options > button')

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('Optionen', () => {
  it('stehen in der gesendeten Mail, ohne Wahl aber nicht', async () => {
    await reply()
    expect(await shownOptions()).toBe('Optionen')
    const plain = await send()
    expect(plain('X-Priority')).toBeUndefined()
    expect(plain('Disposition-Notification-To')).toBeUndefined()

    await reply()
    await mail.chooseMailOption('Höchste')
    await mail.chooseMailOption('Lesebestätigung anfordern')
    expect(await shownOptions()).toBe('Priorität: HöchsteLesebestätigungOptionen')
    expect(await mail.composeOptions()).toEqual({ priority: 'Highest', returnReceipt: true })
    await mail.editorPage(`content.document.querySelector('.mail-options > button').click();`)
    await mail.screenshotEditor('optionen')
    await mail.editorPage(`
      content.browsingContext.top.prefersColorSchemeOverride = 'dark';
      await new Promise((r) => setTimeout(r, 500));
    `)
    await mail.screenshotEditor('optionen-dunkel')
    await mail.editorPage(`content.document.querySelector('.mail-options > button').click();`)

    const sent = await send()
    expect(sent('X-Priority')).toBe('1 (Highest)')
    expect(sent('Disposition-Notification-To')).toBe('Ben Muster <ben.muster@example.com>')
  })

  it('lassen sich zurücknehmen und kommen nach dem Zurücklesen richtig an', async () => {
    await reply()
    await mail.chooseMailOption('Niedrig')
    await mail.chooseMailOption('Lesebestätigung anfordern')
    await mail.reloadEditor()
    expect(await shownOptions()).toBe('Priorität: NiedrigLesebestätigungOptionen')

    await mail.chooseMailOption('Normal')
    await mail.chooseMailOption('Lesebestätigung anfordern')

    const sent = await send()
    expect(sent('X-Priority')).toBeUndefined()
    expect(sent('Disposition-Notification-To')).toBeUndefined()
  })

  it('zeigen die Lesebestätigung, die ein Absender immer verlangt', async () => {
    await reply()

    await mail.chooseSender('verein@example.com')

    expect(await shownOptions()).toBe('LesebestätigungOptionen')
    const sent = await send()
    expect(sent('Disposition-Notification-To')).toBe('Verein Beispiel <verein@example.com>')
  })
})

describe('Im Thunderbird-Fenster weiterschreiben', () => {
  const HEADER = {
    to: 'Anna Beispiel <anna.beispiel@example.com>',
    cc: 'beat@example.com',
    bcc: '',
    subject: 'Neuer Betreff',
  }

  async function expectWholeMailShown(): Promise<void> {
    await pause(1500)
    expect(await mail.editorWindowCount()).toBe(0)
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
    const html = await mail.composeBodyHtml()
    expect(html).toContain(TEXT)
    expect(html).toContain('Anna Beispiel')
  }

  it('nimmt Text und Kopfzeilen mit, auch zurück über «Im Editor bearbeiten»', async () => {
    await reply()
    await mail.typeInHeader('Betreff', HEADER.subject, { replace: true })
    await mail.typeInHeader('Cc', `${HEADER.cc}${KEY_ENTER}`)
    await mail.chooseMailOption('Hoch')
    await mail.chooseMailOption('Lesebestätigung anfordern')
    await mail.typeInEditor(TEXT)

    // Sofort, bevor der Editor den Text von selbst hinübergeschrieben hat
    await mail.chooseMailOption(THUNDERBIRD_WINDOW).catch(() => undefined)
    await expectWholeMailShown()
    expect(await mail.composeHeader()).toEqual(HEADER)
    expect(await mail.composeOptions()).toEqual({ priority: 'High', returnReceipt: true })

    expect(await mail.openEditor('menu')).toBe(1)
    expect((await mail.editorSnapshot()).ownText).toContain(TEXT)
    await mail.typeInEditor(' Bis bald.')
    expect(await mail.clickApply()).toBeNull()

    const source = await mail.sendLater()
    expect(source).toContain(`${TEXT} Bis bald.`)
    expect(headerIn(source, 'Subject')).toBe(HEADER.subject)
    expect(headerIn(source, 'To')).toBe(HEADER.to)
    expect(headerIn(source, 'Cc')).toBe(HEADER.cc)
    expect(headerIn(source, 'In-Reply-To')).toBe('<einfache-mail@example.com>')
    expect(headerIn(source, 'X-Priority')).toBe('2 (High)')
    expect(headerIn(source, 'Disposition-Notification-To')).toContain('ben.muster@example.com')
  })

  it('geht auch über die Befehlspalette, mit einem erst getippten Empfänger', async () => {
    await reply()
    await mail.typeInEditor(TEXT)
    await mail.typeInHeader('Cc', HEADER.cc)

    await mail.runCommand(THUNDERBIRD_WINDOW)

    await expectWholeMailShown()
    expect((await mail.composeHeader()).cc).toBe(HEADER.cc)
  })
})
