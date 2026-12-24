import { afterEach, describe, expect, it } from 'vitest'
import { closeArea, openArea } from '../../../tests/support/editing'
import { isText } from './dom'
import { type Point, readSelection, writeSelection } from './selection'

afterEach(closeArea)

const DOCUMENTS = {
  Absätze: '<p>Hallo <b>fette <i>Welt</i></b> da</p><p><br></p><p>Ende</p>',
  Liste: '<p>a</p><ul><li>eins</li><li>zwei<ol><li>x</li><li><br></li></ol></li></ul><p>b</p>',
  Tabelle:
    '<p>vor</p><table><tbody><tr><td>a <b>b</b></td><td></td></tr><tr><td><p>c</p><p>d</p></td><td>e<br>f</td></tr></tbody></table><p>nach</p>',
  'loser Text': 'eins<br>zwei <a href="https://example.com">Link</a><div>drei</div>vier<hr>fünf',
  Signatur:
    '<p><br></p><div class="moz-signature">-- <br>\nBen Muster<br>\nStrasse  1</div><pre>a  b\nc</pre>',
  Zitatblock: '<blockquote><p>a</p>b<h2>c</h2></blockquote><p><img alt=""> d</p>',
  leer: '',
}

const INPUTS: [inputType: string, data: string | null][] = [
  ['insertText', 'x'],
  ['insertText', ' '],
  ['insertParagraph', null],
  ['insertLineBreak', null],
  ['deleteContentBackward', null],
  ['insertFromPaste', 'a\nb  c\n'],
]

/** Wiederholbarer Zufall (mulberry32), damit ein Fehler nachstellbar bleibt */
function createRandom(seed: number): (max: number) => number {
  let state = seed
  return (max) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % max
  }
}

/** Stellen, an denen ein Cursor stehen kann */
function caretPoints(root: HTMLElement): Point[] {
  const points: Point[] = []
  const visit = (node: Node) => {
    if (isText(node)) {
      for (let offset = 0; offset <= node.length; offset++) points.push({ node, offset })
      return
    }
    if (node instanceof Element && /^(P|LI|TD|H2|DIV|B|BLOCKQUOTE)$/.test(node.tagName)) {
      for (let offset = 0; offset <= node.childNodes.length; offset++) points.push({ node, offset })
    }
    node.childNodes.forEach(visit)
  }
  visit(root)
  return points
}

describe('Zufällige Eingaben', () => {
  it.each(Object.entries(DOCUMENTS))('%s: sind vollständig umkehrbar', (_, html) => {
    for (let seed = 1; seed <= 60; seed++) {
      const random = createRandom(seed)
      const { area, root, transactions } = openArea(html)
      const before = area.html
      const log: string[] = []

      for (let step = 0; step < 12; step++) {
        const points = caretPoints(root)
        const anchor = points[random(points.length)] as Point
        // Meist nur ein Cursor, manchmal eine Markierung
        const focus = random(3) === 0 ? (points[random(points.length)] as Point) : anchor
        writeSelection(root, { anchor, focus })
        const [inputType, data] = INPUTS[random(INPUTS.length)] as (typeof INPUTS)[number]
        log.push(`${inputType} in ${area.html}`)
        const context = `Startwert ${seed}:\n${log.join('\n')}`

        const event = new InputEvent('beforeinput', { inputType, data, cancelable: true })
        root.dispatchEvent(event)

        const selection = readSelection(root)
        expect(selection, context).not.toBeNull()
        expect(root.querySelector('b:empty, i:empty, a:empty'), context).toBeNull()
        expect(root.querySelector('p p, p div, p table, ul > :not(li)'), context).toBeNull()
        if (inputType === 'insertText' && data === 'x') {
          const { node, offset } = (selection as { focus: Point }).focus
          expect(isText(node) && node.data[offset - 1], context).toBe('x')
        }
      }

      const after = area.html
      for (const transaction of [...transactions].reverse()) area.revert(transaction)
      expect(area.html, `Startwert ${seed}:\n${log.join('\n')}`).toBe(before)
      for (const transaction of transactions) area.reapply(transaction)
      expect(area.html).toBe(after)
    }
  })
})
