// S7.7 im echten Thunderbird: Anhänge einer Weiterleitung, und was nach dem Schliessen von Editor
// oder Verfassen-Fenster davon übrig ist.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type MimePart, mimeParts } from './mime'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

const MESSAGE_ID = 'mit-anhaengen@example.com'
/** Anhang der Fixture mit-anhaengen.eml; daneben enthält sie intern.bin */
const OFFER = { name: 'offerte.pdf', content: Buffer.from('%PDF-Beispiel\r\nOfferte Beispiel\0') }
const NOTES = { name: 'notizen.txt', content: Buffer.from('Notizen\r\n') }

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('mit-anhaengen.eml', 'Testmails')
  await mail.useSmtpServer(smtp.port)
  await mail.setWorkMode('editorOnly')
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
beforeEach(async () => {
  await mail.showMail(MESSAGE_ID)
  await mail.respondFromHeader('Weiterleiten')
  expect(await mail.waitForEditor()).toBe(1)
  await mail.typeInHeader('An', `carla@example.com${KEY_ENTER}`)
})
afterEach(async () => {
  await mail.closeAll()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const namesInEditor = async () =>
  (await mail.editorAttachments()).map((entry) => entry.split(' | ')[0])

it('zeigt die Anhänge der Original-Mail ohne das Bild im Text; entfernte fehlen beim Senden', async () => {
  expect(await namesInEditor()).toEqual(['offerte.pdf', 'intern.bin'])

  await mail.removeAttachment('intern.bin')
  await mail.chooseAttachments([NOTES])
  expect(await mail.clickSend()).toBeNull()

  const parts = mimeParts(smtp.received.at(-1) ?? '')
  const isEmbedded = ({ headers }: MimePart) => headers.has('content-id')
  const attached = parts.filter((part) => part.fileName !== null && !isEmbedded(part))
  expect(attached.map(({ fileName, content }) => ({ name: fileName, content }))).toEqual([
    OFFER,
    NOTES,
  ])
  const embedded = parts.filter(isEmbedded)
  expect(embedded).toHaveLength(1)
  expect(embedded[0]?.headers.get('content-type')).toContain('image/png')
})

it('speichert sie im Entwurf mit; danach gilt die Mail als unverändert', async () => {
  await mail.removeAttachment('intern.bin')
  await mail.chooseAttachments([NOTES])

  await mail.clickInEditor('button.draft')
  await pause(1500)
  const parts = mimeParts(await mail.lastDraftSource())
  const names = parts.map(({ fileName }) => fileName).filter((name) => name?.match(/pdf|txt|bin/))
  expect(names).toEqual([OFFER.name, NOTES.name])

  await mail.clickInEditor('button.cancel')
  await pause(1500)
  expect(await mail.editorWindowCount()).toBe(0)
  expect(await mail.composeWindows()).toEqual({ open: 0, visible: 0 })
})

it('zeigt beim Wechsel dieselben Anhänge im Verfassen-Fenster', async () => {
  await mail.removeAttachment('offerte.pdf')
  await mail.chooseAttachments([NOTES])

  await mail.runCommand('Im Thunderbird-Fenster weiterschreiben')
  await pause(1500)

  expect(await mail.editorWindowCount()).toBe(0)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  expect(await mail.composeAttachments()).toEqual(['intern.bin', NOTES.name])
})

it('nimmt sie in eine neue Mail mit, wenn das Verfassen-Fenster schon zu ist', async () => {
  await mail.removeAttachment('intern.bin')
  await mail.chooseAttachments([NOTES])
  // Steht noch aus: Der Editor bleibt darum offen und bietet die neue Mail an
  await mail.chooseAttachments([{ ...NOTES, name: 'geloescht.txt' }], { vanish: true })

  await mail.closeCompose()
  expect(await mail.editorText('dialog[open] h1')).toContain('geschlossen')
  await mail.answerQuestion('Als neue Mail öffnen')
  await mail.waitForCompose()

  expect(await mail.composeAttachments()).toEqual(['offerte.pdf', NOTES.name])
  expect(await mail.composeAttachmentContent('offerte.pdf')).toEqual(OFFER.content)
  expect(await mail.editorText('.message.error')).toContain('ohne diese Anhänge: «geloescht.txt»')
})
