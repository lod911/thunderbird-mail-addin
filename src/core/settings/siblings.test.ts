import { describe, expect, it } from 'vitest'
import { LINUS_ADDONS, parseSiblingSettings, siblingsOf } from './siblings'

const CALENDAR = 'calendar-addin@lod911'

const answer = (sections: unknown, rest: Record<string, unknown> = {}) => ({ sections, ...rest })
const section = (fields: unknown[], id = 'view', title = 'Ansicht') => ({ id, title, fields })

describe('Einstellungen der anderen Linus-Add-ins lesen', () => {
  it('kennt die Linus-Add-ins in fester Reihenfolge und lässt sich selbst weg', () => {
    expect(LINUS_ADDONS.map(({ name }) => name)).toEqual([
      'Linus-Editor',
      'Linus-Kalender',
      'Linus-Mail-Viewer',
      'Linus-Suche',
    ])
    expect(siblingsOf('mail-addin@lod911').map(({ id }) => id)).toEqual([
      CALENDAR,
      'mail-viewer-addin@lod911',
      'search-addin@lod911',
    ])
  })

  it('nimmt Auswahl, Haken und Farbe an', () => {
    const parsed = parseSiblingSettings(
      CALENDAR,
      answer(
        [
          section([
            {
              key: 'weekStart',
              kind: 'select',
              label: 'Woche beginnt am',
              hint: 'Gilt für alle Ansichten',
              value: 'monday',
              options: [
                { value: 'monday', label: 'Montag' },
                { value: 'sunday', label: 'Sonntag' },
              ],
            },
            { key: 'showWeekNumbers', kind: 'check', label: 'Kalenderwochen zeigen', value: true },
            { key: 'todayColor', kind: 'color', label: 'Farbe für heute', value: '#ff8800' },
          ]),
        ],
        { name: 'Linus-Kalender' },
      ),
    )

    expect(parsed).toEqual({
      addonId: CALENDAR,
      name: 'Linus-Kalender',
      sections: [
        {
          id: 'view',
          title: 'Ansicht',
          fields: [
            {
              key: 'weekStart',
              kind: 'select',
              label: 'Woche beginnt am',
              hint: 'Gilt für alle Ansichten',
              value: 'monday',
              options: [
                { value: 'monday', label: 'Montag' },
                { value: 'sunday', label: 'Sonntag' },
              ],
            },
            { key: 'showWeekNumbers', kind: 'check', label: 'Kalenderwochen zeigen', value: true },
            { key: 'todayColor', kind: 'color', label: 'Farbe für heute', value: '#ff8800' },
          ],
        },
      ],
    })
  })

  it('nimmt den bekannten Namen, wenn die Antwort keinen nennt', () => {
    const parsed = parseSiblingSettings(
      CALENDAR,
      answer([section([{ key: 'a', kind: 'check', label: 'A', value: false }])]),
    )
    expect(parsed?.name).toBe('Linus-Kalender')
  })

  it('übernimmt «gesperrt» und eine Farbe ohne Wert (Vorgabe)', () => {
    const parsed = parseSiblingSettings(
      CALENDAR,
      answer([
        section([
          { key: 'a', kind: 'check', label: 'A', value: false, disabled: true },
          { key: 'c', kind: 'color', label: 'C', value: '' },
        ]),
      ]),
    )
    expect(parsed?.sections[0]?.fields).toEqual([
      { key: 'a', kind: 'check', label: 'A', value: false, disabled: true },
      { key: 'c', kind: 'color', label: 'C', value: '' },
    ])
  })

  it('lässt weg, was es nicht versteht, statt alles zu verwerfen', () => {
    const parsed = parseSiblingSettings(
      CALENDAR,
      answer([
        section([
          { key: 'slider', kind: 'range', label: 'Neu in einer späteren Version', value: 3 },
          { key: 'ok', kind: 'check', label: 'Bleibt', value: true },
          { key: 'falsch', kind: 'check', label: 'Haken mit Text', value: 'ja' },
          { key: 'farbe', kind: 'color', label: 'Keine Farbe', value: 'javascript:alert(1)' },
          { key: 'wahl', kind: 'select', label: 'Ohne Auswahl', value: 'x' },
          {
            key: 'wahl2',
            kind: 'select',
            label: 'Wert fehlt in der Auswahl',
            value: 'x',
            options: [{ value: 'y', label: 'Y' }],
          },
          { kind: 'check', label: 'Ohne Schlüssel', value: true },
          null,
        ]),
        section([{ key: 'nur', kind: 'range', label: 'Unbekannt', value: 1 }], 'leer', 'Leer'),
        'kein Abschnitt',
      ]),
    )

    expect(parsed?.sections).toEqual([
      {
        id: 'view',
        title: 'Ansicht',
        fields: [{ key: 'ok', kind: 'check', label: 'Bleibt', value: true }],
      },
    ])
  })

  it('verwirft eine Antwort ohne brauchbaren Inhalt und Antworten von Unbekannten', () => {
    expect(parseSiblingSettings(CALENDAR, undefined)).toBeNull()
    expect(parseSiblingSettings(CALENDAR, { sections: 'nein' })).toBeNull()
    // Ohne Einstellungen ist das Add-in trotzdem da: Seine Gruppe zeigt dann nur «Über»
    expect(parseSiblingSettings(CALENDAR, answer([]))?.sections).toEqual([])
    expect(
      parseSiblingSettings(
        'fremd@example.com',
        answer([section([{ key: 'a', kind: 'check', label: 'A', value: true }])]),
      ),
    ).toBeNull()
  })
})
