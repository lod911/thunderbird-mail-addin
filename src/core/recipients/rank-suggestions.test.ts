import { describe, expect, it } from 'vitest'
import { highlightParts, rankSuggestions } from './rank-suggestions'
import type { Recipient } from './recipient'

const contact = (name: string, email: string): Recipient => ({ kind: 'address', name, email })
const list = (id: string, name: string): Recipient => ({ kind: 'mailingList', id, name })

const names = (recipients: Recipient[]) =>
  recipients.map((recipient) =>
    recipient.kind === 'address' ? recipient.name || recipient.email : recipient.name,
  )
const search = (query: string, candidates: Recipient[], existing: Recipient[] = []) =>
  names(rankSuggestions(query, candidates, existing))

describe('rankSuggestions: Reihenfolge', () => {
  it('ordnet Namensanfang vor Wortanfang vor Adressanfang vor Treffer irgendwo', () => {
    const candidates = [
      contact('Susanne Keller', 'keller@example.com'),
      contact('Zoe Muster', 'anna.z@example.com'),
      contact('Peter Annaheim', 'peter@example.com'),
      contact('Anna Beispiel', 'beispiel@example.com'),
    ]

    expect(search('ann', candidates)).toEqual([
      'Anna Beispiel',
      'Peter Annaheim',
      'Zoe Muster',
      'Susanne Keller',
    ])
  })

  it('findet den zweiten Teil eines Doppelnamens als Wortanfang', () => {
    const candidates = [
      contact('Urs Ameier', 'urs@example.com'),
      contact('Zoe Muster-Meier', 'zoe@example.com'),
    ]

    expect(search('mei', candidates)).toEqual(['Zoe Muster-Meier', 'Urs Ameier'])
  })

  it('ordnet bei Gleichstand alphabetisch, Umlaute wie im Deutschen', () => {
    const candidates = [
      contact('Test Zeller', 'z@example.com'),
      contact('Test Özil', 'oe@example.com'),
      contact('Test Affolter', 'a@example.com'),
      contact('Test Oswald', 'os@example.com'),
    ]

    expect(search('test', candidates)).toEqual([
      'Test Affolter',
      'Test Oswald',
      'Test Özil',
      'Test Zeller',
    ])
  })

  it('behält bei gleichem Namen die Reihenfolge des Adressbuchs', () => {
    const candidates = [
      contact('Anna Beispiel', 'zwei@example.com'),
      contact('Anna Beispiel', 'eins@example.com'),
    ]

    expect(rankSuggestions('anna', candidates, [])).toEqual(candidates)
  })

  it('liefert höchstens so viele Treffer wie verlangt, die besten zuerst', () => {
    const candidates = Array.from({ length: 12 }, (_, i) =>
      contact(`Anna ${String.fromCharCode(76 - i)}`, `a${i}@example.com`),
    )

    expect(rankSuggestions('anna', candidates, [])).toHaveLength(8)
    expect(names(rankSuggestions('anna', candidates, [], 2))).toEqual(['Anna A', 'Anna B'])
  })
})

describe('rankSuggestions: Vergleich', () => {
  const mueller = contact('Jürg Müller', 'jm@example.com')

  it.each(['müller', 'MÜLLER', 'muller', 'mueller', 'mu\u0308ller', 'jurg mueller'])(
    'findet «Jürg Müller» mit «%s»',
    (query) => {
      expect(search(query, [mueller])).toEqual(['Jürg Müller'])
    },
  )

  it('findet die ausgeschriebene Form auch mit Umlaut', () => {
    expect(search('müll', [contact('Eva Mueller', 'eva@example.com')])).toEqual(['Eva Mueller'])
  })

  it('ignoriert Akzente', () => {
    expect(search('rene', [contact('René Muster', 'rm@example.com')])).toEqual(['René Muster'])
  })

  it('verlangt alle Wörter, in beliebiger Reihenfolge', () => {
    const candidates = [
      contact('Anna Beispiel', 'anna@example.com'),
      contact('Anna Muster', 'muster@example.com'),
    ]

    expect(search('an bei', candidates)).toEqual(['Anna Beispiel'])
    expect(search('Beispiel, An', candidates)).toEqual(['Anna Beispiel'])
  })

  it('findet über die Adresse, auch mit begonnener spitzer Klammer', () => {
    const candidates = [contact('Anna Beispiel', 'info@example.com')]

    expect(search('info@ex', candidates)).toEqual(['Anna Beispiel'])
    expect(search('Anna <inf', candidates)).toEqual(['Anna Beispiel'])
  })

  it('findet nichts, wenn nichts passt', () => {
    expect(search('xyz', [mueller])).toEqual([])
  })

  it.each(['', '   ', ' , '])('schlägt bei leerer Eingabe «%s» nichts vor', (query) => {
    expect(search(query, [mueller])).toEqual([])
  })
})

describe('rankSuggestions: Weglassen', () => {
  it('lässt eingetragene Adressen weg, ohne Rücksicht auf Gross-/Kleinschreibung', () => {
    const candidates = [
      contact('Anna Beispiel', 'Anna@Example.com'),
      contact('Anna Muster', 'am@example.com'),
    ]

    expect(search('anna', candidates, [contact('', 'anna@example.com')])).toEqual(['Anna Muster'])
  })

  it('zeigt eine Adresse aus zwei Adressbüchern nur einmal, lieber mit Namen', () => {
    const candidates = [
      contact('', 'anna@example.com'),
      contact('Anna Beispiel', 'ANNA@example.com'),
      contact('Anna B.', 'anna@example.com'),
    ]

    expect(search('anna@', candidates)).toEqual(['Anna Beispiel'])
  })

  it('lässt Kontakte ohne Adresse weg', () => {
    expect(search('anna', [contact('Anna Beispiel', ' ')])).toEqual([])
  })

  it('findet Verteilerlisten und unterscheidet sie über die Kennung', () => {
    const candidates = [list('1', 'Team Bern'), list('2', 'Team Bern'), list('1', 'Team Bern')]

    expect(rankSuggestions('team', candidates, [])).toEqual([candidates[0], candidates[1]])
    expect(rankSuggestions('team', candidates, [list('1', 'Umbenannt')])).toEqual([candidates[1]])
  })
})

describe('highlightParts', () => {
  const marked = (query: string, text: string) =>
    highlightParts(query, text)
      .map((part) => (part.isMatch ? `[${part.text}]` : part.text))
      .join('')

  it.each([
    ['bei', 'Anna Beispiel', 'Anna [Bei]spiel'],
    ['an bei', 'Anna Beispiel', '[An]na [Bei]spiel'],
    ['mueller', 'Jürg Müller', 'Jürg [Müller]'],
    ['mull', 'Jürg Müller', 'Jürg [Müll]er'],
    ['müller', 'Eva Mueller', 'Eva [Mueller]'],
    // Der Wortanfang ist der Grund für den Treffer, nicht die erste Fundstelle
    ['an', 'Susanne Anders', 'Susanne [An]ders'],
    ['xyz', 'Anna', 'Anna'],
    ['', 'Anna', 'Anna'],
    ['an anna', 'Anna', '[Anna]'],
    ['b', '<b>fett</b>', '<[b]>fett</b>'],
  ])('hebt «%s» in «%s» hervor', (query, text, expected) => {
    expect(marked(query, text)).toBe(expected)
  })
})
