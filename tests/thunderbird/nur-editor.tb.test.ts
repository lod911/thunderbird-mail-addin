// S7.1 im echten Thunderbird: Bei der Arbeitsweise «Nur Editor» bleibt das Verfassen-Fenster
// versteckt und erscheint, sobald der Editor ohne Senden verschwindet. Senden: siehe
// nur-editor-senden.tb.test.ts
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const MESSAGE_ID = 'einfache-mail@example.com'

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

async function respond(choose = 'Antworten'): Promise<void> {
  await mail.showMail(MESSAGE_ID)
  await mail.watchCompose()
  await mail.respondFromHeader(choose)
  expect(await mail.waitForEditor()).toBe(1)
}

describe('Arbeitsweise «Editor und Verfassen-Fenster»', () => {
  beforeAll(() => mail.setWorkMode('sideBySide'))

  it('zeigt das Verfassen-Fenster wie bisher, mit «Übernehmen» im Editor', async () => {
    await respond()

    // Gegenprobe: Die Beobachtung erkennt ein sichtbares Fenster
    expect(await mail.composeWasVisible()).toBe(true)
    expect(await mail.editorText('button.apply')).toBe('Übernehmen')
    expect(await mail.editorText('button.send')).toBeNull()
    expect(await mail.clickApply()).toBeNull()
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  })
})

describe('Arbeitsweise «Nur Editor»', () => {
  beforeAll(() => mail.setWorkMode('editorOnly'))

  it('leitet versteckt weiter, auch nach dem Schlaf des Hintergrundskripts', async () => {
    await mail.stopBackground()
    await respond('Weiterleiten')

    expect(await mail.editorText('button.send')).toBe('Senden')
    expect(await mail.composeWasVisible()).toBe(false)
    expect((await mail.composeFields()).subject).toMatch(/^Fwd: /)
  })

  it('lässt kein verstecktes Fenster zurück, wenn der Editor zugeht, auch nach dem Schlaf', async () => {
    await respond()
    expect(await mail.composeWasVisible()).toBe(false)
    await mail.stopBackground()

    await mail.killEditor()
    await new Promise((resolve) => setTimeout(resolve, 1500))

    // Unverändert: Es gibt nichts, wonach Thunderbird fragen müsste
    expect(await mail.composeWindows()).toEqual({ open: 0, visible: 0 })
  })

  it('lässt beim Ausschalten des Add-ins keine Mail versteckt zurück', async () => {
    await respond()
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })

    await mail.restartAddon()

    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  })
})
