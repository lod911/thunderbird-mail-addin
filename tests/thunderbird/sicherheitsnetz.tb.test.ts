// S7.2 im echten Thunderbird: Eine Mail hängt nie unbemerkt in einem versteckten
// Verfassen-Fenster. Verschwindet der Editor, erscheint sie mit dem ganzen Text.
// Fragt Thunderbird etwas: siehe rueckfragen.tb.test.ts. Gewolltes Schliessen: schliessen.tb.test.ts
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const TEXT = 'Danke, passt so.'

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

/** Genug, damit der Editor den Text ins versteckte Fenster geschrieben hat. */
const settle = () => pause(2000)

async function expectShownWithText(): Promise<void> {
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  const html = await mail.composeBodyHtml()
  expect(html).toContain(TEXT)
  expect(html).toContain('Anna Beispiel')
  expect(await mail.composeShownHint()).toContain('Der Linus-Editor ist geschlossen')
}

it('schreibt laufend mit, ohne beim Tippen zu stören', async () => {
  await mail.focusEditor()
  expect(await mail.editorHasFocus()).toBe(true)
  await settle()

  expect(await mail.composeBodyHtml()).toContain(TEXT)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect(await mail.editorHasFocus()).toBe(true)
})

it('zeigt sie nach einem Absturz des Editors', async () => {
  await settle()
  await mail.crashEditor()

  await expectShownWithText()
})

it('zeigt sie beim Ausschalten des Add-ins', async () => {
  await settle()
  await mail.restartAddon()

  await expectShownWithText()
})
