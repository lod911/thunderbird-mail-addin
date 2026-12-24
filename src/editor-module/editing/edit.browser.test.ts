import { afterEach, describe, expect, it } from 'vitest'
import { closeArea, openArea } from '../../../tests/support/editing'
import type { Edit } from './edit'
import { applyOperation } from './operations'

afterEach(closeArea)

type Change = (edit: Edit, find: (selector: string) => HTMLElement) => void
const textOf = (element: HTMLElement) => element.firstChild as Text

/** Jede Änderung: Ergebnis prüfen, zurücknehmen, wiederholen. */
const CASES: [string, string, Change, string][] = [
  [
    'Text einfügen',
    '<p>ab</p>',
    (edit, find) => edit.replaceText(textOf(find('p')), 1, 0, 'X'),
    '<p>aXb</p>',
  ],
  [
    'Text löschen',
    '<p>abc</p>',
    (edit, find) => edit.replaceText(textOf(find('p')), 1, 1, ''),
    '<p>ac</p>',
  ],
  [
    'Knoten einfügen',
    '<p>a</p>',
    (edit, find) => edit.insertNode(document.createElement('hr'), edit.root, find('p')),
    '<hr><p>a</p>',
  ],
  ['Knoten entfernen', '<p>a</p><hr>', (edit, find) => edit.removeNode(find('hr')), '<p>a</p>'],
  [
    'Knoten verschieben',
    '<p>a</p><hr>',
    (edit, find) => edit.moveNode(find('hr'), edit.root, find('p')),
    '<hr><p>a</p>',
  ],
  [
    'Knoten umhüllen',
    '<p>a<i>b</i>c</p>',
    (edit, find) => {
      const nodes = [...find('p').childNodes].slice(0, 2)
      edit.wrapNodes(nodes, document.createElement('b'))
    },
    '<p><b>a<i>b</i></b>c</p>',
  ],
  [
    'Knoten auspacken',
    '<p><b>a<i>b</i></b>c</p>',
    (edit, find) => edit.unwrapElement(find('b')),
    '<p>a<i>b</i>c</p>',
  ],
  [
    'Attribut setzen',
    '<p align="left">a</p>',
    (edit, find) => edit.setAttribute(find('p'), 'align', 'right'),
    '<p align="right">a</p>',
  ],
  [
    'Attribut entfernen',
    '<p align="left">a</p>',
    (edit, find) => edit.setAttribute(find('p'), 'align', null),
    '<p>a</p>',
  ],
  [
    'Stil setzen',
    '<p style="color: red;">a</p>',
    (edit, find) => edit.setStyle(find('p'), 'text-align', 'right'),
    '<p style="color: red; text-align: right;">a</p>',
  ],
  [
    'letzten Stil entfernen',
    '<p style="color: red;">a</p>',
    (edit, find) => edit.setStyle(find('p'), 'color', null),
    '<p>a</p>',
  ],
]

describe('Edit', () => {
  it.each(CASES)('%s ist umkehrbar', (_, before, change, after) => {
    const { area, root } = openArea(before)
    const find = (selector: string) => root.querySelector(selector) as HTMLElement

    const transaction = area.transact('test', (edit) => change(edit, find))

    expect(area.html).toBe(after)
    if (!transaction) throw new Error('Keine Transaktion')
    area.revert(transaction)
    expect(area.html).toBe(before)
    area.reapply(transaction)
    expect(area.html).toBe(after)
  })

  it('zeichnet nichts auf, wenn sich nichts ändert', () => {
    const { area, root, transactions } = openArea('<p align="left">ab</p>')
    const p = root.querySelector('p') as HTMLElement

    const transaction = area.transact('test', (edit) => {
      edit.replaceText(textOf(p), 0, 2, 'ab')
      edit.setAttribute(p, 'align', 'left')
      edit.wrapNodes([], document.createElement('b'))
    })

    expect(transaction).toBeNull()
    expect(transactions).toEqual([])
  })

  it('nimmt alles zurück, wenn eine Änderung mittendrin scheitert', () => {
    const { area, root } = openArea('<p>ab</p>')

    expect(() =>
      area.transact('test', (edit) => {
        edit.replaceText(textOf(root.querySelector('p') as HTMLElement), 0, 1, '')
        throw new Error('Absichtlich')
      }),
    ).toThrow('Absichtlich')

    expect(area.html).toBe('<p>ab</p>')
  })

  it('lehnt Operationen ab, die nicht zum DOM passen', () => {
    const { root } = openArea('<p>ab</p><hr>')
    const p = root.querySelector('p') as HTMLElement
    const hr = root.querySelector('hr') as HTMLElement

    expect(() =>
      applyOperation({
        type: 'replaceText',
        node: textOf(p),
        offset: 0,
        removed: 'x',
        inserted: '',
      }),
    ).toThrow()
    expect(() =>
      applyOperation({ type: 'insertNode', node: hr, parent: p, before: null }),
    ).toThrow()
    expect(() =>
      applyOperation({ type: 'removeNode', node: hr, parent: p, before: null }),
    ).toThrow()
  })
})

describe('Markierung bei Änderungen', () => {
  const SELECTION_CASES: [string, string, Change, string][] = [
    [
      'Text davor eingefügt',
      '<p>ab[cd]e</p>',
      (edit, find) => edit.replaceText(textOf(find('p')), 0, 0, 'XY'),
      '<p>XYab[cd]e</p>',
    ],
    [
      'markierter Text teilweise gelöscht',
      '<p>a[bcd]e</p>',
      (edit, find) => edit.replaceText(textOf(find('p')), 2, 2, ''),
      '<p>a[b]e</p>',
    ],
    [
      'Knoten davor eingefügt',
      '<p>a</p><p>b|</p>',
      (edit, find) => edit.insertNode(document.createElement('hr'), edit.root, find('p')),
      '<hr><p>a</p><p>b|</p>',
    ],
    [
      'Knoten mit dem Cursor verschoben',
      '<p>a|</p><hr>',
      (edit, find) => edit.moveNode(find('p'), edit.root, null),
      '<hr><p>a|</p>',
    ],
    [
      'Knoten mit dem Cursor entfernt',
      '<p>a<b>b|</b>c</p>',
      (edit, find) => edit.removeNode(find('b')),
      '<p>a|c</p>',
    ],
    [
      'umhüllt und zusammengeführt',
      '<p><b>a</b><i>b[c</i>d]</p>',
      (edit, find) => edit.unwrapElement(find('i')),
      '<p><b>a</b>b[cd]</p>',
    ],
  ]

  it.each(SELECTION_CASES)('%s: bleibt an derselben Stelle', (_, before, change, after) => {
    const { area, root, show } = openArea(before)
    const find = (selector: string) => root.querySelector(selector) as HTMLElement

    const transaction = area.transact('test', (edit) => change(edit, find))

    expect(show()).toBe(after)
    if (!transaction) throw new Error('Keine Transaktion')
    area.revert(transaction)
    expect(show()).toBe(before)
    area.reapply(transaction)
    expect(show()).toBe(after)
  })
})

describe('Aufräumen nach einer Transaktion', () => {
  const touch: Change = (edit, find) => edit.setAttribute(find('i'), 'title', 'x')
  const NORMALIZE_CASES: [string, string, Change, string][] = [
    [
      'entfernt leer gewordene Format-Elemente samt leeren Eltern',
      '<p>a<b><i>b</i></b>c</p>',
      (edit, find) => edit.replaceText(textOf(find('i')), 0, 1, ''),
      '<p>ac</p>',
    ],
    [
      'führt gleiche Nachbarn zusammen, auch verschachtelt',
      '<p><b>a<u>b</u></b><i>x</i><b><u>c</u>d</b></p>',
      (edit, find) => edit.removeNode(find('i')),
      '<p><b>a<u>bc</u>d</b></p>',
    ],
    [
      'lässt verschiedene Nachbarn getrennt',
      '<p><b style="color: red;">a</b><i>x</i><b>b</b></p>',
      (edit, find) => edit.removeNode(find('i')),
      '<p><b style="color: red;">a</b><b>b</b></p>',
    ],
    [
      'behält Sprungziele',
      '<p><a name="ziel"></a><i>x</i><a id="z"></a></p>',
      touch,
      '<p><a name="ziel"></a><i title="x">x</i><a id="z"></a></p>',
    ],
    [
      'behält ein Format-Element, das eine leere Zeile offen hält',
      '<p><b><br></b><i>x</i></p>',
      touch,
      '<p><b><br></b><i title="x">x</i></p>',
    ],
    [
      'lässt unberührte Absätze in Ruhe',
      '<p><i>x</i></p><p><b>a</b><b>b</b><span></span></p>',
      touch,
      '<p><i title="x">x</i></p><p><b>a</b><b>b</b><span></span></p>',
    ],
  ]

  it.each(NORMALIZE_CASES)('%s', (_, before, change, after) => {
    const { area, root } = openArea(before)
    const transaction = area.transact('test', (edit) =>
      change(edit, (selector) => root.querySelector(selector) as HTMLElement),
    )

    expect(area.html).toBe(after)
    if (!transaction) throw new Error('Keine Transaktion')
    area.revert(transaction)
    expect(area.html).toBe(before)
  })
})
