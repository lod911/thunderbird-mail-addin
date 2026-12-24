import { describe, expect, it } from 'vitest'
import replyAboveQuote from '../../../tests/fixtures/compose-body/reply-above-quote.html?raw'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { createEditorSession, createSignatureSession } from './editor-session'
import { splitMailBody } from './split-mail-body'

const header = {
  author: 'Anna Beispiel <anna@example.com>',
  date: new Date(2026, 11, 18, 9, 5),
  to: ['ich@example.com'],
  cc: [],
  subject: 'Zahlen',
}

describe('createEditorSession', () => {
  it('behält den geladenen Text für den Fall ohne Änderung', () => {
    const { rawOwnContent } = createEditorSession(replyAboveQuote, DEFAULT_SETTINGS, header)
    expect(rawOwnContent).toBe(splitMailBody(replyAboveQuote).ownContent)
  })

  it('setzt den Antwortkopf in die Original-Mail ein', () => {
    const { originalMail } = createEditorSession(replyAboveQuote, DEFAULT_SETTINGS, header)
    expect(originalMail).toContain('Anna Beispiel &lt;anna@example.com&gt;')
    expect(originalMail).toContain('18.12.2026 09:05')
  })

  it.each([
    ['ohne Kopfdaten', DEFAULT_SETTINGS, null],
    ['wenn abgeschaltet', { ...DEFAULT_SETTINGS, replyHeader: false }, header],
  ])('lässt die Original-Mail %s unverändert', (_, settings, mailHeader) => {
    const { originalMail } = createEditorSession(replyAboveQuote, settings, mailHeader)
    expect(originalMail).toBe(splitMailBody(replyAboveQuote).originalMail)
  })

  it('beginnt ohne geerbte Formate, wenn noch nichts geschrieben ist', () => {
    const { ownContent } = createEditorSession(
      '<body><p><font face="Comic Sans MS"><br></font></p></body>',
      DEFAULT_SETTINGS,
    )
    expect(ownContent).toBe('<p><br></p>')
  })
})

describe('createSignatureSession', () => {
  it('bearbeitet die Signatur als eigenen Text', () => {
    expect(createSignatureSession('<p>Anna</p>', DEFAULT_SETTINGS)).toMatchObject({
      ownContent: '<p>Anna</p>',
      originalMail: null,
    })
    expect(createSignatureSession('', DEFAULT_SETTINGS).ownContent).toBe('<p><br></p>')
  })
})
