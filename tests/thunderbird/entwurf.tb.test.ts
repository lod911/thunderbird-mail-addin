// S7.6 im echten Thunderbird: Entwürfe aus dem Editor speichern und später weiterschreiben.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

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
})
afterEach(async () => {
  await mail.closeAll()
  await mail.deleteDrafts()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function saveDraft(): Promise<void> {
  await mail.clickInEditor('button.draft')
  await pause(1500)
  expect(await mail.editorText('.draft-saved')).toMatch(/^Entwurf gespeichert um \d\d:\d\d$/)
  // Dabei erscheint kein weiteres Fenster, und der Editor bleibt offen
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect(await mail.editorWindowCount()).toBe(1)
}

it('ergibt auch nach mehrfachem Speichern einen einzigen, aktuellen Entwurf', async () => {
  await mail.typeInHeader('Betreff', 'Offerte Dach', { replace: true })
  await mail.typeInEditor('Erster Stand.')
  await saveDraft()
  expect(await mail.draftCount()).toBe(1)

  await mail.typeInEditor(' Zweiter Stand.')
  await saveDraft()

  expect(await mail.draftCount()).toBe(1)
  const source = await mail.lastDraftSource()
  expect(source.replace(/\s+/g, ' ')).toContain('Erster Stand. Zweiter Stand.')
  expect(source).toContain('Subject: Offerte Dach')
  expect(source).toContain('Anna Beispiel')

  // Seither ist nichts mehr dazugekommen: keine Frage, der Entwurf bleibt
  await mail.clickInEditor('button.cancel')
  await pause(1500)
  expect(await mail.composeWindows()).toEqual({ open: 0, visible: 0 })
  expect(await mail.draftCount()).toBe(1)
})

it('lässt sich später unverändert weiterschreiben', async () => {
  await mail.typeInEditor('Bis hier.')
  await saveDraft()
  const before = await mail.editorSnapshot()
  await mail.clickInEditor('button.cancel')
  await pause(1500)

  await mail.openLastDraft()
  expect(await mail.waitForEditor()).toBe(1)

  const after = await mail.editorSnapshot()
  // Thunderbird bricht den Quelltext beim Speichern um; am Text ändert das nichts
  expect(visible(after.ownText)).toBe(visible(before.ownText))
  expect(visible(after.originalText)).toBe(visible(before.originalText))
})

const visible = (text: string | null) => text?.replace(/\s+/g, '')

it('verschwindet nach dem Senden', async () => {
  await mail.setOffline(true)
  try {
    await mail.typeInEditor('Jetzt aber.')
    await saveDraft()
    expect(await mail.draftCount()).toBe(1)

    expect(await mail.clickSend()).toBeNull()
    await pause(1000)

    expect(await mail.draftCount()).toBe(0)
    expect(await mail.lastOutboxSource()).toContain('Jetzt aber.')
  } finally {
    await mail.setOffline(false)
  }
})
