import { describe, expect, it } from 'vitest'
import type { ImportedActions, LeftOut } from './transfer'
import { exportReport, importReport, leftOutText } from './transfer-report'

const missing = (name: string): LeftOut => ({
  label: `«${name}»`,
  reason: 'accountMissing',
  detail: 'fremd@example.com',
})
const imported = (more: Partial<ImportedActions> = {}): ImportedActions => ({
  added: 0,
  replaced: 0,
  leftOut: [],
  tooMany: 0,
  isUnreadable: false,
  ...more,
})

describe('Was weggelassen wurde', () => {
  it('steht nach Grund geordnet, mit der Adresse des fehlenden Kontos', () => {
    const leftOut: LeftOut[] = [
      missing('Archiv'),
      { label: 'Eintrag 3', reason: 'name' },
      missing('Belege'),
    ]
    expect(leftOutText(leftOut)).toBe(
      'Weggelassen: 3 Quick Actions. ' +
        'Kein Konto mit dieser Adresse: «Archiv» (fremd@example.com), «Belege» (fremd@example.com). ' +
        'Name fehlt oder ist zu lang: Eintrag 3.',
    )
  })

  it('bleibt bei vielen kurz: nennt die ersten fünf und zählt den Rest', () => {
    const text = leftOutText(Array.from({ length: 50 }, (_, at) => missing(`Nr ${at + 1}`)))
    expect(text).toContain('Weggelassen: 50 Quick Actions.')
    expect(text).toContain('«Nr 5» (fremd@example.com) und 45 weitere.')
    expect(text).not.toContain('«Nr 6»')
  })

  it('kürzt eine sehr lange Adresse', () => {
    const detail = `${'x'.repeat(200)}@example.com`
    const text = leftOutText([{ ...missing('Archiv'), detail }])
    expect(text).toContain(`(${'x'.repeat(60)}…)`)
  })

  it('zählt Einträge über der Grenze dazu', () => {
    expect(leftOutText([], 300)).toBe(
      'Weggelassen: 300 Quick Actions. Mehr als 200 in der Datei: 300 nicht gelesen.',
    )
  })

  it('ist leer, wenn nichts fehlt', () => {
    expect(leftOutText([])).toBe('')
  })
})

describe('Meldung nach dem Einlesen', () => {
  it('nennt ohne Quick Actions nur die Einstellungen', () => {
    expect(importReport(imported())).toBe('Einstellungen übernommen.')
  })

  it('zählt neue und ersetzte und sagt, wie neue Knöpfe in die Leiste kommen', () => {
    expect(importReport(imported({ added: 1 }))).toBe(
      'Einstellungen übernommen, dazu 1 Quick Action. ' +
        'Neue Knöpfe ziehst du über «Anpassen…» in die oberste Leiste.',
    )
    expect(importReport(imported({ replaced: 2 }))).toBe(
      'Einstellungen übernommen, dazu 2 Quick Actions.',
    )
  })

  it('hängt an, was weggelassen wurde', () => {
    expect(importReport(imported({ replaced: 1, leftOut: [missing('Archiv')] }))).toBe(
      'Einstellungen übernommen, dazu 1 Quick Action. Weggelassen: 1 Quick Action. ' +
        'Kein Konto mit dieser Adresse: «Archiv» (fremd@example.com).',
    )
  })

  it('sagt, wenn die Quick Actions unlesbar sind oder sich nicht speichern liessen', () => {
    expect(importReport(imported({ isUnreadable: true }))).toBe(
      'Einstellungen übernommen. Die Quick Actions in der Datei sind nicht lesbar und fehlen.',
    )
    expect(importReport(null)).toBe(
      'Einstellungen übernommen, aber die Quick Actions nicht. Versuche es nochmals.',
    )
  })
})

describe('Meldung nach dem Speichern oder Kopieren', () => {
  it('sagt nur dann mehr, wenn Quick Actions fehlen', () => {
    expect(exportReport('Kopiert.', { leftOut: [] })).toBe('Kopiert.')
    expect(
      exportReport('Kopiert.', {
        leftOut: [{ label: '«Alt»', reason: 'accountGone' }],
      }),
    ).toBe('Kopiert. Weggelassen: 1 Quick Action. Konto gelöscht: «Alt».')
    expect(exportReport('Kopiert.', null)).toBe(
      'Kopiert. Die Quick Actions fehlen: Sie liessen sich nicht lesen.',
    )
  })
})
