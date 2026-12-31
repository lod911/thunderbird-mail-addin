import { describe, expect, it } from 'vitest'
import { blockReasonOf } from './block-reason'

const action = { accountId: 'account1', folderPath: '/Archiv/2026' }
const target = { canAddMessages: true }
const mail = { accountId: 'account1', folderPath: '/Posteingang', isRemovable: true }

describe('blockReasonOf', () => {
  it('gibt den Weg frei für Mails desselben Kontos, auch aus mehreren Ordnern', () => {
    const mails = [mail, { ...mail, folderPath: '/Posteingang/Projekt' }]

    expect(blockReasonOf(action, mails, target)).toBeNull()
  })

  it('sperrt, wenn keine Mail gewählt ist', () => {
    expect(blockReasonOf(action, [], target)).toBe('nothingSelected')
  })

  it('sperrt, wenn die Mails in einem anderen Konto liegen', () => {
    const mails = [{ ...mail, accountId: 'account2' }]

    expect(blockReasonOf(action, mails, target)).toBe('otherAccount')
  })

  it('sperrt ganz, sobald eine einzige Mail aus einem anderen Konto dabei ist', () => {
    const mails = [mail, { ...mail, accountId: 'account2' }]

    expect(blockReasonOf(action, mails, target)).toBe('severalAccounts')
  })

  it('sperrt, wenn es den Zielordner nicht gibt', () => {
    expect(blockReasonOf(action, [mail], null)).toBe('folderMissing')
  })

  it('sperrt, wenn der Zielordner keine Mails annimmt', () => {
    expect(blockReasonOf(action, [mail], { canAddMessages: false })).toBe('folderReadOnly')
  })

  it('sperrt, wenn eine Mail ihren Ordner nicht verlassen darf: Thunderbird kopierte sie nur', () => {
    const mails = [mail, { ...mail, isRemovable: false }]

    expect(blockReasonOf(action, mails, target)).toBe('sourceReadOnly')
  })

  it('sperrt, wenn alle Mails schon im Zielordner liegen', () => {
    const mails = [{ ...mail, folderPath: '/Archiv/2026' }]

    expect(blockReasonOf(action, mails, target)).toBe('alreadyThere')
    expect(blockReasonOf(action, [mail, ...mails], target)).toBeNull()
  })

  it('nennt den fehlenden Zielordner auch ohne gewählte Mail: Daran ändert keine Auswahl etwas', () => {
    expect(blockReasonOf(action, [], null)).toBe('folderMissing')
  })
})
