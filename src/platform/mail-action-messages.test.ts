import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import texts from '../_locales/de/messages.json'
import { refusalText } from './mail-action-messages'

beforeEach(() => {
  const getMessage = (key: keyof typeof texts, substitutions: string[] = []) =>
    (texts[key]?.message ?? '').replace(/\$(\d)/g, (_, n) => substitutions[n - 1] ?? '')
  vi.stubGlobal('messenger', { i18n: { getMessage } })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Absage einer Quick Action', () => {
  it.each([
    ['folderMissing', 'Zielordner gibt es nicht'],
    ['targetUncertain', 'nicht sicher'],
    ['folderReadOnly', 'nimmt keine Mails an'],
    ['nothingSelected', 'keine Mail markiert'],
    ['severalAccounts', 'mehreren Konten'],
    ['otherAccount', 'anderen Konto'],
    ['alreadyThere', 'schon im Zielordner'],
    ['sourceReadOnly', 'Aus diesem Ordner'],
    ['moving', 'werden gerade Mails verschoben'],
  ] as const)('nennt bei «%s» die Quick Action und den Grund', (reason, text) => {
    expect(refusalText(reason, { name: 'Archiv' })).toContain(text)
    expect(refusalText(reason, { name: 'Archiv' })).toContain('«Archiv»')
  })
})
