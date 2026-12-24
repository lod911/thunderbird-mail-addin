import { describe, expect, it } from 'vitest'

// Sichert ab, dass Editor-Tests in der echten Gecko-Engine laufen, wie in Thunderbird
describe('Browser-Testumgebung', () => {
  it('läuft in Firefox (Gecko)', () => {
    expect(navigator.userAgent).toMatch(/Gecko\/\d+ Firefox\/\d+/)
  })

  it('stellt contenteditable mit Tabellen bereit', () => {
    const area = document.createElement('div')
    area.contentEditable = 'true'
    area.innerHTML = '<table><tbody><tr><td>A1</td><td>B1</td></tr></tbody></table>'
    document.body.append(area)

    expect(area.isContentEditable).toBe(true)
    expect(area.querySelectorAll('td')).toHaveLength(2)

    area.remove()
  })
})
