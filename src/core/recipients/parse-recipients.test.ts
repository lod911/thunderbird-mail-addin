import { describe, expect, it } from 'vitest'
import {
  type AddressRecipient,
  formatRecipient,
  isSameRecipient,
  isValidEmail,
  parseRecipients,
} from './parse-recipients'

const address = (email: string, name = ''): AddressRecipient => ({ kind: 'address', name, email })

const ANNA = address('anna@example.com', 'Anna Muster')
const BEAT = address('beat@example.com')

describe('parseRecipients', () => {
  it.each([
    ['nackte Adresse', 'beat@example.com', [BEAT]],
    ['Name mit Adresse', 'Anna Muster <anna@example.com>', [ANNA]],
    ['Adresse nur in spitzen Klammern', '<beat@example.com>', [BEAT]],
    ['ohne Abstand vor der Klammer', 'Anna Muster<anna@example.com>', [ANNA]],
    ['Leerraum rundherum', '  Anna   Muster  < anna@example.com >  ', [ANNA]],
  ])('erkennt: %s', (_, text, expected) => {
    expect(parseRecipients(text)).toEqual(expected)
  })

  it.each([
    ['Komma', 'Anna Muster <anna@example.com>, beat@example.com'],
    ['Semikolon', 'Anna Muster <anna@example.com>; beat@example.com'],
    ['Zeilenumbruch', 'Anna Muster <anna@example.com>\r\nbeat@example.com\n'],
    ['überzählige Trenner', ' ;, Anna Muster <anna@example.com>;;\n , beat@example.com;'],
  ])('trennt bei: %s', (_, text) => {
    expect(parseRecipients(text)).toEqual([ANNA, BEAT])
  })

  it('liest Namen in Anführungszeichen samt Trennzeichen und Escapes', () => {
    expect(
      parseRecipients(
        String.raw`"Muster, Anna; Bern" <anna@example.com>, "Beat \"Bö\" \\ Muster" <beat@example.com>`,
      ),
    ).toEqual([
      address('anna@example.com', 'Muster, Anna; Bern'),
      address('beat@example.com', String.raw`Beat "Bö" \ Muster`),
    ])
  })

  it('verschluckt nach einem offenen Anführungszeichen keine weiteren Empfänger', () => {
    expect(parseRecipients('"Anna <anna@example.com>; beat@example.com')).toEqual([
      address('anna@example.com', '"Anna'),
      BEAT,
    ])
  })

  it.each([
    ['einfach', 'mailto:beat@example.com'],
    ['gross geschrieben', 'MAILTO:beat@example.com'],
    ['mit Parametern', 'mailto:beat@example.com?subject=Hallo'],
    ['kodiert', 'mailto:beat%40example.com'],
    ['in Klammern', '<mailto:beat@example.com>'],
  ])('versteht mailto: %s', (_, text) => {
    expect(parseRecipients(text)).toEqual([BEAT])
  })

  it.each([
    'Anna',
    'anna@',
    'Anna Muster <anna>',
    'Anna <anna@example.com> Beat',
    'Anna <anna@example.com> Beat <beat@example.com>',
    'anna@example.com beat@example.com',
    '"Muster, Anna"',
    'mailto:',
    'mailto:%zz@example.com%',
    '<>',
  ])('behält Ungültiges als Text: %s', (text) => {
    expect(parseRecipients(` ${text} ; beat@example.com`)).toEqual([address(text), BEAT])
  })

  it('liefert für leeren Text nichts', () => {
    expect(parseRecipients('')).toEqual([])
    expect(parseRecipients(' ,;\n ')).toEqual([])
  })
})

describe('isValidEmail', () => {
  it.each([
    'anna@example.com',
    'anna.muster@mail.example.com',
    'anna+news@example.com',
    'anna@müller.example.com',
    "o'neill_1-x@example.com",
    'ANNA@EXAMPLE.COM',
  ])('lässt zu: %s', (email) => {
    expect(isValidEmail(email)).toBe(true)
  })

  it.each([
    '',
    'anna',
    'anna.example.com',
    '@example.com',
    'anna@',
    'anna@@example.com',
    'anna@bern@example.com',
    'anna muster@example.com',
    ' anna@example.com',
    'anna@example.com\n',
    'anna\u200b@example.com',
    '.anna@example.com',
    'anna.@example.com',
    'an..na@example.com',
    'anna@.example.com',
    'anna@example.com.',
    'anna@example..com',
    'anna@-example.com',
    'anna@example.com,beat',
    '<anna@example.com>',
  ])('lehnt ab: %j', (email) => {
    expect(isValidEmail(email)).toBe(false)
  })
})

describe('formatRecipient', () => {
  it.each([
    [BEAT, 'beat@example.com'],
    [ANNA, 'Anna Muster <anna@example.com>'],
    [address('anna@example.com', 'Zoë Müller-Öz'), 'Zoë Müller-Öz <anna@example.com>'],
    [address('anna@example.com', 'Muster, Anna'), '"Muster, Anna" <anna@example.com>'],
    [
      address('anna@example.com', String.raw`A "B" \ C`),
      String.raw`"A \"B\" \\ C" <anna@example.com>`,
    ],
    [address('Tippfehler'), 'Tippfehler'],
  ])('formatiert %j', (recipient, expected) => {
    expect(formatRecipient(recipient)).toBe(expected)
  })

  it.each([
    'Anna',
    'Muster, Anna; Bern',
    'Dr. Anna <Bern>',
    String.raw`"A" \ 'B' \\`,
    'anna@example.com',
    'Anna  Muster ',
    '安娜',
  ])('ergibt nach dem Zerlegen wieder dasselbe: %j', (name) => {
    const recipient = address('anna@example.com', name)

    expect(parseRecipients(formatRecipient(recipient))).toEqual([recipient])
  })

  it('schleust keine Kopfzeilen ein', () => {
    const injected = [
      address('anna@example.com', 'Anna\r\nBcc: beat@example.com'),
      address('anna@example.com\nBcc: beat@example.com'),
      address('anna@example.com', 'Anna\u2028Muster\u0000'),
    ].map(formatRecipient)

    for (const text of injected) expect(text).not.toMatch(/[\p{Cc}\u2028\u2029]/u)
    expect(injected[0]).toBe('"Anna Bcc: beat@example.com" <anna@example.com>')
  })
})

describe('isSameRecipient', () => {
  it('vergleicht Adressen ohne Gross-/Kleinschreibung und ohne den Namen', () => {
    expect(isSameRecipient(ANNA, address('Anna@Example.COM', 'Andere'))).toBe(true)
    expect(isSameRecipient(ANNA, BEAT)).toBe(false)
  })

  it('vergleicht Verteilerlisten über die Kennung', () => {
    const list = { kind: 'mailingList', id: 'l1', name: 'Team' } as const

    expect(isSameRecipient(list, { ...list, name: 'Umbenannt' })).toBe(true)
    expect(isSameRecipient(list, { ...list, id: 'l2' })).toBe(false)
    expect(isSameRecipient(list, address('l1'))).toBe(false)
  })
})
