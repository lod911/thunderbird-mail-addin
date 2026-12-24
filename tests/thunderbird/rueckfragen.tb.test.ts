// S7.2 im echten Thunderbird: Fragt Thunderbird etwas zu einer versteckten Mail, ist sie so lange
// zu sehen. Danach geht es im Editor weiter.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const TEXT = 'Danke, passt so.'

// Das Menü «Beenden» fragt zuerst alle Fenster; hier nur das. Ganz beenden: beenden.tb.test.ts
// Sonst fragt der Editor selbst. Hier hängt er; beim zweiten Versuch springt Thunderbird ein.
const ASK_TO_QUIT_WHILE_STUCK = `
  const { messageManager } = editorWindows()[0].document.getElementById('requestFrame');
  const block = 'const end = Date.now() + 4000; while (Date.now() < end);';
  messageManager.loadFrameScript('data:,' + encodeURIComponent(block), false);
  const askToQuit = () => {
    const cancel = Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool);
    Services.obs.notifyObservers(cancel, 'quit-application-requested');
  };
  timers.setTimeout(askToQuit, 300);
  timers.setTimeout(askToQuit, 1000);
`
const CLICK_SEND = `
  const { messageManager } = editorWindows()[0].document.getElementById('requestFrame');
  const click = "content.document.querySelector('button.send').click();";
  messageManager.loadFrameScript('data:,' + encodeURIComponent(click), false);
`

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.setWorkMode('editorOnly')
})
afterAll(async () => {
  await tb?.stop()
})
beforeEach(async () => {
  await mail.showMail('einfache-mail@example.com')
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
  await mail.typeInEditor(TEXT)
})
afterEach(async () => {
  await mail.closeAll()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

it('zeigt die Mail beim Beenden, wenn der Editor hängt, und versteckt sie nach «Abbrechen» wieder', async () => {
  await pause(2000)
  const prompts = await mail.answerPrompts('cancel', ASK_TO_QUIT_WHILE_STUCK, 6000)

  expect(prompts).toHaveLength(1)
  expect(prompts[0]?.composeVisible).toBe(true)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect((await mail.editorSnapshot()).ownText).toContain(TEXT)
})

it('speichert sie dabei auf Wunsch als Entwurf und schliesst beide Fenster', async () => {
  await pause(2000)
  const prompts = await mail.answerPrompts('accept', ASK_TO_QUIT_WHILE_STUCK, 7000)

  expect(prompts).toHaveLength(1)
  expect(await mail.composeWindows()).toEqual({ open: 0, visible: 0 })
  expect(await mail.editorWindowCount()).toBe(0)
  expect(await mail.lastDraftSource()).toContain(TEXT)
})

it('zeigt die Frage nach dem fehlenden Betreff; danach schreibt man im Editor weiter', async () => {
  await mail.setComposeSubject('')
  const prompts = await mail.answerPrompts('cancel', CLICK_SEND)

  expect(prompts).toHaveLength(1)
  expect(prompts[0]?.composeVisible).toBe(true)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect(await mail.editorText('.message.error')).toContain('nicht gesendet')
})

it('kommt auch dann weiter, wenn Thunderbird auf das Senden nie antwortet', async () => {
  await mail.stallSending()
  await mail.clickInEditor('button.send')
  await pause(1500)
  await mail.clickInEditor('button.cancel')
  await pause(1500)

  expect(await mail.editorWindowCount()).toBe(0)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  expect(await mail.composeBodyHtml()).toContain(TEXT)
})
