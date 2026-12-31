import { describe, expect, it } from 'vitest'
import { followFolder, isMoveToTrash } from './follow-folder'
import type { MailAction } from './mail-actions'

const place = (folderPath: string, accountId = 'account1') => ({ accountId, folderPath })
const action = (id: string, folderPath: string, accountId?: string): MailAction => ({
  id,
  name: `Name ${id}`,
  color: '#1f6feb',
  ...place(folderPath, accountId),
})

describe('Quick Actions einem Ordner nachführen', () => {
  it('ersetzt den Pfad des umbenannten Ordners in jeder Quick Action, die auf ihn zeigt', () => {
    const actions = [action('a', '/Kunden'), action('b', '/Archiv'), action('c', '/Kunden')]

    expect(followFolder(actions, place('/Kunden'), place('/Klienten'))).toEqual([
      action('a', '/Klienten'),
      action('b', '/Archiv'),
      action('c', '/Klienten'),
    ])
  })

  it('führt den Pfad nach, wenn ein Ordner darüber umbenannt oder verschoben ist', () => {
    const actions = [action('a', '/Kunden/2026/Offen')]

    expect(followFolder(actions, place('/Kunden'), place('/Ablage/Kunden'))).toEqual([
      action('a', '/Ablage/Kunden/2026/Offen'),
    ])
  })

  it.each([
    ['ein Ordner, dessen Name gleich beginnt', '/Kunden alt/x'],
    ['ein gleichnamiger Ordner weiter unten', '/Ablage/Kunden'],
    ['der Ordner darüber', '/'],
    ['andere Gross- und Kleinschreibung', '/kunden'],
  ])('ändert nichts: %s', (_, folderPath) => {
    expect(followFolder([action('a', folderPath)], place('/Kunden'), place('/Neu'))).toBeNull()
  })

  it('ändert nichts, wenn der Ordner in einem anderen Konto liegt', () => {
    const actions = [action('a', '/Kunden', 'account2')]

    expect(followFolder(actions, place('/Kunden'), place('/Neu'))).toBeNull()
  })

  it('führt auch das Konto nach, wenn der Ordner in ein anderes verschoben ist', () => {
    const moved = followFolder(
      [action('a', '/Kunden/Offen')],
      place('/Kunden'),
      place('/Kunden', 'account2'),
    )

    expect(moved).toEqual([action('a', '/Kunden/Offen', 'account2')])
  })

  it('übernimmt Umlaute und Sonderzeichen unverändert', () => {
    const name = '/Büro $& $1 (100 %) [neu] + Söhne.*'
    const named = followFolder([action('a', '/Kunden/x')], place('/Kunden'), place(name))

    expect(named).toEqual([action('a', `${name}/x`)])
    expect(followFolder(named ?? [], place(name), place('/Kunden'))).toEqual([
      action('a', '/Kunden/x'),
    ])
  })
})

describe('Verschieben in den Papierkorb erkennen', () => {
  it.each([
    ['in den Papierkorb', '/Kunden', '/Trash/Kunden', true],
    ['tiefer in den Papierkorb', '/Kunden', '/Trash/Alt/Kunden', true],
    ['aus dem Papierkorb heraus', '/Trash/Kunden', '/Kunden', false],
    ['innerhalb des Papierkorbs', '/Trash/Kunden', '/Trash/Alt', false],
    ['in einen Ordner, der ähnlich heisst', '/Kunden', '/Trash alt/Kunden', false],
    ['der Papierkorb selbst heisst neu', '/Müll', '/Trash', false],
  ])('%s', (_, from, to, expected) => {
    expect(isMoveToTrash(from, to, ['/Trash'])).toBe(expected)
  })
})
