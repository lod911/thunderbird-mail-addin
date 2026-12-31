import { describe, expect, it } from 'vitest'
import { blockReasonOf, type MailSource } from './block-reason'

const action = { accountId: 'account1', folderPath: '/Archiv/2026' }
const target = { canAddMessages: true }
const mail = { accountId: 'account1', folderPath: '/Posteingang', isRemovable: true }
const selected = (...sources: MailSource[]) => ({ sources, isMoving: false })
const moving = { sources: [], isMoving: true }

describe('blockReasonOf', () => {
  it('gibt den Weg frei für Mails desselben Kontos, auch aus mehreren Ordnern', () => {
    const mails = selected(mail, { ...mail, folderPath: '/Posteingang/Projekt' })

    expect(blockReasonOf(action, mails, target)).toBeNull()
  })

  it('sperrt, wenn keine Mail gewählt ist', () => {
    expect(blockReasonOf(action, selected(), target)).toBe('nothingSelected')
  })

  it('sperrt, wenn die Mails in einem anderen Konto liegen', () => {
    const mails = selected({ ...mail, accountId: 'account2' })

    expect(blockReasonOf(action, mails, target)).toBe('otherAccount')
  })

  it('sperrt ganz, sobald eine einzige Mail aus einem anderen Konto dabei ist', () => {
    const mails = selected(mail, { ...mail, accountId: 'account2' })

    expect(blockReasonOf(action, mails, target)).toBe('severalAccounts')
  })

  it('sperrt, wenn es den Zielordner nicht gibt', () => {
    expect(blockReasonOf(action, selected(mail), null)).toBe('folderMissing')
  })

  it('sperrt, wenn der Zielordner keine Mails annimmt', () => {
    expect(blockReasonOf(action, selected(mail), { canAddMessages: false })).toBe('folderReadOnly')
  })

  it('sperrt, wenn eine Mail ihren Ordner nicht verlassen darf: Thunderbird kopierte sie nur', () => {
    const mails = selected(mail, { ...mail, isRemovable: false })

    expect(blockReasonOf(action, mails, target)).toBe('sourceReadOnly')
  })

  it('sperrt, wenn alle Mails schon im Zielordner liegen', () => {
    const there = { ...mail, folderPath: '/Archiv/2026' }

    expect(blockReasonOf(action, selected(there), target)).toBe('alreadyThere')
    expect(blockReasonOf(action, selected(mail, there), target)).toBeNull()
  })

  it('sperrt, solange Mails verschoben werden, was auch immer gewählt ist', () => {
    expect(blockReasonOf(action, moving, target)).toBe('moving')
    expect(blockReasonOf(action, { ...selected(mail), isMoving: true }, target)).toBe('moving')
  })

  it('nennt den fehlenden Zielordner zuerst: Daran ändern weder Auswahl noch Warten etwas', () => {
    expect(blockReasonOf(action, selected(), null)).toBe('folderMissing')
    expect(blockReasonOf(action, moving, null)).toBe('folderMissing')
  })
})
