import { FONTS } from '../../editor-module/format/styles'
import type { BorderLine } from '../../editor-module/table/cell-style'
import type { TableLayout } from '../../editor-module/table/layouts'
import type { TransferredAction } from '../mail-actions/transfer'

export const SETTINGS_VERSION = 1

/** Wann die Senden-Prüfung das Senden anhält */
export type SendCheckMode = 'off' | 'errors' | 'all'

/**
 * `editorOnly`: Verfassen-Fenster versteckt, gesendet wird im Editor.
 * `sideBySide`: Verfassen-Fenster sichtbar, mit «Übernehmen» und Senden dort.
 */
export type WorkMode = 'editorOnly' | 'sideBySide'

export interface Settings {
  schemaVersion: typeof SETTINGS_VERSION
  workMode: WorkMode
  /** Thunderbirds eigene Knöpfe zum Verfassen ausblenden; wirkt nur bei `editorOnly` */
  hideOriginalButtons: boolean
  /** Name aus FONTS */
  font: string
  fontSize: string
  /** Abstand nach einem Absatz in Pixel */
  paragraphSpacing: number
  /** Zeilenabstand des ganzen Texts: 'normal' (Standard der Schrift) oder ein Faktor */
  lineHeight: string
  /** Beim Tippen «1. » und «- » zu Listen, «->» zum Pfeil und «:)» zum Emoji machen */
  autoFormat: boolean
  /** Antwortkopf im Outlook-Stil beim Übernehmen */
  replyHeader: boolean
  sendCheck: SendCheckMode
  /** Bilder beim Einfügen auf diese Breite verkleinern; 0 = nie */
  imageMaxWidth: number
  /** Wie viele Tage ein Zwischenstand aufbewahrt wird */
  snapshotDays: number
  /** Breite des Vorschaubereichs in Pixel */
  previewWidth: number
  favoriteColors: string[]
  recentColors: string[]
  customLayouts: TableLayout[]
  /** Zuletzt gewähltes Layout für neue Tabellen */
  tableLayout: string
  recentCommands: string[]
  recentEmojis: string[]
  codeLanguage: string
}

export const DEFAULT_SETTINGS: Settings = {
  schemaVersion: SETTINGS_VERSION,
  workMode: 'editorOnly',
  hideOriginalButtons: false,
  font: 'Arial',
  fontSize: '10.5pt',
  paragraphSpacing: 8,
  lineHeight: 'normal',
  autoFormat: true,
  replyHeader: true,
  sendCheck: 'errors',
  imageMaxWidth: 1200,
  snapshotDays: 14,
  previewWidth: 460,
  favoriteColors: [],
  recentColors: [],
  customLayouts: [],
  tableLayout: 'plain',
  recentCommands: [],
  recentEmojis: [],
  codeLanguage: 'text',
}

export const MAX_RECENT = 10

/** Wählbare Zeilenabstände; 'normal' überlässt ihn der Schrift */
export const LINE_HEIGHTS: readonly string[] = ['normal', '1', '1.15', '1.5', '2']

/** Setzt einen Wert an den Anfang einer «zuletzt verwendet»-Liste. */
export function withRecent(list: readonly string[], value: string, max = MAX_RECENT): string[] {
  return [value, ...list.filter((entry) => entry !== value)].slice(0, max)
}

/**
 * Liest Einstellungen aus Speicher oder Import-Datei. Jeder Wert wird einzeln geprüft;
 * Unbekanntes und Falsches fällt auf den Standard zurück.
 */
export function parseSettings(input: unknown): Settings {
  const source = isRecord(input) ? input : {}
  const read = <K extends keyof Settings>(key: K, isValid: (value: unknown) => boolean) =>
    (isValid(source[key]) ? source[key] : DEFAULT_SETTINGS[key]) as Settings[K]
  const numberBetween = (min: number, max: number) => (value: unknown) =>
    typeof value === 'number' && value >= min && value <= max
  const strings = (pattern: RegExp, max: number) => (value: unknown) =>
    Array.isArray(value) &&
    value.length <= max &&
    value.every((entry) => typeof entry === 'string' && pattern.test(entry))
  const color = /^#[\da-f]{6}$/i
  return {
    schemaVersion: SETTINGS_VERSION,
    workMode: read('workMode', (value) => ['editorOnly', 'sideBySide'].includes(value as string)),
    hideOriginalButtons: read('hideOriginalButtons', (value) => typeof value === 'boolean'),
    font: read('font', (value) => FONTS.some(({ name }) => name === value)),
    fontSize: read('fontSize', (value) => typeof value === 'string' && /^\d+(\.5)?pt$/.test(value)),
    paragraphSpacing: read('paragraphSpacing', numberBetween(0, 40)),
    lineHeight: read('lineHeight', (value) => LINE_HEIGHTS.includes(value as string)),
    autoFormat: read('autoFormat', (value) => typeof value === 'boolean'),
    replyHeader: read('replyHeader', (value) => typeof value === 'boolean'),
    sendCheck: read('sendCheck', (value) => ['off', 'errors', 'all'].includes(value as string)),
    imageMaxWidth: read('imageMaxWidth', numberBetween(0, 10_000)),
    snapshotDays: read('snapshotDays', numberBetween(1, 365)),
    previewWidth: read('previewWidth', numberBetween(240, 4000)),
    favoriteColors: read('favoriteColors', strings(color, 50)),
    recentColors: read('recentColors', strings(color, MAX_RECENT)),
    customLayouts: Array.isArray(source.customLayouts)
      ? source.customLayouts.map(parseLayout).filter((layout) => layout !== null)
      : [],
    tableLayout: read('tableLayout', (value) => typeof value === 'string' && value.length < 100),
    // Auch die Befehle der anderen Linus-Add-ins: «sibling:<Add-in>:<Befehl>»
    recentCommands: read('recentCommands', strings(/^[\w.:@-]{1,120}$/, MAX_RECENT)),
    recentEmojis: read('recentEmojis', strings(/^.{1,12}$/u, 30)),
    codeLanguage: read('codeLanguage', (value) => typeof value === 'string' && value.length < 30),
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Farben landen in HTML-Attributen: nur saubere Werte zulassen. */
const parseHex = (value: unknown): string =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : ''

function parseLine(value: unknown): BorderLine | null {
  if (!isRecord(value)) return null
  const color = parseHex(value.color)
  const styles = ['solid', 'dashed', 'dotted', 'double']
  if (!color || !styles.includes(value.style as string)) return null
  if (![1, 2, 3].includes(value.width as number)) return null
  return {
    width: value.width as BorderLine['width'],
    style: value.style as BorderLine['style'],
    color,
  }
}

function parseLayout(value: unknown): TableLayout | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null
  }
  const header = isRecord(value.header) ? value.header : {}
  const rows = Array.isArray(value.rows) ? value.rows : []
  return {
    id: value.id.slice(0, 60),
    name: value.name.slice(0, 60),
    header: {
      background: parseHex(header.background),
      color: parseHex(header.color),
      line: parseLine(header.line),
    },
    rows: [parseHex(rows[0]), parseHex(rows[1])],
    outer: parseLine(value.outer),
    horizontal: parseLine(value.horizontal),
    vertical: parseLine(value.vertical),
  }
}

/** Inhalt der Export-Datei; ohne Angabe fehlen darin die Quick Actions. */
export const exportSettings = (
  settings: Settings,
  quickActions?: readonly TransferredAction[],
): string => JSON.stringify({ ...settings, quickActions }, null, 2)

export interface ImportedSettings {
  settings: Settings
  /** Ungeprüft (Prüfung: `importMailActions`); fehlt in Dateien älterer Versionen */
  quickActions?: unknown
}

/** Liest eine Export-Datei; null, wenn es keine ist. */
export function importSettings(text: string): ImportedSettings | null {
  try {
    const data: unknown = JSON.parse(text)
    if (!isRecord(data) || data.schemaVersion !== SETTINGS_VERSION) return null
    const { quickActions } = data
    return { settings: parseSettings(data), ...(quickActions !== undefined && { quickActions }) }
  } catch {
    return null
  }
}
