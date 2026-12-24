// S7.6 im echten Thunderbird: Beim «X» und bei «Abbrechen» fragt der Editor, und zwar genau einmal.
// Nur wenn er das nicht mehr kann, fragt Thunderbird im Verfassen-Fenster.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const TEXT = 'Danke, passt so.'
const NOTHING_OPEN = { open: 0, visible: 0 }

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
  await mail.watchCompose()
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
})
afterEach(async () => {
  await mail.closeAll()
  await mail.deleteDrafts()
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Genug, damit der Editor alles ins versteckte Fenster geschrieben hat. */
const settle = () => pause(2000)

async function expectAllClosed(drafts: number): Promise<void> {
  expect(await mail.editorWindowCount()).toBe(0)
  expect(await mail.composeWindows()).toEqual(NOTHING_OPEN)
  expect(await mail.draftCount()).toBe(drafts)
}

describe('«X» am Editor', () => {
  const question = () => mail.editorText('dialog[open] h1')

  // Die Frage stellt immer der Editor; das Verfassen-Fenster hat dabei nichts zu suchen
  afterEach(async () => {
    expect(await mail.composeWasVisible()).toBe(false)
  })

  it('schliesst eine unveränderte Mail ohne Frage', async () => {
    expect(await mail.answerPrompts('cancel', MailClient.CLOSE_EDITOR, 2500)).toEqual([])

    await expectAllClosed(0)
  })

  it('fragt gleich nach dem Tippen nur einmal; danach geht es im Editor weiter', async () => {
    await mail.typeInEditor(TEXT)
    // Fragte Thunderbird «Seite verlassen?», stünde das hier
    expect(await mail.answerPrompts('cancel', MailClient.CLOSE_EDITOR, 1500)).toEqual([])
    expect(await question()).toBe('Entwurf speichern?')

    await mail.answerQuestion('Weiterschreiben')
    expect(await question()).toBeNull()
    expect(await mail.editorWindowCount()).toBe(1)

    await mail.closeEditorByX()
    expect(await question()).toBe('Entwurf speichern?')
  })

  it('schliesst nach «Verwerfen» alles, ohne Entwurf', async () => {
    await mail.typeInEditor(TEXT)
    await settle()
    await mail.autoSave()
    expect(await mail.draftCount()).toBe(1)

    await mail.closeEditorByX()
    await mail.answerQuestion('Verwerfen')

    await expectAllClosed(0)
  })

  it('speichert auf Wunsch einen Entwurf und schliesst alles', async () => {
    await mail.typeInEditor(TEXT)
    await mail.closeEditorByX()
    await mail.answerQuestion('Entwurf speichern')
    await pause(1000)

    await expectAllClosed(1)
    expect(await mail.lastDraftSource()).toContain(TEXT)
  })
})

describe('Der Editor verschwindet, ohne zu fragen', () => {
  it('Thunderbird fragt; nach «Abbrechen» geht es im Verfassen-Fenster weiter', async () => {
    await mail.typeInEditor(TEXT)
    await mail.typeInHeader('Cc', 'beat@example.com')
    await mail.pressKeysInEditor([KEY_ENTER])
    await mail.typeInHeader('Betreff', 'Neuer Betreff', { replace: true })
    await settle()

    const prompts = await mail.answerPrompts('cancel', MailClient.LOSE_EDITOR)

    // Welchen Ordner Thunderbird nennt, hängt davon ab, welche es schon gibt
    expect(prompts).toEqual([{ text: expect.stringContaining('speichern'), composeVisible: true }])
    expect(await mail.editorWindowCount()).toBe(0)
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
    expect(await mail.composeShownHint()).toContain('Der Linus-Editor ist geschlossen')
    expect(await mail.composeBodyHtml()).toContain(TEXT)
    expect(await mail.composeHeader()).toEqual({
      to: 'Anna Beispiel <anna.beispiel@example.com>',
      cc: 'beat@example.com',
      bcc: '',
      subject: 'Neuer Betreff',
    })
    // Es ist nichts verloren, darum gibt es auch nichts wiederherzustellen
    await mail.openEditor('button')
    await pause(1000)
    expect(await mail.editorText('.recovery-hint')).toBeNull()
  })

  it('schliesst nach «Nicht speichern» alles, ohne Entwurf', async () => {
    await mail.typeInEditor(TEXT)
    await settle()
    await mail.autoSave()
    expect(await mail.draftCount()).toBe(1)

    expect(await mail.answerPrompts('extra1', MailClient.LOSE_EDITOR)).toHaveLength(1)

    await expectAllClosed(0)
  })

  it('speichert auf Wunsch einen Entwurf und schliesst alles', async () => {
    await mail.typeInEditor(TEXT)
    await settle()

    expect(await mail.answerPrompts('accept', MailClient.LOSE_EDITOR)).toHaveLength(1)

    await expectAllClosed(1)
    expect(await mail.lastDraftSource()).toContain(TEXT)
  })
})

describe('«Abbrechen» im Editor', () => {
  it('schliesst eine unveränderte Mail ohne Frage', async () => {
    await mail.clickInEditor('button.cancel')
    await pause(1500)

    await expectAllClosed(0)
  })

  it('«Verwerfen» lässt nichts zurück, auch keinen automatischen Entwurf', async () => {
    await mail.typeInEditor(TEXT)
    await settle()
    await mail.autoSave()
    expect(await mail.draftCount()).toBe(1)

    await mail.clickInEditor('button.cancel')
    await pause(300)
    expect(await mail.editorText('dialog[open] h1')).toBe('Entwurf speichern?')
    await mail.answerQuestion('Verwerfen')
    await pause(1000)

    await expectAllClosed(0)
  })

  it('«Entwurf speichern» speichert und schliesst', async () => {
    await mail.typeInEditor(TEXT)
    await mail.clickInEditor('button.cancel')
    await pause(300)
    await mail.answerQuestion('Entwurf speichern')
    await pause(1500)

    await expectAllClosed(1)
    expect(await mail.lastDraftSource()).toContain(TEXT)
  })
})
