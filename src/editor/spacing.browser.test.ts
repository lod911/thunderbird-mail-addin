import { afterEach, describe, expect, it } from 'vitest'
import { closeArea, openEditor } from '../../tests/support/editing'
import { makeBulletproof } from '../core/content/bulletproof'
import { DEFAULT_SETTINGS } from '../core/settings/settings'
import { toggleList } from '../editor-module/format/lists'
import './editor.css'

const made: Element[] = []

afterEach(() => {
  closeArea()
  for (const element of made.splice(0)) element.remove()
})

const BLOCKS = 'p, ul, ol, li'
/** Fremde Liste ohne eigene Angaben, Liste und Absätze in einer Zelle, Absätze in einem Punkt */
const REST =
  '<ol><li>f</li></ol>' +
  '<table><tbody><tr><td><p>g</p><p>h</p><ul><li>i</li></ul></td></tr></tbody></table>' +
  '<ul><li><p>j</p><p>k</p></li></ul><p>l</p>'

/** Text im Editor: Absatz, per Befehl erstellte Liste mit Unterpunkt, Absatz, dazu `REST`. */
function write(spacing: number, lineHeight = 'normal') {
  const { editor, root } = openEditor(`<p>a</p><p>[b</p><p>c</p><p>d]</p><p>e</p>${REST}`)
  root.className = 'editing-area'
  root.style.setProperty('--mail-spacing', `${spacing}px`)
  root.style.setProperty('--mail-line-height', lineHeight)
  root.style.setProperty('--mail-size', '10.5pt')
  root.style.setProperty('--mail-font', 'Arial, Helvetica, sans-serif')
  editor.changeBlocks('list.bullet', (edit, blocks) => toggleList(edit, blocks, 'bullet'))
  const second = root.querySelectorAll('li')[1] as HTMLLIElement
  getSelection()?.collapse(second, 0)
  editor.shiftListLevel('in')
  return { editor, root }
}

/** Dasselbe, wie es der Empfänger sieht: ohne die Stile des Editors. */
function send(html: string, spacing: number, lineHeight = 'normal'): HTMLElement {
  const host = document.createElement('div')
  host.style.all = 'initial'
  document.body.append(host)
  made.push(host)
  const shadow = host.attachShadow({ mode: 'open' })
  const body = document.createElement('div')
  body.innerHTML = makeBulletproof(html, {
    ...DEFAULT_SETTINGS,
    paragraphSpacing: spacing,
    lineHeight,
  })
  shadow.append(body)
  return body
}

function measures(root: ParentNode): string[] {
  return [...root.querySelectorAll<HTMLElement>(BLOCKS)].map((element) => {
    const { marginTop, marginBottom, paddingLeft, lineHeight } = getComputedStyle(element)
    const text = element.firstChild?.textContent?.slice(0, 1)
    return `${element.tagName} ${text}: ${marginTop} ${marginBottom} ${paddingLeft} ${lineHeight}`
  })
}

/** Lücke zwischen dem Absatz davor bzw. danach und der Liste */
function gaps(root: ParentNode): { above: number; below: number } {
  const list = root.querySelector('ul') as HTMLElement
  const box = list.getBoundingClientRect()
  const above = (list.previousElementSibling as HTMLElement).getBoundingClientRect()
  const below = (list.nextElementSibling as HTMLElement).getBoundingClientRect()
  // «+ 0» macht aus -0 eine 0
  const round = (value: number) => Math.round(value * 100) / 100 + 0
  return { above: round(box.top - above.bottom), below: round(below.top - box.bottom) }
}

describe('Abstände von Absätzen und Listen (S9.9)', () => {
  it.each([
    ['Keiner', 0],
    ['Normal', 8],
    ['Gross', 14],
  ])('«%s»: Liste zwischen Absätzen hält den eingestellten Abstand', (_, spacing) => {
    const { editor, root } = write(spacing)
    expect(root.querySelectorAll('ul ul li')).toHaveLength(1)
    expect(gaps(root)).toEqual({ above: spacing, below: spacing })
    expect(gaps(send(editor.html, spacing))).toEqual({ above: spacing, below: spacing })
  })

  it.each([
    ['Keiner', 0],
    ['Normal', 8],
    ['Gross', 14],
  ])('«%s»: gesendete Mail hat dieselben Abstände wie der Editor', (_, spacing) => {
    const { editor, root } = write(spacing)
    expect(measures(send(editor.html, spacing))).toEqual(measures(root))
  })

  it('schreibt neuen Listen keinen festen Abstand mehr ein', () => {
    const { root } = write(8)
    expect(root.querySelector('ul')?.style.margin).toBe('')
    expect(root.querySelector<HTMLElement>('ul ul')?.style.margin).toBe('0px')
  })

  it('lässt Listen mit eigenem Abstand, wie sie sind', () => {
    const html = '<p>a</p><ul style="margin: 8px 0px; padding-left: 28px;"><li>b</li></ul><p>c</p>'
    const { root } = openEditor(html)
    root.className = 'editing-area'
    root.style.setProperty('--mail-spacing', '0px')
    expect(gaps(root)).toEqual({ above: 8, below: 8 })
    expect(gaps(send(html, 0))).toEqual({ above: 8, below: 8 })
  })

  it('zeigt und sendet den eingestellten Zeilenabstand', () => {
    const { editor, root } = write(8, '1.5')
    const sent = send(editor.html, 8, '1.5')
    const size = Number.parseFloat(getComputedStyle(root.querySelector('p') as Element).fontSize)
    expect(Number.parseFloat(getComputedStyle(root.querySelector('p') as Element).lineHeight)).toBe(
      size * 1.5,
    )
    expect(measures(sent)).toEqual(measures(root))
    expect(sent.querySelector<HTMLElement>('.mail-text')?.style.lineHeight).toBe('1.5')
    expect(sent.querySelector<HTMLElement>('td')?.style.lineHeight).toBe('1.5')
  })

  it('schreibt ohne eigene Einstellung keinen Zeilenabstand in die Mail', () => {
    const { editor } = write(8)
    expect(makeBulletproof(editor.html, DEFAULT_SETTINGS)).not.toContain('line-height')
  })
})
