import { describe, expect, it } from 'vitest'
import { TABLE_LAYOUTS } from '../../editor-module/table/layouts'
import { type Command, CommandRegistry } from '../commands/registry'
import { scoreCommand, searchCommands } from '../commands/search'
import {
  cleanSnapshots,
  type DraftSnapshot,
  withoutSnapshot,
  withSnapshot,
} from '../content/snapshots'
import {
  DEFAULT_SETTINGS,
  exportSettings,
  importSettings,
  parseSettings,
  withRecent,
} from './settings'

describe('Einstellungen', () => {
  it('ergänzt fehlende und ersetzt falsche Werte durch den Standard', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    const parsed = parseSettings({
      font: 'Comic Sans',
      fontSize: '12pt',
      paragraphSpacing: -5,
      favoriteColors: ['#ff0000', 'url(x)'],
      customLayouts: [{ id: 'a' }, 7],
      fremd: 1,
    })
    expect(parsed).toEqual({ ...DEFAULT_SETTINGS, fontSize: '12pt' })
  })

  it('schreibt ohne Wahl nur im Editor, auch nach dem Update von v1.x', () => {
    expect(parseSettings(undefined).workMode).toBe('editorOnly')
    expect(parseSettings({ fontSize: '12pt' }).workMode).toBe('editorOnly')
    expect(parseSettings({ workMode: 'sideBySide' }).workMode).toBe('sideBySide')
    expect(parseSettings({ workMode: 'fremd' }).workMode).toBe('editorOnly')
  })

  it('lässt Thunderbirds Knöpfe ohne Wahl stehen, auch nach dem Update von v2.0', () => {
    expect(parseSettings({ workMode: 'editorOnly' }).hideOriginalButtons).toBe(false)
    expect(parseSettings({ hideOriginalButtons: true }).hideOriginalButtons).toBe(true)
    expect(parseSettings({ hideOriginalButtons: 'ja' }).hideOriginalButtons).toBe(false)
  })

  it('merkt sich die Breite des Vorschaubereichs in vernünftigen Grenzen', () => {
    expect(parseSettings({ previewWidth: 520 }).previewWidth).toBe(520)
    expect(parseSettings({ previewWidth: 5 }).previewWidth).toBe(DEFAULT_SETTINGS.previewWidth)
  })

  it('überlebt Export und Import samt Hausstilen', () => {
    const layout = { ...TABLE_LAYOUTS[2], id: 'own-1', name: 'Mein Stil' }
    const settings = parseSettings({
      ...DEFAULT_SETTINGS,
      customLayouts: [layout],
      recentColors: ['#112233'],
    })
    expect(settings.customLayouts[0]).toEqual(layout)
    // Ohne Quick Actions, wie in Dateien älterer Versionen
    expect(importSettings(exportSettings(settings))).toEqual({ settings })
  })

  it('trägt die Quick Actions in der Datei, aber nie in den Einstellungen', () => {
    const quickActions = [
      { name: 'Archiv', color: '#1f6feb', address: 'anna@example.com', folderPath: '/Archiv' },
    ]
    const text = exportSettings(DEFAULT_SETTINGS, quickActions)
    // Ältere Versionen lesen nur Dateien mit dieser Nummer
    expect(JSON.parse(text)).toEqual({ ...DEFAULT_SETTINGS, schemaVersion: 1, quickActions })
    expect(importSettings(text)).toEqual({ settings: DEFAULT_SETTINGS, quickActions })
  })

  it('gibt weiter, was statt der Quick Actions in der Datei steht', () => {
    expect(importSettings('{"schemaVersion": 1, "quickActions": null}')).toEqual({
      settings: DEFAULT_SETTINGS,
      quickActions: null,
    })
  })

  it('lehnt fremde Dateien ab', () => {
    expect(importSettings('kein JSON')).toBeNull()
    expect(importSettings('{"schemaVersion": 99}')).toBeNull()
    expect(importSettings('[]')).toBeNull()
  })

  it('lässt in Hausstilen nur saubere Farben zu', () => {
    const settings = parseSettings({
      customLayouts: [
        {
          id: 'x',
          name: 'X',
          header: { background: 'red;position:fixed', color: '#ffffff', line: { width: 9 } },
          rows: ['#000000'],
          outer: { width: 2, style: 'solid', color: '#ff0000' },
        },
      ],
    })
    expect(settings.customLayouts[0]).toEqual({
      id: 'x',
      name: 'X',
      header: { background: '', color: '#ffffff', line: null },
      rows: ['#000000', ''],
      outer: { width: 2, style: 'solid', color: '#ff0000' },
      horizontal: null,
      vertical: null,
    })
  })

  it('behält bei den zuletzt verwendeten Befehlen auch die der anderen Linus-Add-ins', () => {
    const { recentCommands } = parseSettings({
      recentCommands: ['text.bold', 'sibling:search-addin@lod911:quick'],
    })

    expect(recentCommands).toEqual(['text.bold', 'sibling:search-addin@lod911:quick'])
    expect(
      parseSettings({ recentCommands: ['text.bold', 'mit leerzeichen'] }).recentCommands,
    ).toEqual([])
  })

  it('führt «zuletzt verwendet» ohne Doppelte', () => {
    expect(withRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    expect(withRecent(['a', 'b'], 'c', 2)).toEqual(['c', 'a'])
  })
})

describe('Zwischenstände', () => {
  const snapshot = (id: string, savedAt = 0): DraftSnapshot => ({
    id,
    savedAt,
    subject: '',
    html: '<p>x</p>',
    preview: 'x',
  })

  it('behält pro Editor nur den neuesten', () => {
    const list = withSnapshot(withSnapshot([snapshot('a')], snapshot('b')), snapshot('a', 5))
    expect(list.map(({ id, savedAt }) => `${id}${savedAt}`)).toEqual(['a5', 'b0'])
    expect(withoutSnapshot(list, 'a')).toEqual([snapshot('b')])
  })

  it('räumt Altes und Unlesbares weg', () => {
    const day = 24 * 60 * 60 * 1000
    const list = [snapshot('neu', 10 * day), snapshot('alt', 0), { id: 1 }, null]
    expect(cleanSnapshots(list, 5, 11 * day)).toEqual([snapshot('neu', 10 * day)])
    expect(cleanSnapshots('x', 5, 0)).toEqual([])
  })
})

describe('Suche der Befehlspalette', () => {
  const command = (id: string, label: string, keywords: string[] = []): Command<null> => ({
    id,
    label,
    keywords,
    run: () => undefined,
  })
  const registry = new CommandRegistry<null>()
  registry.register(
    command('bold', 'Fett', ['bold', 'strong']),
    command('table.insert', 'Tabelle einfügen', ['insert table']),
    command('table.delete', 'Tabelle löschen', ['delete table']),
    command('row.above', 'Zeile oberhalb einfügen', ['insert row above']),
    command('image', 'Bild einfügen', ['insert image', 'foto']),
  )
  const search = (query: string, recent: string[] = [], relevant: string[] = []) =>
    searchCommands(registry.all(), query, {
      recent,
      isRelevant: ({ id }) => relevant.includes(id),
    }).map(({ id }) => id)

  it('findet unscharf, deutsch und englisch', () => {
    expect(search('tbl einf')[0]).toBe('table.insert')
    expect(search('bold')).toEqual(['bold'])
    expect(search('loeschen')).toEqual(['table.delete'])
    expect(search('löschen')).toEqual(['table.delete'])
    expect(search('foto')).toEqual(['image'])
    expect(search('xyz')).toEqual([])
  })

  it('zeigt ohne Suche alles, zuletzt Verwendetes und Passendes zuerst', () => {
    expect(search('', ['image', 'bold'])).toEqual([
      'image',
      'bold',
      'table.insert',
      'table.delete',
      'row.above',
    ])
    expect(search('einf', [], ['row.above'])[0]).toBe('row.above')
  })

  it('bewertet genaue Treffer höher', () => {
    const exact = scoreCommand('fett', { label: 'Fett' })
    expect(exact).toBeGreaterThan(scoreCommand('fett', { label: 'Fettnapf Befehl' }))
  })
})
