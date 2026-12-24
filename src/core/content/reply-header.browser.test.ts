import { describe, expect, it } from 'vitest'
import { formatAddress, formatDateTime, type MailHeader, replaceReplyHeader } from './reply-header'
import { splitMailBody } from './split-mail-body'

const header: MailHeader = {
  author: 'Anna Beispiel <anna@example.com>',
  date: new Date(2026, 11, 3, 9, 5),
  to: ['"Muster, Max" <max@example.com>', 'info@example.org'],
  cc: [],
  subject: 'Preise <neu> & alt',
}

const textOf = (html: string) => {
  const div = document.createElement('div')
  div.innerHTML = html.replaceAll('<br>', '\n')
  return div.querySelector('.reply-header')?.textContent
}

describe('Antwortkopf', () => {
  it.each([
    ['Anna Beispiel <anna@example.com>', 'Anna Beispiel <anna@example.com>'],
    ['"Muster, Max" <max@example.com>', 'Muster, Max <max@example.com>'],
    ['max@example.com', 'max@example.com'],
    ['<max@example.com>', 'max@example.com'],
    ['max@example.com <max@example.com>', 'max@example.com'],
    ['"Zoë \\"Z\\" Ü" <z@example.com>', 'Zoë "Z" Ü <z@example.com>'],
  ])('Adresse %s', (input, expected) => {
    expect(formatAddress(input)).toBe(expected)
  })

  it('schreibt das Datum als dd.mm.yyyy HH:mm', () => {
    expect(formatDateTime(header.date as Date)).toBe('03.12.2026 09:05')
  })

  it('ersetzt den Zitatkopf einer Antwort und bleibt als Original-Mail erkennbar', () => {
    const original =
      '<div class="moz-cite-prefix">Am 03.12.26 schrieb Anna:<br></div><blockquote type="cite"><p>Text</p></blockquote>'
    const html = replaceReplyHeader(original, header, 'Arial')
    expect(textOf(html)).toBe(
      'Von: Anna Beispiel <anna@example.com>\nGesendet: 03.12.2026 09:05\n' +
        'An: Muster, Max <max@example.com>; info@example.org\nBetreff: Preise <neu> & alt',
    )
    expect(html).toContain('<blockquote type="cite"><p>Text</p></blockquote>')
    const parts = splitMailBody(`<p>eigen</p>${html}`)
    expect(parts.ownContent).toBe('<p>eigen</p>')
    expect(parts.originalMail).toBe(html)
    // Zweites Übernehmen: kein zweiter Kopf
    expect(replaceReplyHeader(html, header, 'Arial')).toBe(html)
  })

  it('zeigt Cc, wenn es welche gibt', () => {
    const html = replaceReplyHeader(
      '<div class="moz-cite-prefix">x</div>',
      { ...header, cc: ['c@example.com'] },
      'Arial',
    )
    expect(textOf(html)).toContain('\nCc: c@example.com\n')
  })

  it('ersetzt die Kopftabelle einer Weiterleitung', () => {
    const original =
      '<div class="moz-forward-container"><br><br>-------- Weitergeleitete Nachricht --------' +
      '<table class="moz-email-headers-table"><tbody><tr><th>Betreff:</th><td>x</td></tr></tbody></table>' +
      '\n<br><br>\n<p>Text</p></div>'
    const html = replaceReplyHeader(original, header, 'Arial')
    expect(html).not.toContain('Weitergeleitete')
    expect(html).not.toContain('moz-email-headers-table')
    expect(html).toMatch(
      /^<div class="moz-forward-container"><div class="moz-cite-prefix reply-header"/,
    )
    expect(html).toMatch(/<\/div><p>Text<\/p><\/div>$/)
  })

  it('lässt unbekannte Aufbauten unverändert', () => {
    expect(replaceReplyHeader('<blockquote type="cite">x</blockquote>', header, 'Arial')).toBe(
      '<blockquote type="cite">x</blockquote>',
    )
  })
})
