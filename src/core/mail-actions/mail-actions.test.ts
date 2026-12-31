import { describe, expect, it } from 'vitest'
import { type MailAction, parseMailActions } from './mail-actions'

const action = (changes: Partial<Record<keyof MailAction, unknown>> = {}) => ({
  id: 'a1',
  name: 'Archiv',
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: '/Archiv/2026',
  ...changes,
})

describe('gespeicherte Quick Actions lesen', () => {
  it('übernimmt gültige Einträge in ihrer Reihenfolge', () => {
    const stored = [action({ id: 'b', name: 'Zuletzt' }), action({ id: 'a', name: 'Archiv' })]

    expect(parseMailActions(stored)).toEqual(stored)
  })

  it('liefert eine leere Liste, wenn nichts oder keine Liste gespeichert ist', () => {
    for (const stored of [undefined, null, 'kaputt', 7, { 0: action() }]) {
      expect(parseMailActions(stored)).toEqual([])
    }
  })

  it.each([
    ['kein Objekt', 'kaputt'],
    ['null', null],
    ['Kennung fehlt', action({ id: undefined })],
    ['Kennung mit Zeichen, die in keinen Knopfnamen passen', action({ id: 'a"] b' })],
    ['Name fehlt', action({ name: undefined })],
    ['Name nur aus Leerzeichen', action({ name: '   ' })],
    ['Name mit 31 Zeichen', action({ name: 'x'.repeat(31) })],
    ['Name mit Zeilenumbruch', action({ name: 'Archiv\nneu' })],
    ['Farbe ist kein Farbwert', action({ color: 'red;}' })],
    ['Konto fehlt', action({ accountId: '' })],
    ['Ordnerpfad ohne Schrägstrich am Anfang', action({ folderPath: 'Archiv' })],
  ])('verwirft nur den kaputten Eintrag: %s', (_, broken) => {
    const before = action({ id: 'vorher', name: 'Vorher' })
    const after = action({ id: 'nachher', name: 'Nachher' })

    expect(parseMailActions([before, broken, after])).toEqual([before, after])
  })

  it('nimmt 30 Zeichen an und zählt ein Bildzeichen als eines', () => {
    const stored = [action({ name: '📁'.repeat(30) })]

    expect(parseMailActions(stored)).toEqual(stored)
  })

  it('behält Sonderzeichen im Namen', () => {
    const stored = [action({ name: '{ $a } "Büro" <b> & \\ \'x\'' })]

    expect(parseMailActions(stored)).toEqual(stored)
  })

  it('behält bei doppelter Kennung nur den ersten Eintrag', () => {
    const first = action()

    expect(parseMailActions([first, action({ name: 'Anders' })])).toEqual([first])
  })

  it('behält bei gleichem Namen im selben Konto nur den ersten, in einem anderen Konto beide', () => {
    const first = action()
    const elsewhere = action({ id: 'a3', accountId: 'account2' })

    expect(parseMailActions([first, action({ id: 'a2' }), elsewhere])).toEqual([first, elsewhere])
  })

  it('lässt fremde Felder weg', () => {
    expect(parseMailActions([{ ...action(), fremd: 1 }])).toEqual([action()])
  })
})
