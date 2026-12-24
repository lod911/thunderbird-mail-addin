// S7.9 im echten Thunderbird: Bei «Nur Editor» führt jeder Weg zu einer neuen Mail in genau einen
// Editor, und das Verfassen-Fenster erscheint nie. Start und Störungen: nur-editor-start.tb.test.ts,
// nur-editor-arbeitsweise.tb.test.ts
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const SIMPLE = 'einfache-mail@example.com'
const DRAFT = 'entwurf-antwort@example.com'
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Bewusst ohne `setWorkMode`: «Nur Editor» gilt nach der Installation von selbst
beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.addDefaultAccount()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.importMail('entwurf-antwort.eml', 'Testmails')
  await mail.showMail(SIMPLE)
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

async function expectOneEditor(open: () => Promise<unknown>): Promise<void> {
  await mail.watchCompose()
  await open()
  await mail.waitForEditor()
  // Ein zweiter Editor käme kurz danach
  await pause(500)
  expect(await mail.editorWindowCount()).toBe(1)
  expect(await mail.composeWasVisible()).toBe(false)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect(await mail.editorText('button.send')).toBe('Senden')
}

describe('Genau ein Editor', () => {
  it('Ctrl+N; der Cursor steht im Feld «An»', async () => {
    await expectOneEditor(() => mail.pressCtrlInMain('n'))

    const header = await mail.editorHeader()
    expect(header).toMatchObject({ to: [], subject: '', focus: 'An' })
    expect(header?.sender).toContain('ben.muster@example.com')
    expect((await mail.editorSnapshot()).ownText).toContain('Beispielstrasse 1')
  })

  it('Ctrl+R', async () => {
    await expectOneEditor(() => mail.pressCtrlInMain('r'))

    expect(await mail.editorHeader()).toMatchObject({ subject: 'Re: Projekt Beispiel' })
    expect((await mail.editorSnapshot()).originalText).toContain('Hallo Ben')
  })

  it('Menü «Nachricht»: Antworten und Weiterleiten', async () => {
    await expectOneEditor(() => mail.chooseMessageMenu('replyMainMenu'))
    await mail.closeAll()
    await expectOneEditor(() => mail.chooseMessageMenu('menu_forwardMsg'))
  })

  it('Antwortknopf, auch nach dem Schlaf des Hintergrundskripts', async () => {
    await expectOneEditor(() => mail.respondFromHeader('Antworten'))
    await mail.closeAll()
    await mail.stopBackground()
    await expectOneEditor(() => mail.pressAltShiftInMain('f'))
  })

  it('Mail-Link nach dem Schlaf, mit Empfänger, Betreff und Text', async () => {
    await mail.stopBackground()
    await expectOneEditor(() =>
      mail.openMailLink('mailto:anna.beispiel@example.com?subject=Hallo&body=Guten%20Tag'),
    )

    expect(await mail.editorHeader()).toMatchObject({
      to: ['anna.beispiel@example.com'],
      subject: 'Hallo',
    })
    expect((await mail.editorSnapshot()).ownText).toContain('Guten Tag')
  })

  it('Entwurf, mit seinen Kopfzeilen', async () => {
    await expectOneEditor(() => mail.openStored(DRAFT, 'Draft'))

    expect(await mail.editorHeader()).toMatchObject({
      to: ['Anna Beispiel <anna.beispiel@example.com>'],
      subject: 'Re: Projekt Beispiel',
    })
    const { ownText, originalText } = await mail.editorSnapshot()
    expect(ownText).toContain('Danke, ich schaue mir die Zahlen an.')
    expect(originalText).toContain('Hier die Zahlen')
  })

  it('Vorlage und «Als neue Nachricht bearbeiten»', async () => {
    await expectOneEditor(() => mail.openStored(DRAFT, 'Template'))
    await mail.closeAll()
    await expectOneEditor(() => mail.openStored(DRAFT, 'EditAsNew'))
  })
})

it('öffnet zu zwei Mails gleichzeitig je einen Editor', async () => {
  await mail.watchCompose()
  await mail.openMailLink('mailto:anna.beispiel@example.com')
  await mail.openMailLink('mailto:carla.muster@example.com')
  await mail.waitForEditor()

  await expect.poll(() => mail.editorWindowCount(), { timeout: 5000 }).toBe(2)
  await pause(1000)
  expect(await mail.composeWasVisible()).toBe(false)
  expect(await mail.composeWindows()).toEqual({ open: 2, visible: 0 })
  expect(await mail.editorWindowCount()).toBe(2)
})

describe('Bestehender Entwurf', () => {
  it('bleibt nach «Verwerfen» gespeichert, wie er war', async () => {
    await mail.openCompose('new')
    await mail.waitForEditor()
    await mail.typeInEditor('Gespeicherter Stand.')
    await mail.clickInEditor('button.draft')
    await expect.poll(() => mail.draftCount(), { timeout: 5000 }).toBe(1)
    await mail.closeAll()

    await mail.openLastDraft()
    await mail.waitForEditor()
    await mail.typeInEditor('Nicht behalten. ')
    await mail.clickInEditor('button.cancel')
    await mail.answerQuestion('Verwerfen')
    await pause(1500)

    expect(await mail.composeWindows()).toEqual({ open: 0, visible: 0 })
    expect(await mail.draftCount()).toBe(1)
    // Thunderbird bricht lange Zeilen um
    const source = (await mail.lastDraftSource()).replace(/\s+/g, ' ')
    expect(source).toContain('Gespeicherter Stand.')
    expect(source).not.toContain('Nicht behalten.')
    await mail.deleteDrafts()
  })
})

describe('Nur-Text-Mail', () => {
  afterAll(() => mail.setComposeHtml(true))

  it('erscheint im Verfassen-Fenster, ohne Editor und ohne Hinweis', async () => {
    await mail.setComposeHtml(false)
    await mail.pressCtrlInMain('n')
    await mail.waitForCompose()
    await pause(1500)

    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
    expect(await mail.editorWindowCount()).toBe(0)
    expect(await mail.composeShownHint()).toBeNull()
  })

  it('auch über den Antwortknopf', async () => {
    await mail.setComposeHtml(false)
    await mail.respondFromHeader('Antworten')
    await mail.waitForCompose()
    await pause(1500)

    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
    expect(await mail.editorWindowCount()).toBe(0)
  })
})
