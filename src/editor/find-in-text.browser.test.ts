import { afterEach, describe, expect, it } from 'vitest'
import { findInText, firstMatchFrom, MAX_MATCHES, type TextMatch } from './find-in-text'

let host: HTMLElement | null = null
afterEach(() => {
  host?.remove()
  host = null
})

function show(html: string): HTMLElement {
  host = document.createElement('div')
  host.innerHTML = html
  document.body.append(host)
  return host
}

/** Der Text, den ein Treffer im Dokument abdeckt */
function textOf(match: TextMatch): string {
  const range = document.createRange()
  range.setStart(match.startNode, match.startOffset)
  range.setEnd(match.endNode, match.endOffset)
  return range.toString()
}

const found = (root: Node, query: string, matchCase = false) =>
  findInText([root], query, matchCase).map(textOf)

describe('Suchen im Text', () => {
  it('findet jede Stelle, ohne auf Gross- und Kleinschreibung zu achten', () => {
    const root = show('<p>Offerte für die Offerte</p><p>offerte</p>')

    expect(found(root, 'offerte')).toEqual(['Offerte', 'Offerte', 'offerte'])
    expect(found(root, 'offerte', true)).toEqual(['offerte'])
  })

  it('findet über Auszeichnungen hinweg, aber nicht über Absätze', () => {
    const root = show('<p>Lie<strong>fer</strong>termin</p><p>Liefer</p><p>termin</p>')

    expect(found(root, 'liefertermin')).toEqual(['Liefertermin'])
  })

  it('nimmt Umbrüche und mehrere Leerzeichen im Quelltext wie ein Leerzeichen', () => {
    const root = show('<p>Besten\n      Dank&nbsp;&nbsp;für <em> die</em> Antwort</p>')

    expect(found(root, 'besten dank für die antwort')).toHaveLength(1)
    expect(found(root, 'Dank  für')).toHaveLength(1)
  })

  it('trennt Zellen, Listenpunkte und Zeilenumbrüche', () => {
    const root = show(
      '<table><tr><td>Menge</td><td>Preis</td></tr></table><ul><li>eins</li><li>zwei</li></ul><p>oben<br>unten</p>',
    )

    expect(found(root, 'mengepreis')).toEqual([])
    expect(found(root, 'einszwei')).toEqual([])
    expect(found(root, 'obenunten')).toEqual([])
    expect(found(root, 'preis')).toEqual(['Preis'])
  })

  it('übergeht, was nicht zu sehen ist', () => {
    const root = show(
      '<style>.geheim { color: red }</style><p>sichtbar geheim</p><p style="display:none">geheim</p>',
    )

    expect(found(root, 'geheim')).toEqual(['geheim'])
    expect(found(root, 'color')).toEqual([])
  })

  it('sucht nichts ohne Suchwort', () => {
    const root = show('<p>a b</p>')

    expect(found(root, '')).toEqual([])
    expect(found(root, '   ')).toEqual([])
  })

  it('liest auch den gekapselten Bereich der Original-Mail, in der Reihenfolge der Bereiche', () => {
    const own = show('<p>Termin passt</p>')
    const original = document.createElement('div')
    host?.append(original)
    const shadow = original.attachShadow({ mode: 'open' })
    shadow.innerHTML = '<p>Welcher Termin?</p>'

    const matches = findInText([own.firstElementChild as Element, shadow], 'termin', false)

    expect(matches.map((match) => match.root)).toEqual([0, 1])
    expect(matches.map(textOf)).toEqual(['Termin', 'Termin'])
  })

  it('hört bei sehr vielen Treffern auf', () => {
    const root = show(`<p>${'ab '.repeat(MAX_MATCHES + 50)}</p>`)

    expect(findInText([root], 'ab', false)).toHaveLength(MAX_MATCHES)
  })

  it('beginnt beim ersten Treffer ab der Schreibmarke', () => {
    const root = show('<p>eins Wort</p><p>zwei Wort</p><p>drei Wort</p>')
    const matches = findInText([root], 'wort', false)
    const second = root.children[1]?.firstChild as Text

    expect(firstMatchFrom(matches, null)).toBe(0)
    expect(firstMatchFrom(matches, { root: 0, node: second, offset: 0 })).toBe(1)
    // Hinter dem letzten Treffer geht es vorne weiter
    const last = root.children[2]?.firstChild as Text
    expect(firstMatchFrom(matches, { root: 0, node: last, offset: 9 })).toBe(0)
    // Die Schreibmarke steht im eigenen Text, die Treffer in einem späteren Bereich
    expect(
      firstMatchFrom([{ ...(matches[0] as TextMatch), root: 1 }], {
        root: 0,
        node: last,
        offset: 9,
      }),
    ).toBe(0)
  })
})
