// S0.7 im echten Thunderbird: «Übernehmen» schreibt den eigenen Text zurück,
// die Original-Mail bleibt unverändert, die Übertragung ist verlustfrei (Prüfpunkt 1).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { type ComposeKind, MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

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

const ORIGINAL_START = /<div class="moz-(cite-prefix|forward-container)/

/** Kopf der Original-Mail: Thunderbirds Zitatkopf, Kopftabelle oder der Outlook-Kopf (S1.12). */
const ORIGINAL_HEADER =
  /<div class="moz-cite-prefix.*?<\/div>|<br><br>-------- Weitergeleitete.*?<\/tbody><\/table>\s*<br><br>\s*/s

/** Ganzer Mailtext ohne den Kopf der Original-Mail. */
const withoutHeader = (bodyHtml: string) => bodyHtml.replace(ORIGINAL_HEADER, '')

/** Teil des Mailtexts ab der Original-Mail, ohne deren Kopf. */
function originalPart(bodyHtml: string): string {
  const start = bodyHtml.search(ORIGINAL_START)
  return start === -1 ? '' : withoutHeader(bodyHtml.slice(start))
}

const CASES: [string, ComposeKind, string | undefined][] = [
  ['neue Mail', 'new', undefined],
  ['Antwort', 'reply', 'einfache-mail@example.com'],
  ['Weiterleitung', 'forward', 'einfache-mail@example.com'],
  ['Entwurf', 'draft', 'entwurf-antwort@example.com'],
  ['Antwort auf Newsletter', 'reply', 'newsletter-dezember@example.com'],
]

describe('Übernehmen', () => {
  it.each(CASES)(
    '%s: ohne Änderung bleibt der Mailtext gleich und der Editor schliesst',
    async (_, kind, id) => {
      await mail.openCompose(kind, id)
      const before = await mail.composeSerializedHtml()
      await mail.openEditor('button')

      const status = await mail.clickApply()

      expect(status).toBeNull()
      // Verglichen wird, was Thunderbird senden würde (Serialisierung), nicht das rohe DOM
      expect(withoutHeader(await mail.composeSerializedHtml())).toBe(withoutHeader(before))
    },
  )

  it.each(['reply', 'forward'] as const)(
    'setzt den Kopf der Original-Mail im Outlook-Stil ein (%s, S1.12)',
    async (kind) => {
      await mail.openCompose(kind, 'einfache-mail@example.com')
      await mail.openEditor('button')
      expect((await mail.editorSnapshot()).originalText).toContain('Gesendet: 14.12.2026 09:00')
      await mail.clickApply()

      const html = await mail.composeSerializedHtml()
      expect(html).toContain('</strong> Anna Beispiel &lt;anna.beispiel@example.com&gt;')
      expect(html).toContain('</strong> Ben Muster &lt;ben.muster@example.com&gt;')
      expect(html).toContain('</strong> Projekt Beispiel')
      expect(html).not.toContain('schrieb Anna')
      expect(html).not.toContain('Weitergeleitete Nachricht')
    },
  )

  it.each(CASES)(
    '%s: geänderter eigener Text landet in der Mail, Original-Mail unverändert',
    async (_, kind, id) => {
      await mail.openCompose(kind, id)
      const before = await mail.composeSerializedHtml()
      await mail.openEditor('button')
      await mail.typeInEditor('Zusätzlicher Satz aus dem Editor.')

      const status = await mail.clickApply()

      expect(status).toBeNull()
      const after = await mail.composeSerializedHtml()
      expect(after).toContain('Zusätzlicher Satz aus dem Editor.')
      expect(originalPart(after)).toBe(originalPart(before))
    },
  )

  it('übernimmt eine Mail mit Trennlinie ohne Meldung (S6.1)', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')
    await mail.typeInEditor('Text vor der Linie.')
    await mail.runCommand('Trennlinie: Dünn')

    expect(await mail.clickApply()).toBeNull()
    expect(await mail.composeSerializedHtml()).toMatch(/<hr [^>]*noshade/)
  })

  it('fragt nach, wenn die Mail im Verfassen-Fenster inzwischen geändert wurde (S1.0)', async () => {
    await mail.openCompose('reply', 'einfache-mail@example.com')
    await mail.openEditor('button')
    await mail.typeInEditor('Text aus dem Editor.')
    await mail.insertHtmlInCompose('Text aus dem Verfassen-Fenster.')
    const changed = await mail.composeSerializedHtml()

    expect(await mail.clickApply()).toBe('Die Mail wurde inzwischen geändert')
    await mail.screenshotEditor('rueckfrage-konflikt')
    expect(await mail.composeSerializedHtml()).toBe(changed)

    await mail.answerQuestion('Abbrechen')
    expect(await mail.editorWindowCount()).toBe(1)
    expect((await mail.editorSnapshot()).ownText).toContain('Text aus dem Editor.')
    expect(await mail.composeSerializedHtml()).toBe(changed)

    await mail.clickApply()
    await mail.answerQuestion('Trotzdem übernehmen')
    expect(await mail.editorWindowCount()).toBe(0)
    const after = await mail.composeSerializedHtml()
    expect(after).toContain('Text aus dem Editor.')
    expect(after).not.toContain('Text aus dem Verfassen-Fenster.')
  })

  it('öffnet nach dem Übernehmen wieder mit dem übernommenen Text', async () => {
    await mail.openCompose('reply', 'einfache-mail@example.com')
    await mail.openEditor('button')
    await mail.typeInEditor('Zweiter Durchgang.')
    await mail.clickApply()

    await mail.openEditor('button')

    const view = await mail.editorSnapshot()
    expect(view.ownText).toContain('Zweiter Durchgang.')
    expect(view.originalText).toContain('Hier die Zahlen')
  })
})
