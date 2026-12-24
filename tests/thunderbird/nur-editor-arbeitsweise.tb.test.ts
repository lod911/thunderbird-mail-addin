// S7.9 im echten Thunderbird: Wechsel der Arbeitsweise bei offener Mail, und die Grundregel, dass
// eine Mail nie versteckt bleibt, wenn kein Editor kommt.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const LINK = 'mailto:anna.beispiel@example.com'
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.addDefaultAccount()
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

describe('Wechsel in den Einstellungen', () => {
  it('zu «Editor und Verfassen-Fenster»: gilt ab der nächsten Mail', async () => {
    await mail.openMailLink(LINK)
    await mail.waitForEditor()

    await mail.chooseWorkMode('Editor und Thunderbird-Fenster')

    // Die offene Mail bleibt, wie sie ist
    expect(await mail.editorText('button.send')).toBe('Senden')
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })

    await mail.openMailLink(LINK)
    await pause(2000)
    expect(await mail.composeWindows()).toEqual({ open: 2, visible: 1 })
    expect(await mail.editorWindowCount()).toBe(1)
  })

  it('zurück zu «Nur Editor»: das sichtbare Verfassen-Fenster bleibt sichtbar', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    expect(await mail.editorText('button.apply')).toBe('Übernehmen')

    await mail.chooseWorkMode('Nur Editor')

    expect(await mail.editorText('button.apply')).toBe('Übernehmen')
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })

    await mail.openMailLink(LINK)
    await expect.poll(() => mail.editorWindowCount(), { timeout: 5000 }).toBe(2)
    expect(await mail.composeWindows()).toEqual({ open: 2, visible: 1 })
  })
})

it('lässt sichtbare Verfassen-Fenster beim Aus- und Einschalten des Add-ins stehen', async () => {
  await mail.openMailLink(LINK)
  await mail.waitForEditor()

  await mail.restartAddon()
  await pause(1500)

  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  expect(await mail.editorWindowCount()).toBe(0)
})

// Zuletzt: Danach ist das Hintergrundskript nicht mehr zu gebrauchen
it('zeigt die Mail von selbst, wenn das Hintergrundskript nicht antwortet', async () => {
  await mail.freezeBackground()
  await mail.openMailLink(`${LINK}?subject=Hallo`)
  await pause(3000)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })

  await expect
    .poll(() => mail.composeWindows(), { timeout: 12_000, interval: 500 })
    .toEqual({ open: 1, visible: 1 })
  expect(await mail.composeShownHint()).toContain('Der Linus-Editor hat sich nicht geöffnet')
  expect((await mail.composeFields()).subject).toBe('Hallo')
})
