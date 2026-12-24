import { describe, expect, it } from 'vitest'
import { normalizeHtmlDocument } from './html-document'

describe('normalizeHtmlDocument', () => {
  it('gleicht Unterschiede der Schreibweise ausserhalb des Inhalts aus', () => {
    const compact = '<!DOCTYPE html><html><head></head><body><p>A</p></body></html>'
    const withNewline = '<!DOCTYPE html>\n<html><head></head><body><p>A</p></body></html>'

    expect(normalizeHtmlDocument(withNewline)).toBe(normalizeHtmlDocument(compact))
  })

  it('lässt Unterschiede im Inhalt bestehen', () => {
    expect(normalizeHtmlDocument('<p>A</p>')).not.toBe(normalizeHtmlDocument('<p>B</p>'))
    expect(normalizeHtmlDocument('<p>A</p>')).not.toBe(normalizeHtmlDocument('<p>A<br></p>'))
  })

  it.each([
    ['<hr noshade="">', '<hr noshade="noshade">'],
    [
      '<table><tr><td nowrap>A</td></tr></table>',
      '<table><tr><td nowrap="nowrap">A</td></tr></table>',
    ],
    ['<ul compact=""><li>A</li></ul>', '<ul compact="COMPACT"><li>A</li></ul>'],
  ])('behandelt Attribute ohne Wert in beiden Schreibweisen gleich: %s', (short, long) => {
    expect(normalizeHtmlDocument(long)).toBe(normalizeHtmlDocument(short))
  })

  it.each([
    ['<hr noshade="">', '<hr>'],
    ['<hr size="1">', '<hr size="2">'],
    ['<p title="">A</p>', '<p title="title">A</p>'],
    ['<img alt="">', '<img alt="alt">'],
  ])('unterscheidet weiterhin %s und %s', (a, b) => {
    expect(normalizeHtmlDocument(a)).not.toBe(normalizeHtmlDocument(b))
  })

  it('behält Doctype, Kopf und Body-Attribute', () => {
    const html =
      '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body text="#000000"><p>A</p></body></html>'

    expect(normalizeHtmlDocument(html)).toBe(html)
  })
})
