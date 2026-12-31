import { describe, expect, it } from 'vitest'
import { describeSettings, withSetting } from './describe'
import { DEFAULT_SETTINGS, type Settings } from './settings'

const settings = (fields: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...fields })
const field = (current: Settings, key: string) =>
  describeSettings(current)
    .flatMap((section) => section.fields)
    .find((candidate) => candidate.key === key)

describe('Einstellungen als Beschreibung', () => {
  it('ordnet die Felder in vier Abschnitte', () => {
    const sections = describeSettings(settings())

    expect(sections.map(({ id, title }) => [id, title])).toEqual([
      ['work', 'Arbeitsweise'],
      ['text', 'Text'],
      ['send', 'Antworten und Senden'],
      ['images', 'Bilder und Sicherung'],
    ])
    expect(sections.map(({ fields }) => fields.map(({ key }) => key))).toEqual([
      ['workMode', 'hideOriginalButtons'],
      ['font', 'fontSize', 'paragraphSpacing', 'lineHeight', 'autoFormat'],
      ['replyHeader', 'sendCheck'],
      ['imageMaxWidth', 'snapshotDays'],
    ])
  })

  it('nennt zu jeder Auswahl den Wert als Text und die Wahlmöglichkeiten', () => {
    expect(field(settings(), 'paragraphSpacing')).toEqual({
      key: 'paragraphSpacing',
      kind: 'select',
      label: 'Abstand nach einem Absatz',
      value: '8',
      options: [
        { value: '0', label: 'Keiner (wie Outlook)' },
        { value: '4', label: 'Klein' },
        { value: '8', label: 'Normal' },
        { value: '14', label: 'Gross' },
      ],
    })
    const font = field(settings(), 'font')
    expect(font?.kind === 'select' && font.options.slice(0, 2)).toEqual([
      { value: 'Arial', label: 'Arial' },
      { value: 'Calibri', label: 'Calibri (mit Ersatzschrift)' },
    ])
    expect(field(settings(), 'replyHeader')).toEqual({
      key: 'replyHeader',
      kind: 'check',
      label: 'Antwortkopf wie in Outlook (Von, Gesendet, An, Betreff)',
      value: true,
    })
  })

  it('erklärt die Arbeitsweise und bietet das Ausblenden der Knöpfe nur bei «Nur Editor»', () => {
    const editorOnly = field(settings(), 'workMode')
    const sideBySide = field(settings({ workMode: 'sideBySide' }), 'workMode')

    expect(editorOnly?.hint).toMatch(
      /^Jede neue Mail, .+ Eine Änderung gilt ab der nächsten Mail\.$/,
    )
    expect(sideBySide?.hint).toMatch(/^Das Thunderbird-Fenster bleibt sichtbar\./)
    const buttons = field(settings(), 'hideOriginalButtons')
    expect(buttons?.kind).toBe('check')
    // Die oberste Leiste bleibt, wie der User sie eingerichtet hat
    expect(buttons?.label).toMatch(/ in Ordnerspalte und Lesefenster ausblenden$/)
    expect(field(settings({ workMode: 'sideBySide' }), 'hideOriginalButtons')).toBeUndefined()
  })
})

describe('Ein Feld ändern', () => {
  it('setzt die Wahl und macht aus Zahlen wieder Zahlen', () => {
    expect(withSetting(settings(), 'sendCheck', 'all')?.sendCheck).toBe('all')
    expect(withSetting(settings(), 'imageMaxWidth', '0')?.imageMaxWidth).toBe(0)
    expect(withSetting(settings(), 'replyHeader', false)?.replyHeader).toBe(false)
  })

  it('lässt alles andere, wie es ist', () => {
    const before = settings({ favoriteColors: ['#112233'] })

    expect(withSetting(before, 'font', 'Verdana')).toEqual({ ...before, font: 'Verdana' })
  })

  it('lehnt ab, was nicht zur Wahl steht', () => {
    expect(withSetting(settings(), 'sendCheck', 'manchmal')).toBeNull()
    expect(withSetting(settings(), 'imageMaxWidth', 0)).toBeNull()
    expect(withSetting(settings(), 'replyHeader', 'true')).toBeNull()
    expect(withSetting(settings(), 'recentColors', ['#112233'])).toBeNull()
    expect(withSetting(settings(), 'gibtEsNicht', true)).toBeNull()
    expect(withSetting(settings(), null, true)).toBeNull()
    // Bei «Editor und Thunderbird-Fenster» steht das Ausblenden nicht zur Wahl
    expect(
      withSetting(settings({ workMode: 'sideBySide' }), 'hideOriginalButtons', true),
    ).toBeNull()
  })
})
