// S7.2, S7.6 im echten Thunderbird: Mit einer Mail im Editor lässt sich Thunderbird normal beenden.
import { afterEach, beforeEach, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

beforeEach(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.setWorkMode('editorOnly')
  await mail.showMail('einfache-mail@example.com')
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
  await mail.typeInEditor('Danke, passt so.')
  await new Promise((resolve) => setTimeout(resolve, 2000))
})
afterEach(async () => {
  await tb?.stop()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Beantwortet die Frage im Editor; danach gibt es womöglich kein Thunderbird mehr. */
async function answerAndWait(label: string): Promise<void> {
  expect(await mail.editorText('dialog[open] h1')).toBe('Entwurf speichern?')
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  await mail.answerQuestion(label).catch(() => undefined)
  await pause(5000)
}

it('fragt beim Beenden im Editor und beendet sich nach «Verwerfen»', async () => {
  await mail.quit()
  expect(tb.hasExited()).toBe(false)
  await answerAndWait('Verwerfen')

  expect(tb.hasExited()).toBe(true)
})

it('beendet sich nach «Entwurf speichern»', async () => {
  await mail.quit()
  await answerAndWait('Entwurf speichern')

  expect(tb.hasExited()).toBe(true)
})

it('bleibt nach «Weiterschreiben» offen, auch wenn die Mail später zugeht', async () => {
  await mail.quit()
  await mail.answerQuestion('Weiterschreiben')
  await mail.closeEditorByX()
  await answerAndWait('Verwerfen')

  expect(tb.hasExited()).toBe(false)
  expect(await mail.editorWindowCount()).toBe(0)
})

it('beendet sich mit zwei offenen Mails nach zwei Fragen', async () => {
  await mail.showMail('einfache-mail@example.com')
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(2)
  await mail.quit()

  await mail.answerQuestion('Verwerfen').catch(() => undefined)
  await pause(1500)
  await mail.answerQuestion('Verwerfen').catch(() => undefined)
  await pause(5000)

  expect(tb.hasExited()).toBe(true)
})

it('beendet sich auch, wenn zuerst das Hauptfenster und dann der Editor zugeht', async () => {
  // Wie bei einem Verfassen-Fenster bleibt die offene Mail stehen, wenn das Hauptfenster zugeht
  await mail.closeMainThenEditor()
  await answerAndWait('Verwerfen')

  expect(tb.hasExited()).toBe(true)
})
