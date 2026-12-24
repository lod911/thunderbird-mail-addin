import { describe, expect, it } from 'vitest'
import { findComposeSignature, replaceSignatureBelow } from './compose-signature'

const signature = (name: string) => `<div class="moz-signature">${name}</div>`
const QUOTE = `<div class="moz-cite-prefix">Am …</div><blockquote type="cite"><p>Alt</p>${signature('Anna')}</blockquote>`

describe('findComposeSignature', () => {
  it('findet die Signatur über und unter der Original-Mail', () => {
    expect(findComposeSignature(`<p>Text</p>${signature('Ben')}${QUOTE}`)).toEqual({
      html: signature('Ben'),
      isBelowOriginal: false,
    })
    expect(findComposeSignature(`<p>Text</p>${QUOTE}<br>${signature('Ben')}`)).toEqual({
      html: signature('Ben'),
      isBelowOriginal: true,
    })
  })

  it('zählt sie zum eigenen Text, wenn danach noch ein Teil der Original-Mail kommt', () => {
    // Fände Thunderbird den eigenen Antwortkopf nicht, stünde sie zwischen Kopf und Zitat
    const html = `<p>Text</p><div class="moz-cite-prefix">Von</div>${signature('Ben')}<blockquote type="cite">Alt</blockquote>`
    expect(findComposeSignature(html)?.isBelowOriginal).toBe(false)
  })

  it('übergeht Signaturen im Zitat und in der Hülle des Editors', () => {
    const own = `<div class="mail-text"><p>Text</p>${signature('Alt')}</div>`
    expect(findComposeSignature(own + QUOTE)).toBeNull()
    expect(findComposeSignature(own + signature('Neu') + QUOTE)?.html).toBe(signature('Neu'))
  })
})

describe('replaceSignatureBelow', () => {
  it('ersetzt, ergänzt und entfernt die Signatur unter der Original-Mail', () => {
    const before = QUOTE + signature('Ben')
    expect(replaceSignatureBelow(before, signature('Info'))).toBe(QUOTE + signature('Info'))
    expect(replaceSignatureBelow(QUOTE, signature('Info'))).toBe(QUOTE + signature('Info'))
    expect(replaceSignatureBelow(before, null)).toBe(QUOTE)
  })

  it('lässt die Original-Mail sonst genau, wie sie ist', () => {
    const odd = `${QUOTE.replace('<p>', '<P>')}${signature('Ben')}`
    expect(replaceSignatureBelow(odd, signature('Ben'))).toBe(odd)
    expect(replaceSignatureBelow('<BLOCKQUOTE type=cite>Alt</BLOCKQUOTE>', null)).toBe(
      '<BLOCKQUOTE type=cite>Alt</BLOCKQUOTE>',
    )
  })
})
