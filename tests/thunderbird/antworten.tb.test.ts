// Aus dem Hauptfenster direkt in den Editor: «Antworten», «Weiterleiten»; dazu Einfügen
// per Befehl und «Signatur einfügen» im echten Thunderbird.
import fs from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.setWorkMode('sideBySide')
  await mail.importMail('einfache-mail.eml', 'Testmails')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

const MESSAGE_ID = 'einfache-mail@example.com'

describe('Direkt in den Editor', () => {
  it('antwortet über einen der drei Knöpfe im Lesefenster', async () => {
    await mail.showMail(MESSAGE_ID)
    expect(await mail.responseButtons()).toEqual([
      { labels: ['Antworten', 'Allen antworten', 'Weiterleiten'], overflowing: [] },
    ])

    await mail.respondFromHeader('Antworten')
    expect(await mail.waitForEditor()).toBe(1)
    expect(await mail.composeFields()).toMatchObject({ subject: 'Re: Projekt Beispiel' })
    const { originalText, ownEditable } = await mail.editorSnapshot()
    expect(ownEditable).toBe(true)
    expect(originalText).toContain('Anna Beispiel')
  })

  it('leitet per Rechtsklick in der Nachrichtenliste weiter', async () => {
    await mail.showMail(MESSAGE_ID)
    await mail.respondFromList('Weiterleiten')

    expect(await mail.waitForEditor()).toBe(1)
    const { subject, to } = await mail.composeFields()
    expect(subject).toMatch(/^Fwd: Projekt Beispiel/)
    expect(to).toBe('')
    expect((await mail.editorSnapshot()).originalText).toContain('Anna Beispiel')
  })

  it.each([
    ['R', /^Re: /],
    ['L', /^Re: /],
    ['F', /^Fwd: /],
  ])('öffnet mit Alt+Umschalt+%s', async (key, subject) => {
    await mail.showMail(MESSAGE_ID)
    await mail.pressAltShiftInMain(key)

    expect(await mail.waitForEditor()).toBe(1)
    expect((await mail.composeFields()).subject).toMatch(subject)
  })

  it('geht auch, nachdem Thunderbird das Hintergrundskript beendet hat', async () => {
    await mail.showMail(MESSAGE_ID)
    await mail.stopBackground()
    await mail.respondFromHeader('Allen antworten')

    expect(await mail.waitForEditor()).toBe(1)
  })
})

describe('Einfügen per Befehl', () => {
  const calcHtml = fs.readFileSync('tests/fixtures/clipboard/libreoffice-calc.html', 'utf8')
  const calcText = 'Artikel\tMenge\nSchrauben\t12\n'

  it('fragt einmal nach dem Recht und fügt eine Calc-Tabelle ein', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.setClipboard(calcHtml, calcText)
    await mail.runCommand('Einfügen mit Originalformatierung', { realKey: true })
    await mail.answerPermissionPrompt(true)

    const { ownHtml } = await mail.editorSnapshot()
    expect(ownHtml).toContain('Schrauben')
    expect(ownHtml).toContain('<table')
  })

  it('fügt danach ohne Frage und ohne Formatierung ein', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.setClipboard('<p><b>fett</b> normal</p>', 'fett normal')
    await mail.runCommand('Einfügen ohne Formatierung', { realKey: true })
    await new Promise((resolve) => setTimeout(resolve, 500))

    const { ownHtml } = await mail.editorSnapshot()
    expect(ownHtml).toContain('fett normal')
    expect(ownHtml).not.toContain('<strong>')
  })

  it('fügt eine Calc-Tabelle mit Ctrl+V in eine leere Mail ein', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.setClipboard(calcHtml, calcText)
    await mail.editorPage('content.document.execCommand("paste")')
    await new Promise((resolve) => setTimeout(resolve, 500))

    expect((await mail.editorSnapshot()).ownHtml).toContain('<table')
  })
})
