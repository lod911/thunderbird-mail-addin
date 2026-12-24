import { describe, expect, it } from 'vitest'
import {
  checkMailHtml,
  declaredTableWidth,
  findingsToAsk,
  formatBytes,
  lightOf,
} from './send-check'

const check = (html: string) => checkMailHtml(new DOMParser().parseFromString(html, 'text/html'))

describe('findingsToAsk', () => {
  const WARNING = '<p><img src="https://example.com/bild.png"></p>'
  const ERROR = '<p><img src="blob:abc"></p>'

  it('lässt eine saubere Mail durch', () => {
    expect(findingsToAsk('<p>Hallo</p>', 'all')).toEqual([])
  })

  it('hält je nach Einstellung an', () => {
    expect(findingsToAsk(WARNING, 'errors')).toEqual([])
    expect(findingsToAsk(WARNING, 'all')).toHaveLength(1)
    expect(findingsToAsk(ERROR, 'errors')).toHaveLength(1)
    expect(findingsToAsk(ERROR, 'off')).toEqual([])
  })

  it('zeigt bei einem schweren Fund auch die Hinweise', () => {
    expect(findingsToAsk(WARNING + ERROR, 'errors')).toHaveLength(2)
  })
})

describe('Senden-Prüfung', () => {
  it.each([
    ['sauberer Text', '<p style="font-family: Arial, sans-serif;">a</p>', 'green'],
    ['Skript', '<script>1</script>', 'red'],
    ['lokales Bild', '<img src="file:///C:/a.png">', 'red'],
    ['Bild aus dem Internet', '<img src="https://example.com/a.png">', 'yellow'],
    ['eingebettetes Bild', '<img src="cid:1">', 'green'],
    ['Schrift ohne Ersatz', '<p style="font-family: Calibri;">a</p>', 'yellow'],
    ['Link mit Skript', '<a href="javascript:alert(1)">a</a>', 'red'],
    ['schwebendes Element', '<div style="position: absolute;">a</div>', 'yellow'],
  ])('%s → %s', (_, html, light) => {
    expect(lightOf(check(html))).toBe(light)
  })

  it('erkennt zu breite Tabellen, ausser sie scrollen auf dem Handy', () => {
    const table = `<table><tr>${'<td style="width: 200px;">x</td>'.repeat(4)}</tr></table>`
    expect(check(table)[0]?.text).toContain('884 Pixel')
    expect(check(`<div style="overflow-x: auto;">${table}</div>`)).toEqual([])
  })

  it('liest die Breite aus Stil und Attribut', () => {
    const doc = new DOMParser().parseFromString('<table width="500"></table>', 'text/html')
    expect(declaredTableWidth(doc.querySelector('table') as HTMLTableElement)).toBe(500)
  })

  it('warnt vor grossen Bildern und sperrt bei zu vielen', () => {
    const image = `<img src="data:image/png;base64,${'A'.repeat(2_400_000)}">`
    expect(check(image)).toEqual([{ severity: 'warning', text: 'Ein Bild ist 1.8 MB gross.' }])
    expect(lightOf(check(image.repeat(5)))).toBe('red')
    expect(formatBytes(500)).toBe('1 KB')
  })

  it('meldet jeden Fund nur einmal', () => {
    expect(check('<img src="http://a.example/1"><img src="http://a.example/2">')).toHaveLength(1)
  })
})
