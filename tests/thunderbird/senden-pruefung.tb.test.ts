// S7.5 im echten Thunderbird: Was vor dem Senden aus dem Editor gefragt wird, und «Später senden».
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer
let sentBefore = 0

const CLICK_SEND = `
  const { messageManager } = editorWindows()[0].document.getElementById('requestFrame');
  const click = "content.document.querySelector('button.send').click();";
  messageManager.loadFrameScript('data:,' + encodeURIComponent(click), false);
`
const KEY_CONTROL = '\uE009'

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.useSmtpServer(smtp.port)
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.setWorkMode('editorOnly', { sendCheck: 'all' })
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
beforeEach(async () => {
  sentBefore = smtp.received.length
  await mail.showMail('einfache-mail@example.com')
  await mail.watchCompose()
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
})
afterEach(async () => {
  await mail.closeAll()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const sentNow = () => smtp.received.slice(sentBefore)

async function expectSentUnseen(): Promise<void> {
  expect(await mail.waitForSent()).toBeNull()
  expect(await mail.composeWasVisible()).toBe(false)
  expect(sentNow()).toHaveLength(1)
}

describe('Thunderbird hat den Text verändert', () => {
  beforeEach(async () => {
    await mail.typeInEditor('Preis 100 Franken')
    await mail.tamperComposeBody('100', '200')
    await mail.clickInEditor('button.send')
    await pause(1000)
  })

  it('zeigt den Unterschied und sendet nach «Abbrechen» nichts', async () => {
    expect(await mail.editorText('dialog[open] h1')).toContain('Thunderbird hat deinen Text')
    expect(await mail.editorText('.diff .removed mark')).toBe('100')
    expect(await mail.editorText('.diff .added mark')).toBe('200')
    await mail.screenshotEditor('abweichung')

    await mail.answerQuestion('Abbrechen')

    expect((await mail.editorSnapshot()).ownText).toContain('Preis 100 Franken')
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
    expect(sentNow()).toEqual([])
  })

  it('sendet nach «Trotzdem senden» genau, was im Diff stand', async () => {
    await mail.answerQuestion('Trotzdem senden')

    await expectSentUnseen()
    expect(sentNow()[0]).toContain('Preis 200 Franken')
    expect(sentNow()[0]).not.toContain('Preis 100 Franken')
  })
})

it('zeigt Funde im Editor statt in einem eigenen Fenster und fragt nur einmal', async () => {
  await mail.setEditorHtml('<table width="900"><tbody><tr><td>Zahlen</td></tr></tbody></table>')
  await mail.clickInEditor('button.send')
  await pause(1000)
  expect(await mail.editorText('.check-findings')).toContain('900 Pixel')
  expect(await mail.editorWindowCount()).toBe(1)

  await mail.answerQuestion('Zurück zur Mail')
  expect(sentNow()).toEqual([])

  await mail.clickInEditor('button.send')
  await pause(1000)
  await mail.answerQuestion('Trotzdem senden')
  await expectSentUnseen()
})

it('erinnert an einen vergessenen Anhang; danach geht es im Editor weiter', async () => {
  await mail.typeInEditor('Die Zahlen findest du im Anhang.')
  await pause(2500)

  const prompts = await mail.answerPrompts('cancel', CLICK_SEND)

  expect(prompts).toHaveLength(1)
  expect(prompts[0]?.text).toContain('Anhang')
  expect(prompts[0]?.composeVisible).toBe(true)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect(await mail.editorText('.message.error')).toContain('nicht gesendet')
  expect(sentNow()).toEqual([])
})

it('sendet mit Ctrl+Enter, und zwar nur einmal', async () => {
  await mail.typeInEditor('Danke, passt so.')
  await mail.pressKeysInEditor([KEY_ENTER, KEY_ENTER], KEY_CONTROL)

  await expectSentUnseen()
})

it('legt die Mail mit «Später senden» in den Postausgang, auch mit Verbindung', async () => {
  await mail.typeInEditor('Danke, das reicht morgen.')
  await mail.runCommand('Später senden')

  expect(await mail.waitForSent()).toBeNull()
  expect(sentNow()).toEqual([])
  expect(await mail.lastOutboxSource()).toContain('Danke, das reicht morgen.')
})
