import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../settings/settings'
import { cleanStart, makeBulletproof, removeDefaults } from './bulletproof'

const harden = (html: string) => makeBulletproof(html, DEFAULT_SETTINGS)
const inner = (html: string) => /^<div[^>]*>(.*)<\/div>$/s.exec(html)?.[1]

describe('Kugelsicheres HTML', () => {
  it('trägt Schrift und Grösse mit Ersatzschriften in der Hülle', () => {
    expect(harden('<p>a</p>')).toMatch(
      /^<div class="mail-text" style="font-family: Arial, Helvetica, sans-serif; font-size: 10\.5pt;">/,
    )
  })

  it.each([
    ['Absatz', '<p>a</p>', '<p style="margin-top: 0px; margin-bottom: 8px;">a</p>'],
    ['eigener Abstand bleibt', '<p style="margin: 3px;">a</p>', '<p style="margin: 3px;">a</p>'],
    [
      'Liste',
      '<ul><li>a</li></ul>',
      '<ul style="margin-top: 0px; margin-bottom: 8px; padding-left: 28px;"><li style="margin-top: 0px; margin-bottom: 0px;">a</li></ul>',
    ],
    [
      'Farben als Hex',
      '<p style="margin: 0px;"><span style="color: rgb(255, 0, 0);">a</span></p>',
      '<p style="margin: 0px;"><span style="color: #ff0000;">a</span></p>',
    ],
    [
      'Schrift ohne Ersatz',
      '<p style="margin: 0px; font-family: Calibri;">a</p>',
      '<p style="margin: 0px; font-family: Calibri, Carlito, Arial, sans-serif;">a</p>',
    ],
  ])('%s', (_, html, expected) => {
    expect(inner(harden(html))).toBe(expected)
  })

  it('gibt Zellen Schrift, Breite und Hintergrund auch als Attribut', () => {
    const doc = new DOMParser().parseFromString(
      harden(
        '<table><tr><td style="width: 120px; background-color: rgb(0, 51, 102);" data-calc="sum">1</td></tr></table>',
      ),
      'text/html',
    )
    const cell = doc.querySelector('td') as HTMLElement
    expect(cell.getAttribute('width')).toBe('120')
    expect(cell.getAttribute('bgcolor')).toBe('#003366')
    expect(cell.style.fontFamily).toContain('Arial')
    expect(cell.hasAttribute('data-calc')).toBe(false)
    expect(doc.querySelector('table')?.getAttribute('cellpadding')).toBe('0')
  })

  it('gibt Bildern Breite, Alternativtext und Höchstbreite', () => {
    const html = harden('<p style="margin: 0px;"><img src="data:," style="width: 200px;"></p>')
    expect(html).toContain('width="200"')
    expect(html).toContain('alt=""')
    expect(html).toContain('max-width: 100%')
  })

  it('behält ein eigenes Aufzählungszeichen und den Startwert einer Liste', () => {
    const sent = document.createElement('div')
    sent.innerHTML = harden(
      `<ul data-marker='"→ "' style='padding-left: 28px; list-style-type: "→ ";'><li>a</li></ul>` +
        '<ol start="3" type="A" style="list-style-type: upper-alpha;"><li>b</li></ol>',
    )
    expect(sent.querySelector('ul')?.style.listStyleType).toBe('"→ "')
    expect(sent.querySelector('ol')?.start).toBe(3)
    expect(sent.querySelector('ol')?.getAttribute('type')).toBe('A')
    expect(sent.querySelector('ol')?.style.listStyleType).toBe('upper-alpha')
  })

  it('lässt sich beim Laden wieder vollständig zurücknehmen', () => {
    const html =
      '<p>a</p><ul><li>b</li></ul><p style="margin: 3px;">c</p>' +
      '<table border="0" cellspacing="0" cellpadding="0"><tbody><tr>' +
      '<td style="width: 80px; background-color: #eeeeee;">1</td><td><p>x</p></td></tr></tbody></table>'
    const loaded = removeDefaults(harden(html), DEFAULT_SETTINGS)
    expect(loaded.replace('rgb(238, 238, 238)', '#eeeeee')).toBe(html)
    // Mehrfaches Übernehmen ändert nichts mehr
    expect(harden(loaded)).toBe(harden(html))
  })

  it('lässt fremden Mailtext ohne Hülle beim Laden unverändert', () => {
    const html = '<p style="margin-top: 0px;">a</p><div class="moz-signature">-- <br>X</div>'
    expect(removeDefaults(html, DEFAULT_SETTINGS)).toBe(html)
  })
})

describe('Sauberer Neustart', () => {
  it('ersetzt leeren, formatlastigen Text durch einen schlichten Absatz', () => {
    const signature = '<div class="moz-signature">-- <br>X</div>'
    expect(
      cleanStart(`<p><font face="Comic Sans MS" color="#ff0000"><br></font></p>${signature}`),
    ).toBe(`<p><br></p>${signature}`)
    expect(cleanStart('<br>')).toBe('<p><br></p>')
  })

  it('lässt vorhandenen Text, Bilder und Tabellen in Ruhe', () => {
    for (const html of [
      '<p>Hallo</p>',
      '<img src="data:,">',
      '<table><tr><td></td></tr></table>',
    ]) {
      expect(cleanStart(html)).toBe(html)
    }
  })
})
