// S0.6 im echten Thunderbird: Mailtext laden, eigenen Text, Signatur und
// Original-Mail trennen, Original-Mail abgeschottet anzeigen, Rechtschreibprüfung.
import fs from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

// Deutsches Wörterbuch aus der Thunderbird-Installation (Snap) oder dem System.
const GERMAN_DICTIONARY = [
  '/snap/thunderbird/current/usr/share/hunspell/de_CH.dic',
  '/usr/share/hunspell/de_CH.dic',
].find((file) => fs.existsSync(file))

let tb: RunningThunderbird
let mail: MailClient

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.setWorkMode('sideBySide')
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.importMail('newsletter.eml', 'Testmails')
  await mail.importMail('entwurf-antwort.eml', 'Entwürfe')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

describe('Mailtext im Editor', () => {
  it('zeigt bei einer neuen Mail die Signatur bearbeitbar und keine Original-Mail', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')

    const view = await mail.editorSnapshot()
    expect(view.ownEditable).toBe(true)
    expect(view.ownHtml).toContain('class="moz-signature"')
    expect(view.ownText).toContain('Beispielstrasse 1')
    expect(view.originalHtml).toBeNull()
  })

  it('trennt bei einer Antwort den eigenen Text (mit Signatur) von der Original-Mail darunter', async () => {
    await mail.openCompose('reply', 'einfache-mail@example.com')
    expect(await mail.composeBodyHtml()).toContain('moz-cite-prefix')
    await mail.openEditor('button')

    const view = await mail.editorSnapshot()
    expect(view.ownText).toContain('Beispielstrasse 1')
    expect(view.ownText).not.toContain('Hier die Zahlen')
    expect(view.originalText).toContain('Hier die Zahlen')
    expect(view.originalPosition).toBe('below')
    await mail.screenshotEditor('s06-antwort')
  })

  it('zeigt bei einer Weiterleitung die weitergeleitete Mail als Original-Mail', async () => {
    await mail.openCompose('forward', 'einfache-mail@example.com')
    await mail.openEditor('button')

    const view = await mail.editorSnapshot()
    expect(view.originalText).toContain('Material')
    expect(view.ownText).not.toContain('Material')
    await mail.screenshotEditor('s06-weiterleitung')
  })

  it('lädt einen Entwurf mit eigenem Text, Signatur und Original-Mail', async () => {
    await mail.openCompose('draft', 'entwurf-antwort@example.com')
    await mail.openEditor('button')

    const view = await mail.editorSnapshot()
    expect(view.ownText).toContain('Danke, ich schaue mir die Zahlen an.')
    expect(view.ownText).toContain('Beispielstrasse 1')
    expect(view.originalText).toContain('Hallo Ben')
    expect(view.originalPosition).toBe('below')
  })

  it('lässt Stile aus einer zitierten Newsletter-Mail nicht auf den eigenen Text wirken', async () => {
    await mail.openCompose('reply', 'newsletter-dezember@example.com')
    await mail.openEditor('button')
    await mail.typeInEditor('Danke für die Einladung')

    const view = await mail.editorSnapshot()
    expect(view.ownText).toContain('Danke für die Einladung')
    expect(view.originalHtml).toContain('rgb(255, 0, 0)')
    expect(view.ownParagraphColor).not.toBe('rgb(255, 0, 0)')
    await mail.screenshotEditor('s06-antwort-newsletter')
  })
})

describe('Rechtschreibprüfung im Editor-Fenster', () => {
  it('ist im eigenen Text aktiv und nutzt die Wörterbücher von Thunderbird', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    // Das Wort am Cursor prüft Thunderbird erst nach dem Weiterschreiben.
    await mail.typeInEditor('Ich schreibe einen Feler und weiter ')

    const state = await mail.spellcheckState(['Feler'])
    expect(state.enabled).toBe(true)
    expect(state.dictionaries.length).toBeGreaterThan(0)
    expect(state.misspelled).toContain('Feler')
  })

  it.skipIf(!GERMAN_DICTIONARY)(
    'verwendet ein installiertes deutsches Wörterbuch (Seite ist lang="de")',
    async () => {
      await mail.addDictionary('de-CH', GERMAN_DICTIONARY ?? '')
      await mail.openCompose('new')
      await mail.openEditor('button')
      await mail.typeInEditor('Die Strasse ist gesperrt, ein Feler im Text ')

      const state = await mail.spellcheckState(['Strasse', 'gesperrt', 'Feler'])
      expect(state.dictionaries).toContain('de-CH')
      expect(state.misspelled).toEqual(['Feler'])
      await mail.screenshotEditor('s06-rechtschreibung')
    },
  )
})
