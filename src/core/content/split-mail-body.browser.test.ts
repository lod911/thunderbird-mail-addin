import { describe, expect, it } from 'vitest'
import draftReply from '../../../tests/fixtures/compose-body/draft-reply.html?raw'
import forwardInline from '../../../tests/fixtures/compose-body/forward-inline.html?raw'
import newMail from '../../../tests/fixtures/compose-body/new.html?raw'
import newSignature from '../../../tests/fixtures/compose-body/new-signature.html?raw'
import replyAboveQuote from '../../../tests/fixtures/compose-body/reply-above-quote.html?raw'
import replyAboveSignatureBelowQuote from '../../../tests/fixtures/compose-body/reply-above-signature-below-quote.html?raw'
import replyBelowQuote from '../../../tests/fixtures/compose-body/reply-below-quote.html?raw'
import replyNewsletterTb153 from '../../../tests/fixtures/compose-body/reply-newsletter-tb153.html?raw'
import { splitMailBody } from './split-mail-body'

const text = (html: string | null) =>
  (new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim()

describe('splitMailBody', () => {
  it('neue Mail: alles ist eigener Text, keine Original-Mail', () => {
    const parts = splitMailBody(newMail)

    expect(parts.originalMail).toBeNull()
    expect(parts.originalPosition).toBeNull()
    expect(parts.signature).toBeNull()
    expect(parts.ownContent).toContain('<p>')
  })

  it('neue Mail mit Signatur: Signatur gehört zum eigenen Text und wird erkannt', () => {
    const parts = splitMailBody(newSignature)

    expect(text(parts.ownContent)).toContain('Hier die Unterlagen zum Beispielprojekt.')
    expect(text(parts.ownContent)).toContain('Ben Muster')
    expect(text(parts.signature)).toBe('-- Ben Muster Beispiel AG')
    expect(parts.originalMail).toBeNull()
  })

  it('Antwort oberhalb des Zitats: Original-Mail samt Antwortkopf steht darunter', () => {
    const parts = splitMailBody(replyAboveQuote)

    expect(parts.originalPosition).toBe('below')
    expect(text(parts.ownContent)).toBe('Danke, passt so. -- Ben Muster Beispiel AG')
    expect(parts.originalMail?.trimStart()).toMatch(/^<div class="moz-cite-prefix">/)
    expect(text(parts.originalMail)).toContain('Kannst du die Tabelle prüfen?')
    expect(parts.originalMail).toContain('<table')
  })

  it('nimmt die Signatur aus dem eigenen Text, nicht die aus der Original-Mail', () => {
    const parts = splitMailBody(replyAboveQuote)

    expect(text(parts.signature)).toBe('-- Ben Muster Beispiel AG')
  })

  it('Antwort unterhalb des Zitats: Original-Mail steht darüber', () => {
    const parts = splitMailBody(replyBelowQuote)

    expect(parts.originalPosition).toBe('above')
    expect(text(parts.originalMail)).toContain('Kannst du die Tabelle prüfen?')
    expect(text(parts.ownContent)).toBe('Danke, passt so. -- Ben Muster Beispiel AG')
  })

  it('Struktur aus TB 153 (kompakt, Stile im Zitat): leerer Absatz ist eigener Text', () => {
    const parts = splitMailBody(replyNewsletterTb153)

    expect(parts.originalPosition).toBe('below')
    expect(parts.ownContent).toBe('<p><br></p>')
    expect(parts.originalMail).toContain('<style type="text/css">')
    expect(text(parts.originalMail)).toMatch(/Ben Muster Beispielstrasse 1 und so$/)
  })

  it('Signatur unterhalb des Zitats bleibt unverändert bei der Original-Mail', () => {
    const parts = splitMailBody(replyAboveSignatureBelowQuote)

    expect(parts.originalPosition).toBe('below')
    expect(text(parts.ownContent)).toBe('Danke, passt so.')
    expect(parts.signature).toBeNull()
    expect(text(parts.originalMail)).toMatch(/Ben Muster Beispiel AG$/)
  })

  it('Weiterleitung inline: weitergeleitete Mail ist die Original-Mail', () => {
    const parts = splitMailBody(forwardInline)

    expect(parts.originalPosition).toBe('below')
    expect(parts.originalMail?.trimStart()).toMatch(/^<div class="moz-forward-container">/)
    expect(text(parts.ownContent)).toBe('Zur Info, siehe unten. -- Ben Muster Beispiel AG')
  })

  it('wieder geöffneter Entwurf: eigener Text mit Tabelle, verschachtelte Original-Mail', () => {
    const parts = splitMailBody(draftReply)

    expect(parts.ownContent).toContain('<table')
    expect(text(parts.ownContent)).toContain('Zweiter Absatz, später weiterschreiben.')
    expect(text(parts.originalMail)).toContain('Ältere Nachricht im Verlauf.')
  })

  it.each([
    ['neue Mail', newMail],
    ['neue Mail mit Signatur', newSignature],
    ['Antwort oberhalb', replyAboveQuote],
    ['Antwort, Signatur unter Zitat', replyAboveSignatureBelowQuote],
    ['Antwort unterhalb', replyBelowQuote],
    ['Weiterleitung', forwardInline],
    ['Struktur aus TB 153', replyNewsletterTb153],
    ['Entwurf', draftReply],
  ])(
    '%s: eigener Text und Original-Mail ergeben zusammen wieder den ganzen Mailtext',
    (_, html) => {
      const parts = splitMailBody(html)
      const body = new DOMParser().parseFromString(html, 'text/html').body.innerHTML

      const joined =
        parts.originalPosition === 'above'
          ? (parts.originalMail ?? '') + parts.ownContent
          : parts.ownContent + (parts.originalMail ?? '')

      expect(joined).toBe(body)
    },
  )
})
