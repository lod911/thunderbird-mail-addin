import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openArea, type TestArea } from '../../../tests/support/editing'

afterEach(closeArea)

const BACKSPACE = '{Backspace}'
const DELETE = '{Delete}'
const ENTER = '{Enter}'
const SHIFT_ENTER = '{Shift>}{Enter}{/Shift}'

/** Echte Tastatureingaben in Firefox; danach alles zurücknehmen und wiederholen. */
async function typeAndCheck(before: string, keys: string, after: string): Promise<TestArea> {
  const test = openArea(before)
  const start = test.show()
  await userEvent.keyboard(keys)
  expect(test.show()).toBe(after)

  for (const transaction of [...test.transactions].reverse()) test.area.revert(transaction)
  expect(test.show()).toBe(start)
  for (const transaction of test.transactions) test.area.reapply(transaction)
  expect(test.show()).toBe(after)
  return test
}

type Case = [name: string, before: string, keys: string, after: string]

describe('Tippen', () => {
  const CASES: Case[] = [
    ['mitten im Wort', '<p>Ha|o</p>', 'll', '<p>Hall|o</p>'],
    ['im leeren Absatz', '<p>|<br></p>', 'a', '<p>a|</p>'],
    ['im leeren Absatz hinter dem unsichtbaren <br>', '<p><br>|</p>', 'a', '<p>a|</p>'],
    ['im ganz leeren Bereich', '|', 'a', '<p>a|</p>'],
    ['übernimmt das Format der Stelle', '<p><b>a|</b>b</p>', 'x', '<p><b>ax|</b>b</p>'],
    ['ersetzt die Markierung', '<p>a[bc]d</p>', 'x', '<p>ax|d</p>'],
    ['ersetzt ein fettes Wort fett', '<p>a <b>[bc]</b> d</p>', 'x', '<p>a <b>x|</b> d</p>'],
    ['nach einem Bild', '<p><img alt="">|</p>', 'a', '<p><img alt="">a|</p>'],
    ['Sonderzeichen bleiben Text', '<p>|<br></p>', '<b>*&', '<p>&lt;b&gt;*&amp;|</p>'],
    [
      'zwischen zwei Tabellen',
      '<table><tbody><tr><td>a</td></tr></tbody></table>|<table><tbody><tr><td>b</td></tr></tbody></table>',
      'x',
      '<table><tbody><tr><td>a</td></tr></tbody></table><p>x|</p><table><tbody><tr><td>b</td></tr></tbody></table>',
    ],
  ]
  it.each(CASES)('%s', async (_, ...args) => {
    await typeAndCheck(...args)
  })
})

describe('Leerzeichen bleiben sichtbar', () => {
  const CASES: Case[] = [
    ['zwischen Wörtern normal', '<p>a|</p>', ' b', '<p>a b|</p>'],
    ['am Ende geschützt', '<p>a|</p>', ' ', '<p>a&nbsp;|</p>'],
    ['mehrere', '<p>a|</p>', '   b', '<p>a&nbsp;&nbsp; b|</p>'],
    ['am Absatzanfang', '<p>|a</p>', ' ', '<p>&nbsp;|a</p>'],
    ['vor formatiertem Text', '<p>a|<b>b</b></p>', ' ', '<p>a |<b>b</b></p>'],
    ['vor formatiertem Leerzeichen', '<p>a|<b> b</b></p>', ' ', '<p>a&nbsp;|<b> b</b></p>'],
    ['nach formatiertem Leerzeichen', '<p><b>a </b>|b</p>', ' ', '<p><b>a </b>&nbsp;|b</p>'],
    ['in <pre> unverändert', '<pre>a|b</pre>', '  ', '<pre>a  |b</pre>'],
    ['nach dem Löschen dazwischen', '<p>a x| b</p>', BACKSPACE, '<p>a&nbsp;| b</p>'],
    ['nach dem Löschen am Ende', '<p>a x|</p>', BACKSPACE, '<p>a&nbsp;|</p>'],
    ['unsichtbarer Umbruch im Quelltext', '<p>a|\n</p>', 'b', '<p>ab|</p>'],
    ['Absatz beim Leerzeichen geteilt', '<p>a |b</p>', ENTER, '<p>a&nbsp;</p><p>|b</p>'],
    ['Zeile beim Leerzeichen geteilt', '<p>a| b</p>', SHIFT_ENTER, '<p>a<br>|&nbsp;b</p>'],
  ]
  it.each(CASES)('%s', async (_, ...args) => {
    await typeAndCheck(...args)
  })
})

describe('Enter', () => {
  const CASES: Case[] = [
    ['teilt den Absatz', '<p>a|b</p>', ENTER, '<p>a</p><p>|b</p>'],
    ['am Ende', '<p>a|</p>', ENTER, '<p>a</p><p>|<br></p>'],
    ['am Anfang', '<p>|a</p>', ENTER, '<p><br></p><p>|a</p>'],
    [
      'behält Format und Absatzstil',
      '<p style="color: red;">a<b>b|c</b>d</p>',
      ENTER,
      '<p style="color: red;">a<b>b</b></p><p style="color: red;"><b>|c</b>d</p>',
    ],
    [
      'schreibt im selben Format weiter',
      '<p><b>a|</b></p>',
      `${ENTER}b`,
      '<p><b>a</b></p><p><b>b|</b></p>',
    ],
    [
      'beendet einen Link',
      '<p><a href="https://example.com">a|</a></p>',
      `${ENTER}b`,
      '<p><a href="https://example.com">a</a></p><p>b|</p>',
    ],
    ['nach einer Überschrift folgt ein Absatz', '<h1>a|</h1>', ENTER, '<h1>a</h1><p>|<br></p>'],
    ['mitten in der Überschrift', '<h1>a|b</h1>', ENTER, '<h1>a</h1><h1>|b</h1>'],
    ['Kennungen bleiben eindeutig', '<p id="x">a|b</p>', ENTER, '<p id="x">a</p><p>|b</p>'],
    ['Listenpunkt', '<ul><li>a|b</li></ul>', ENTER, '<ul><li>a</li><li>|b</li></ul>'],
    ['ersetzt die Markierung', '<p>a[b]c</p>', ENTER, '<p>a</p><p>|c</p>'],
    [
      'in der Zelle neue Zeile',
      '<table><tbody><tr><td>a|</td></tr></tbody></table>',
      `${ENTER}b`,
      '<table><tbody><tr><td>a<br>b|</td></tr></tbody></table>',
    ],
    [
      'teilt die Signatur nicht',
      '<div class="moz-signature">Ben|Muster</div>',
      ENTER,
      '<div class="moz-signature">Ben<br>|Muster</div>',
    ],
    ['einfaches div', '<div>a|b</div>', ENTER, '<div>a</div><div>|b</div>'],
    ['loser Text', 'a|b', ENTER, 'a<br>|b'],
  ]
  it.each(CASES)('%s', async (_, ...args) => {
    await typeAndCheck(...args)
  })
})

describe('Shift+Enter', () => {
  const CASES: Case[] = [
    ['mitten im Text', '<p>a|b</p>', SHIFT_ENTER, '<p>a<br>|b</p>'],
    ['am Ende', '<p>a|</p>', SHIFT_ENTER, '<p>a<br>|<br></p>'],
    ['am Ende, dann tippen', '<p>a|</p>', `${SHIFT_ENTER}b`, '<p>a<br>b|</p>'],
    ['in fettem Text', '<p><b>a|b</b></p>', SHIFT_ENTER, '<p><b>a<br>|b</b></p>'],
  ]
  it.each(CASES)('%s', async (_, ...args) => {
    await typeAndCheck(...args)
  })
})

describe('Löschen', () => {
  const TABLE = '<table><tbody><tr><td>x</td><td>y</td></tr></tbody></table>'
  const CASES: Case[] = [
    ['Zeichen zurück', '<p>ab|c</p>', BACKSPACE, '<p>a|c</p>'],
    ['Zeichen vorwärts', '<p>a|bc</p>', DELETE, '<p>a|c</p>'],
    ['Wort zurück', '<p>foo bar|</p>', '{Control>}{Backspace}{/Control}', '<p>foo&nbsp;|</p>'],
    ['letztes Zeichen', '<p>a|</p>', BACKSPACE, '<p>|<br></p>'],
    [
      'letztes fettes Zeichen, dann tippen',
      '<p><b>a|</b></p>',
      `${BACKSPACE}b`,
      '<p><b>b|</b></p>',
    ],
    ['Zeilenumbruch', '<p>a<br>|b</p>', BACKSPACE, '<p>a|b</p>'],
    ['führt Absätze zusammen', '<p>a</p><p>|b</p>', BACKSPACE, '<p>a|b</p>'],
    ['führt vorwärts zusammen', '<p>a|</p><p><b>b</b>c</p>', DELETE, '<p>a|<b>b</b>c</p>'],
    ['leerer Absatz danach', '<p>a</p><p>|<br></p>', BACKSPACE, '<p>a|</p>'],
    ['leerer Absatz davor', '<p><br></p><h2>|b</h2>', BACKSPACE, '<h2>|b</h2>'],
    [
      'markierte Tabelle zwischen Absätzen',
      `<p>a</p>[${TABLE}]<p>b</p>`,
      BACKSPACE,
      '<p>a</p><p>|b</p>',
    ],
    ['markierte Tabelle am Ende', `<p>a</p>[${TABLE}]`, BACKSPACE, '<p>a|</p>'],
    ['über mehrere Absätze', '<p>a[b</p><p>x</p><p>c]d</p>', BACKSPACE, '<p>a|d</p>'],
    ['bis zum Absatzende', '<p>a[b</p><p>c]</p>', BACKSPACE, '<p>a|</p>'],
    ['Trennlinie davor', '<p>a</p><hr><p>|b</p>', BACKSPACE, '<p>a</p><p>|b</p>'],
    ['Trennlinie danach', '<p>a|</p><hr><p>b</p>', DELETE, '<p>a|</p><p>b</p>'],
    ['am Anfang passiert nichts', '<p>|a</p>', BACKSPACE, '<p>|a</p>'],
    ['Listenpunkte', '<ul><li>a</li><li>|b</li></ul>', BACKSPACE, '<ul><li>a|b</li></ul>'],
    [
      'letzter Listenpunkt in den Absatz davor',
      '<p>a[b</p><ul><li>c]d</li></ul>',
      BACKSPACE,
      '<p>a|d</p>',
    ],
    [
      'verschachtelter Listenpunkt',
      '<ul><li>a[b<ul><li>c]d</li><li>e</li></ul></li></ul>',
      BACKSPACE,
      '<ul><li>a|d<ul><li>e</li></ul></li></ul>',
    ],
    ['ganze Tabelle', `<p>a[b</p>${TABLE}<p>c]d</p>`, BACKSPACE, '<p>a|d</p>'],
    [
      'über Zellen: leert sie, Struktur bleibt',
      '<table><tbody><tr><td>a[b</td><td>c</td><td>d]e</td></tr></tbody></table>',
      BACKSPACE,
      '<table><tbody><tr><td>a|</td><td><br></td><td>e</td></tr></tbody></table>',
    ],
    [
      'Absatz bis in die Tabelle: Tabelle bleibt',
      '<p>a[b</p><table><tbody><tr><td>x</td><td>y]z</td></tr></tbody></table>',
      BACKSPACE,
      '<p>a|</p><table><tbody><tr><td><br></td><td>z</td></tr></tbody></table>',
    ],
    ['loser Text vor einem Absatz', 'a[b<p>c]d</p>e', BACKSPACE, 'a|d<br>e'],
    ['Absatz vor losem Text', '<p>a[b</p>c]d<br>e', BACKSPACE, '<p>a|d<br>e</p>'],
    ['alles', '<p>[a</p><p>b]</p>', BACKSPACE, '<p>|<br></p>'],
    ['alles, loser Text', '[a<br>b]', BACKSPACE, '<p>|<br></p>'],
  ]
  it.each(CASES)('%s', async (_, ...args) => {
    await typeAndCheck(...args)
  })

  it('Ctrl+A und tippen ersetzt den ganzen Text', async () => {
    const { area } = openArea('<p>a|</p><p><b>b</b></p>')

    await userEvent.keyboard('{Control>}a{/Control}x')

    expect(area.html).toBe('<p>x</p>')
  })
})

describe('Zwischenablage (reiner Text bis S1.8)', () => {
  it('schneidet aus und fügt wieder ein', async () => {
    const { show } = openArea('<p>a[b</p><p>c]d</p>')

    await userEvent.keyboard('{Control>}x{/Control}')
    expect(show()).toBe('<p>a|d</p>')
    await userEvent.keyboard('{Control>}v{/Control}')

    expect(show()).toMatch(/^<p>ab<\/p>(<p><br><\/p>)?<p>c\|d<\/p>$/)
  })
})

describe('Änderungen, die der Browser selbst macht', () => {
  it('werden aufgezeichnet und sind umkehrbar', async () => {
    const { area, root, transactions } = openArea('<p>ab|</p>')

    // Ohne beforeinput, also wie eine nicht abfangbare Eingabe
    document.execCommand('insertText', false, 'c')
    root.querySelector('p')?.setAttribute('title', 'x')
    await vi.waitFor(() => expect(transactions.length).toBeGreaterThan(0))

    const after = '<p title="x">abc</p>'
    expect(area.html).toBe(after)
    for (const transaction of [...transactions].reverse()) area.revert(transaction)
    expect(area.html).toBe('<p>ab</p>')
    for (const transaction of transactions) area.reapply(transaction)
    expect(area.html).toBe(after)
  })

  it('zeichnet mehrere Schritte am selben Knoten in der richtigen Reihenfolge auf', async () => {
    const { area, root, transactions } = openArea('<p>ab|</p><hr>')
    const p = root.querySelector('p') as HTMLElement

    ;(p.firstChild as Text).data = 'abc'
    ;(p.firstChild as Text).data = 'abcd'
    p.setAttribute('title', 'x')
    p.setAttribute('title', 'y')
    p.append(document.createElement('br'), 'neu')
    root.querySelector('hr')?.remove()
    await vi.waitFor(() => expect(transactions).toHaveLength(1))

    const after = area.html
    expect(after).toBe('<p title="y">abcd<br>neu</p>')
    const [transaction] = transactions
    if (!transaction) throw new Error('Keine Transaktion')
    area.revert(transaction)
    expect(area.html).toBe('<p>ab</p><hr>')
    area.reapply(transaction)
    expect(area.html).toBe(after)
  })

  it('fasst eine Eingabe über eine Eingabemethode zu einer Transaktion zusammen', async () => {
    const { root, transactions, area } = openArea('<p>a|</p>')
    const text = root.querySelector('p')?.firstChild as Text

    root.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    text.data = 'a^'
    await Promise.resolve()
    text.data = 'aê'
    await Promise.resolve()
    expect(transactions).toEqual([])
    root.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'ê' }))

    expect(transactions).toHaveLength(1)
    expect(area.html).toBe('<p>aê</p>')
  })

  it('zeichnet Attribute des Bereichs selbst und das Laden nicht auf', async () => {
    const { area, root, transactions } = openArea('<p>a|</p>')

    root.setAttribute('aria-label', 'x')
    area.load('<p>neu</p>')
    await new Promise((resolve) => setTimeout(resolve))

    expect(transactions).toEqual([])
  })
})

describe('Korrekturvorschlag der Rechtschreibprüfung', () => {
  it('ersetzt das Wort im gemeldeten Bereich', () => {
    const { root, show } = openArea('<p>ein <b>Feler</b> hier|</p>')
    const word = root.querySelector('b')?.firstChild as Text
    const event = new InputEvent('beforeinput', {
      inputType: 'insertReplacementText',
      data: 'Fehler',
      cancelable: true,
      targetRanges: [
        new StaticRange({ startContainer: word, startOffset: 0, endContainer: word, endOffset: 5 }),
      ],
    })
    root.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(show()).toBe('<p>ein <b>Fehler|</b> hier</p>')
  })
})

it('reagiert nach destroy() nicht mehr', async () => {
  const { area, transactions } = openArea('<p>a|</p>')
  area.destroy()

  await userEvent.keyboard('b')

  expect(transactions).toEqual([])
})
