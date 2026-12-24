// S1.10, S1.11, S4.6, S5.15 und S2.1 im echten Thunderbird: Nichts geht verloren,
// die Senden-Prüfung hält an, Signatur und Rechtsklick-Menü funktionieren.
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

describe('Nichts geht verloren', () => {
  it('schliesst still mit dem Verfassen-Fenster, wenn nichts geändert ist', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.closeCompose()

    expect(await mail.editorWindowCount()).toBe(0)
  })

  it('bietet den Text als neue Mail an, wenn das Verfassen-Fenster weg ist', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.typeInEditor('Wichtiger Text.')
    await mail.closeCompose()
    expect(await mail.editorText('dialog[open] h1')).toBe('Das Thunderbird-Fenster ist geschlossen')

    await mail.answerQuestion('Als neue Mail öffnen')
    await mail.waitForCompose()

    expect(await mail.editorWindowCount()).toBe(0)
    const html = await mail.composeSerializedHtml()
    expect(html).toContain('Wichtiger Text.')
    expect(html.split('Beispielstrasse 1')).toHaveLength(2)
    expect(await mail.composeFields()).toEqual({
      to: 'anna.beispiel@example.com',
      subject: 'Neue Testmail',
    })
  })

  it('fragt beim Schliessen über den Fensterknopf nur bei Änderungen nach', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    expect(await mail.closeEditorByWindowButton(true)).toEqual({ asked: false, closed: true })

    await mail.openEditor('button')
    await mail.typeInEditor('Fast verloren.')
    expect(await mail.closeEditorByWindowButton(false)).toEqual({ asked: true, closed: false })
    expect((await mail.editorSnapshot()).ownText).toContain('Fast verloren.')

    // Auch wer trotzdem schliesst, findet den Text beim nächsten Öffnen wieder
    expect(await mail.closeEditorByWindowButton(true)).toEqual({ asked: true, closed: true })
    await mail.openEditor('button')
    expect(await mail.editorText('.recovery-hint')).toBe('1 gesicherter Text')
    await mail.editorPage("content.document.querySelector('.recovery-hint').click();")
    await mail.answerQuestion('Löschen')
  })

  it('stellt einen nicht übernommenen Text nach einem Abbruch wieder her', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.typeInEditor('Verlorener Text.')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await mail.killEditor()

    await mail.openEditor('button')
    expect(await mail.editorText('.recovery-hint')).toBe('1 gesicherter Text')
    await mail.editorPage("content.document.querySelector('.recovery-hint').click();")
    await mail.answerQuestion('Hier einsetzen')
    expect((await mail.editorSnapshot()).ownText).toContain('Verlorener Text.')
    expect(await mail.clickApply()).toBeNull()

    await mail.openEditor('button')
    expect(await mail.editorText('.recovery-hint')).toBeNull()
  })

  it('findet den offenen Editor auch, wenn der Hintergrund geschlafen hat', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.stopBackground()

    expect(await mail.openEditor('button')).toBe(1)
  })
})

describe('Senden-Prüfung', () => {
  const BAD = '<form action="https://example.com"><p>Formular</p></form>'

  it('hält an und führt zurück zur Mail', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose(BAD)
    const before = await mail.outboxCount()

    expect(await mail.sendLaterAndWaitForQuestion()).toBe('Vor dem Senden')
    expect(await mail.answerSendQuestion('Zurück zur Mail')).toContain('<form>')
    expect(await mail.composeIsUnlocked()).toBe(true)

    await mail.sendLaterAndWaitForQuestion()
    await mail.answerSendQuestion(null)
    expect(await mail.composeIsUnlocked()).toBe(true)
    expect(await mail.outboxCount()).toBe(before)
  })

  it('sendet auf Wunsch trotzdem, auch wenn die Antwort lange dauert', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose(BAD)
    const before = await mail.outboxCount()
    await mail.sendLaterAndWaitForQuestion()
    // Länger, als Thunderbird ein ruhendes Hintergrundskript leben lässt (zweimal 30 s)
    await new Promise((resolve) => setTimeout(resolve, 75_000))

    await mail.answerSendQuestion('Trotzdem senden')
    await new Promise((resolve) => setTimeout(resolve, 2000))

    expect(await mail.outboxCount()).toBe(before + 1)
  }, 150_000)
})

describe('Rechtsklick im Editor', () => {
  it('zeigt ausserhalb einer Tabelle nur das Einfügen, in der Tabelle die Tabellenbefehle', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose(
      '<p>Text</p><table><tbody><tr><td>Zelle</td><td>b</td></tr></tbody></table>',
    )
    await mail.openEditor('button')

    const inText = await mail.editorMenuLabels('.editing-area p')
    expect(inText).toContain('Tabelle einfügen …')
    expect(inText).not.toContain('Zeile löschen')

    expect(await mail.editorMenuLabels('.editing-area td')).toContain('Zeile löschen')
  })
})

describe('Signatur-Editor', () => {
  it('speichert die Signatur in der Identität', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.runCommand('Signatur bearbeiten')
    await mail.keepEditorWindow('identityId=')
    expect((await mail.editorSnapshot()).ownText).toContain('Beispielstrasse 1')
    await mail.screenshotEditor('s515-signatur')

    await mail.typeInEditor(' 3000 Bern')
    expect(await mail.clickApply()).toBeNull()

    const { html, isHtml } = await mail.identitySignature()
    expect(isHtml).toBe(true)
    expect(html).toContain('3000 Bern')
  })
})
