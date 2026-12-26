import { describe, expect, it } from 'vitest'
import { parseSiblingCommands } from './siblings'

const SEARCH = 'search-addin@lod911'

describe('Befehle der anderen Linus-Add-ins lesen', () => {
  it('nimmt Befehle mit Titel, Hinweis, Kürzel und Suchwörtern an', () => {
    const parsed = parseSiblingCommands(SEARCH, {
      name: 'Linus-Suche',
      commands: [
        {
          id: 'search',
          title: 'Suche …',
          hint: 'Durchsucht Mails, Termine und Kontakte',
          keys: 'Ctrl+Shift+F',
          keywords: ['find', 'finden'],
        },
        { id: 'new-tab', title: 'Neuer Such-Tab' },
      ],
    })

    expect(parsed).toEqual({
      addonId: SEARCH,
      name: 'Linus-Suche',
      commands: [
        {
          id: 'search',
          title: 'Suche …',
          hint: 'Durchsucht Mails, Termine und Kontakte',
          keys: 'Ctrl+Shift+F',
          keywords: ['find', 'finden'],
        },
        { id: 'new-tab', title: 'Neuer Such-Tab' },
      ],
    })
  })

  it('nimmt den bekannten Namen, wenn die Antwort keinen nennt', () => {
    expect(parseSiblingCommands(SEARCH, { commands: [{ id: 'a', title: 'A' }] })?.name).toBe(
      'Linus-Suche',
    )
  })

  it('lässt einzelne Befehle weg, die nicht passen', () => {
    const parsed = parseSiblingCommands(SEARCH, {
      commands: [
        { id: '', title: 'Ohne Kennung' },
        { id: 'ohne-titel' },
        { id: 'hinweis', title: 'Hinweis ist kein Text', hint: 7 },
        { id: 'tasten', title: 'Kürzel ist kein Text', keys: ['Ctrl'] },
        { id: 'woerter', title: 'Suchwörter passen nicht', keywords: ['gut', 3, ''] },
        { id: 'ok', title: 'Bleibt', keywords: ['gut'] },
        { id: 'ok', title: 'Doppelte Kennung' },
        'kein Befehl',
        null,
      ],
    })

    expect(parsed?.commands).toEqual([{ id: 'ok', title: 'Bleibt', keywords: ['gut'] }])
  })

  it('verwirft Antworten ohne Befehle und von Unbekannten', () => {
    expect(parseSiblingCommands(SEARCH, undefined)).toBeNull()
    expect(parseSiblingCommands(SEARCH, { commands: 'nein' })).toBeNull()
    expect(parseSiblingCommands(SEARCH, { commands: [] })).toBeNull()
    expect(
      parseSiblingCommands('fremd@example.com', { commands: [{ id: 'a', title: 'A' }] }),
    ).toBeNull()
  })
})
