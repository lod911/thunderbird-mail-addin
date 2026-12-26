// S1.1 im echten Thunderbird: Der eigene Bearbeitungsbereich führt Tastatureingaben aus.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { KEY_BACKSPACE, KEY_ENTER, MailClient } from './mail-client'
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

describe('Bearbeiten im Editor', () => {
  it('Tippen, Enter und Löschen ergeben saubere Absätze in der Mail', async () => {
    await mail.openCompose('reply', 'einfache-mail@example.com')
    await mail.openEditor('button')

    await mail.typeInEditor('Grüezi  Annax')
    await mail.pressKeysInEditor([KEY_BACKSPACE, KEY_ENTER, ...'Danke!', KEY_ENTER])
    await mail.pressKeysInEditor([KEY_BACKSPACE, ...' Bis bald'])
    const expected = '<p>Grüezi&nbsp; Anna</p><p>Danke! Bis bald</p>'
    expect((await mail.editorSnapshot()).ownHtml).toContain(expected)

    expect(await mail.clickApply()).toBeNull()
    expect(await mail.composeSerializedHtml()).toContain('Danke! Bis bald')
    await mail.openEditor('button')
    expect((await mail.editorSnapshot()).ownHtml).toContain(expected)
  })

  it('löscht alle Formatierungen des Absatzes und übernimmt ihn (S6.6)', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.typeInEditor('Titel')
    await mail.runCommand('Überschrift 1')
    expect((await mail.editorSnapshot()).ownHtml).toContain('<h1')

    await mail.runCommand('Alle Formatierungen löschen')

    expect((await mail.editorSnapshot()).ownHtml).toContain('<p>Titel</p>')
    expect(await mail.clickApply()).toBeNull()
    expect(await mail.composeSerializedHtml()).not.toContain('<h1')
  })

  it('nennt in den Einstellungen die Version des installierten Add-ins (S6.4)', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')

    await mail.openSettings()
    await mail.editorPage(`
      const doc = content.document;
      doc.getElementById('settings-tab-about').click();
      for (let i = 0; i < 100 && !doc.querySelector('.abt .ver'); i++) {
        await new Promise((r) => setTimeout(r, 100));
        doc.getElementById('about-tab-about')?.click();
      }
    `)

    const installed = await tb.marionette.execute<string>(`
      return WebExtensionPolicy.getByID('mail-addin@lod911').extension.version;
    `)
    expect(await mail.editorText('.abt .ver')).toBe(`Version ${installed}`)
    await mail.screenshotEditor('einstellungen')
  })
})
