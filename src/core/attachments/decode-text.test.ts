import { describe, expect, it } from 'vitest'
import { decodeText } from './decode-text'

const utf8 = (text: string) => new TextEncoder().encode(text)
const bytes = (...values: number[]) => new Uint8Array(values)
const utf16 = (text: string, isBig = false) => {
  const result = new Uint8Array(text.length * 2)
  const view = new DataView(result.buffer)
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), !isBig)
  return result
}

describe('decodeText', () => {
  it('erkennt UTF-8 mit und ohne Kennzeichnung', () => {
    expect(decodeText(utf8('Grüsse, 5 €'))).toEqual({ text: 'Grüsse, 5 €', encoding: 'UTF-8' })
    expect(decodeText(bytes(0xef, 0xbb, 0xbf, 0x41))).toEqual({ text: 'A', encoding: 'UTF-8' })
    expect(decodeText(bytes())).toEqual({ text: '', encoding: 'UTF-8' })
  })

  it('erkennt Windows-1252', () => {
    // «Grüsse €»
    const text = bytes(0x47, 0x72, 0xfc, 0x73, 0x73, 0x65, 0x20, 0x80)
    expect(decodeText(text)).toEqual({ text: 'Grüsse €', encoding: 'Windows-1252' })
  })

  it('erkennt UTF-16 in beiden Richtungen, auch ohne Kennzeichnung', () => {
    const expected = { text: 'Menge;Preis für 1', encoding: 'UTF-16' }
    expect(decodeText(utf16(expected.text))).toEqual(expected)
    expect(decodeText(utf16(expected.text, true))).toEqual(expected)
    expect(decodeText(utf16(`\ufeff${expected.text}`))).toEqual(expected)
    expect(decodeText(utf16(`\ufeff${expected.text}`, true))).toEqual(expected)
  })

  it('lehnt Binärdaten ab, lässt Farbcodes in Protokollen aber zu', () => {
    expect(decodeText(bytes(0x50, 0x4b, 3, 4, 0, 0, 8, 0, 1, 2))).toBeNull()
    expect(decodeText(bytes(1, 2, 3, 4, 5, 6, 0x41))).toBeNull()
    expect(decodeText(utf8('\u001b[31mFehler\u001b[0m\r\n'))?.text).toContain('Fehler')
  })

  it('kommt mit einem angeschnittenen Zeichen am Ende zurecht', () => {
    const cut = utf8('Preis €').subarray(0, -1)
    expect(decodeText(cut, true)).toEqual({ text: 'Preis ', encoding: 'UTF-8' })
    expect(decodeText(cut)?.encoding).toBe('Windows-1252')
  })
})
