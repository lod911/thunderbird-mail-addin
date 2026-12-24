import { describe, expect, it } from 'vitest'
import { contrast, parseColor, type Rgb } from '../../editor-module/color'
import { CLIENTS, clientById } from './clients'
import { invertLightness, simulateClient } from './simulate'

const bodyOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body
const show = (html: string, client: string, dark = false) => {
  const result = simulateClient(html, clientById(client), dark)
  return { ...result, body: bodyOf(result.html) }
}

describe('Empfänger-Brille', () => {
  it('lässt weg, was Outlook nicht kennt, und sagt es', () => {
    const { body, notes } = show(
      '<div style="border-radius: 6px; color: red; padding: 10px;">a</div>',
      'outlook',
    )
    expect(body.querySelector('div')?.getAttribute('style')).toBe('color: red;')
    expect(notes).toEqual(['Runde Ecken fällt weg', 'Innenabstand bei Bereichen fällt weg'])
  })

  it('zeigt bei Apple Mail alles', () => {
    const { body, notes } = show('<div style="border-radius: 6px;">a</div>', 'apple')
    expect(body.querySelector('div')?.style.borderRadius).toBe('6px')
    expect(notes).toEqual([])
  })

  it('entfernt Skripte und Rahmen in jedem Client', () => {
    for (const client of CLIENTS) {
      const { html } = simulateClient('<script>1</script><iframe></iframe><p>a</p>', client, false)
      expect(html).not.toMatch(/<script|<iframe/)
    }
  })

  it('meldet verlorene zentrale Stile', () => {
    expect(show('<style>p{color:red}</style><p>a</p>', 'outlook').notes).toHaveLength(1)
    expect(show('<style>p{color:red}</style><p>a</p>', 'apple').notes).toEqual([])
  })

  it('färbt im Dunkelmodus helle Flächen dunkel und hält Text lesbar', () => {
    const { body } = show(
      '<table><tr><td style="background-color: #e8f0fa; color: #1f2328;">a</td></tr></table>',
      'gmail-app',
      true,
    )
    const cell = body.querySelector('td') as HTMLElement
    const background = parseColor(cell.style.backgroundColor) as Rgb
    const color = parseColor(cell.style.color) as Rgb
    expect(contrast(background, [255, 255, 255])).toBeGreaterThan(8)
    expect(contrast(background, color)).toBeGreaterThan(4.5)
  })

  it('zeigt Clients ohne Dunkelmodus hell und sagt es', () => {
    const { html, notes } = show('<p>a</p>', 'gmx', true)
    expect(html).toContain('background: #ffffff')
    expect(notes[0]).toContain('auch im Dunkelmodus hell')
  })

  it('warnt bei Apple Mail vor dunkler Schrift ohne eigenen Hintergrund', () => {
    expect(show('<p style="color: #1f2328;">a</p>', 'apple', true).notes).toHaveLength(1)
    expect(show('<p>a</p>', 'apple', true).notes).toEqual([])
  })

  it('spiegelt die Helligkeit und behält den Farbton', () => {
    const dark = invertLightness([232, 240, 250])
    expect(dark[2]).toBeGreaterThan(dark[0])
    expect(dark[0]).toBeLessThan(60)
    expect(invertLightness([128, 128, 128]).every((value) => value > 100)).toBe(true)
  })
})
