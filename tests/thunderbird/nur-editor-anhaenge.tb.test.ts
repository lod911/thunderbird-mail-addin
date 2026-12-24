// S7.7 im echten Thunderbird: Die gesendete Mail enthält genau die Anhänge, die der Editor zeigt.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { mimeParts } from './mime'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

const MESSAGE_ID = 'einfache-mail@example.com'
/** Kein Text: Ein falsch umgewandeltes Byte fiele auf */
const PLAN = {
  name: 'plan.bin',
  content: Buffer.from(Array.from({ length: 3000 }, (_, index) => index % 256)),
}
const NUMBERS = {
  name: 'Übersicht & Zahlen 2026.csv',
  content: Buffer.from('Grösse;12\r\nö;3\r\n'),
}
const NOTES = { name: 'notizen.txt', content: Buffer.from('Notizen\r\n') }

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.useSmtpServer(smtp.port)
  await mail.setWorkMode('editorOnly')
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
beforeEach(async () => {
  await mail.showMail(MESSAGE_ID)
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
})
afterEach(async () => {
  await mail.closeAll()
})

/** Sendet und liefert die Anhänge der Mail, die beim Server ankam. */
async function send() {
  const before = smtp.received.length
  expect(await mail.clickSend()).toBeNull()
  expect(smtp.received).toHaveLength(before + 1)
  return mimeParts(smtp.received.at(-1) ?? '')
    .filter(({ fileName }) => fileName !== null)
    .map(({ fileName, content }) => ({ name: fileName, content }))
}

it('sendet genau die angezeigten Anhänge mit unverändertem Inhalt', async () => {
  expect(await mail.editorAttachments()).toEqual([])

  await mail.chooseAttachments([PLAN, NUMBERS])
  await mail.chooseAttachments([NOTES])
  expect(await mail.editorAttachments()).toEqual([
    'plan.bin | 3 KB',
    'Übersicht & Zahlen 2026.csv | 1 KB',
    'notizen.txt | 1 KB',
  ])
  await mail.removeAttachment('notizen.txt')
  expect(await mail.editorAttachments()).toHaveLength(2)
  expect(await mail.composeAttachments()).toEqual([PLAN.name, NUMBERS.name])
  // Das versteckte Fenster darf beim Anhängen den Fokus nicht holen
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  await mail.screenshotEditor('anhaenge')

  await mail.typeInEditor('Im Anhang.')

  expect(await send()).toEqual([PLAN, NUMBERS])
  expect(smtp.received.at(-1)).toContain('Im Anhang.')
})

it('hält Dateien mit gleichem Namen auseinander und zeigt auch, was Thunderbird anhängt', async () => {
  const newer = { ...NOTES, content: Buffer.from('Neuere Notizen\r\n') }
  await mail.chooseAttachments([NOTES])
  await mail.chooseAttachments([newer])

  await mail.attachInCompose('fremd.txt')

  expect(await mail.editorAttachments()).toEqual([
    'notizen.txt | 1 KB',
    'notizen.txt | 1 KB',
    // Ohne Angabe von Thunderbird bleibt die Grösse weg
    'fremd.txt',
  ])
  expect(await send()).toEqual([
    NOTES,
    newer,
    { name: 'fremd.txt', content: Buffer.from('fremd.txt') },
  ])
})

it('sendet nicht, solange eine Datei fehlt', async () => {
  await mail.chooseAttachments([NOTES], { vanish: true })
  expect(await mail.editorAttachments()).toEqual(['notizen.txt | nicht angehängt'])

  expect(await mail.clickSend()).toContain('«notizen.txt» liess sich nicht anhängen')

  await mail.removeAttachment('notizen.txt')
  expect(await send()).toEqual([])
})

it('bleibt offen, wenn eine Datei neben dem Textfeld landet, und nimmt sie auf dem Kopf an', async () => {
  for (const selector of ['.status-bar', '.document', '.mail-header']) {
    await mail.dropOnEditor(selector, 'gezogen.txt')
  }

  expect(await mail.editorHeader()).not.toBeNull()
  expect(await mail.editorAttachments()).toEqual(['gezogen.txt | 1 KB'])
})
