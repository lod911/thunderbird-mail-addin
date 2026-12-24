import { describe, expect, it } from 'vitest'
import draftReply from '../../../tests/fixtures/compose-body/draft-reply.html?raw'
import forwardInline from '../../../tests/fixtures/compose-body/forward-inline.html?raw'
import newMail from '../../../tests/fixtures/compose-body/new.html?raw'
import newSignature from '../../../tests/fixtures/compose-body/new-signature.html?raw'
import replyAboveQuote from '../../../tests/fixtures/compose-body/reply-above-quote.html?raw'
import replyAboveSignatureBelowQuote from '../../../tests/fixtures/compose-body/reply-above-signature-below-quote.html?raw'
import replyBelowQuote from '../../../tests/fixtures/compose-body/reply-below-quote.html?raw'
import replyNewsletterTb153 from '../../../tests/fixtures/compose-body/reply-newsletter-tb153.html?raw'
import { joinMailBody } from './join-mail-body'
import { splitMailBody } from './split-mail-body'

const ALL_FIXTURES: [string, string][] = [
  ['neue Mail', newMail],
  ['neue Mail mit Signatur', newSignature],
  ['Antwort oberhalb', replyAboveQuote],
  ['Antwort, Signatur unter Zitat', replyAboveSignatureBelowQuote],
  ['Antwort unterhalb', replyBelowQuote],
  ['Weiterleitung', forwardInline],
  ['Struktur aus TB 153', replyNewsletterTb153],
  ['Entwurf', draftReply],
]

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('joinMailBody', () => {
  it.each(ALL_FIXTURES)('%s: ohne Änderung entsteht dasselbe Dokument', (_, html) => {
    const joined = joinMailBody(html, splitMailBody(html).ownContent)

    const before = parse(html)
    const after = parse(joined)
    expect(after.head.innerHTML).toBe(before.head.innerHTML)
    expect(after.body.innerHTML).toBe(before.body.innerHTML)
    expect(after.body.getAttributeNames()).toEqual(before.body.getAttributeNames())
  })

  it.each(ALL_FIXTURES)(
    '%s: ersetzt nur den eigenen Text, Original-Mail bleibt unverändert',
    (_, html) => {
      const before = splitMailBody(html)

      const after = splitMailBody(joinMailBody(html, '<p>Neuer Text</p>'))

      expect(after.ownContent).toBe('<p>Neuer Text</p>')
      expect(after.originalMail).toBe(before.originalMail)
      expect(after.originalPosition).toBe(before.originalPosition)
    },
  )

  it('setzt bei einer Antwort unterhalb des Zitats den eigenen Text wieder unter die Original-Mail', () => {
    const joined = joinMailBody(replyBelowQuote, '<p>Unten</p>')

    expect(parse(joined).body.lastElementChild?.outerHTML).toBe('<p>Unten</p>')
  })

  it('behält den Dokumenttyp und die Kopfdaten des Mailtexts', () => {
    const joined = joinMailBody(replyAboveQuote, '<p>Neu</p>')

    expect(joined.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(joined).toContain('<meta http-equiv="content-type" content="text/html; charset=UTF-8">')
  })
})
