import { describe, expect, it } from 'vitest'
import { recipientsOfVCard } from './vcard'

const vCard = (...lines: string[]) =>
  ['BEGIN:VCARD', 'VERSION:4.0', ...lines, 'END:VCARD', ''].join('\r\n')

describe('recipientsOfVCard', () => {
  it('liefert je Adresse einen Empfänger, die bevorzugte zuerst', () => {
    expect(
      recipientsOfVCard(
        vCard(
          'FN:Karl Müller',
          'EMAIL:zwei@example.com',
          'EMAIL;TYPE="work,home";PREF=1:eins@example.com',
          'item1.EMAIL;TYPE=home:drei@example.com',
        ),
      ),
    ).toEqual([
      { kind: 'address', name: 'Karl Müller', email: 'eins@example.com' },
      { kind: 'address', name: 'Karl Müller', email: 'zwei@example.com' },
      { kind: 'address', name: 'Karl Müller', email: 'drei@example.com' },
    ])
  })

  it('liest umbrochene Zeilen und geschützte Zeichen', () => {
    const text = vCard('FN:Muster\\, Anna \\\\ Verein', ' \\nBern', 'EMAIL:anna@exam', '\tple.com')

    expect(recipientsOfVCard(text)).toEqual([
      { kind: 'address', name: 'Muster, Anna \\ Verein Bern', email: 'anna@example.com' },
    ])
  })

  it('setzt den Namen nötigenfalls aus Vor- und Nachname zusammen', () => {
    const names = (...lines: string[]) =>
      recipientsOfVCard(vCard(...lines, 'EMAIL:a@example.com')).map(({ name }) => name)

    expect(names('N:Muster;Anna;Maria;;')).toEqual(['Anna Muster'])
    expect(names('FN:', 'N:Muster')).toEqual(['Muster'])
    expect(names()).toEqual([''])
  })

  it('lässt weg, woran man nicht schreiben kann', () => {
    expect(recipientsOfVCard(vCard('FN:Anna'))).toEqual([])
    expect(recipientsOfVCard(vCard('FN:Anna', 'EMAIL:', 'EMAIL:anna@'))).toEqual([])
  })
})
