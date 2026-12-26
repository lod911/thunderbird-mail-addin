// Einstellungs-Gespräch unter den Linus-Add-ins: Jedes beschreibt seine Einstellungen als Abschnitte
// mit Feldern und nimmt Änderungen nur von den anderen Linus-Add-ins an. So zeigt jeder Dialog
// «Einstellungen» alle installierten Add-ins; gespeichert wird immer beim Add-in, dem sie gehören.
//
// Frage:   { type: 'settings' } oder { type: 'setSetting', key, value }
// Antwort: { name, sections, changed? }; `changed` nur nach «setSetting»

/** Alle Linus-Add-ins; in dieser Reihenfolge stehen ihre Gruppen im Dialog. */
export const LINUS_ADDONS: readonly { id: string; name: string }[] = [
  { id: 'mail-addin@lod911', name: 'Linus-Editor' },
  { id: 'calendar-addin@lod911', name: 'Linus-Kalender' },
  { id: 'mail-viewer-addin@lod911', name: 'Linus-Mail-Viewer' },
  { id: 'search-addin@lod911', name: 'Linus-Suche' },
]

/** Die anderen Linus-Add-ins, vom Add-in mit dieser Kennung aus gesehen. */
export const siblingsOf = (ownId: string) => LINUS_ADDONS.filter(({ id }) => id !== ownId)

interface FieldBase {
  key: string
  label: string
  /** Steht unter dem Feld */
  hint?: string
  /** Sichtbar, aber gerade nicht änderbar */
  disabled?: boolean
}

export type SiblingField =
  | (FieldBase & { kind: 'select'; value: string; options: { value: string; label: string }[] })
  | (FieldBase & { kind: 'check'; value: boolean })
  /** `#rrggbb`; leer heisst Vorgabe, und «setSetting» mit leerem Wert stellt sie wieder her */
  | (FieldBase & { kind: 'color'; value: string })

export interface SiblingSection {
  id: string
  title: string
  fields: SiblingField[]
}

export interface SiblingSettings {
  /** Kennung des Add-ins, dem die Einstellungen gehören */
  id: string
  name: string
  sections: SiblingSection[]
}

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const COLOR = /^#[0-9a-f]{6}$/i

function parseOptions(raw: unknown): { value: string; label: string }[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((option) =>
    isRaw(option) && typeof option.value === 'string' && isText(option.label)
      ? [{ value: option.value, label: option.label }]
      : [],
  )
}

function parseField(raw: unknown): SiblingField | null {
  if (!isRaw(raw) || !isText(raw.key) || !isText(raw.label)) return null
  const base: FieldBase = {
    key: raw.key,
    label: raw.label,
    ...(isText(raw.hint) && { hint: raw.hint }),
    ...(raw.disabled === true && { disabled: true }),
  }
  const { kind, value } = raw
  if (kind === 'check') return typeof value === 'boolean' ? { ...base, kind, value } : null
  if (kind === 'color') {
    return value === '' || (typeof value === 'string' && COLOR.test(value))
      ? { ...base, kind, value }
      : null
  }
  if (kind !== 'select' || typeof value !== 'string') return null
  const options = parseOptions(raw.options)
  return options.some((option) => option.value === value) ? { ...base, kind, value, options } : null
}

function parseSection(raw: unknown): SiblingSection | null {
  if (!isRaw(raw) || !isText(raw.id) || !isText(raw.title) || !Array.isArray(raw.fields)) {
    return null
  }
  const fields = raw.fields.flatMap((field) => parseField(field) ?? [])
  return fields.length > 0 ? { id: raw.id, title: raw.title, fields } : null
}

/**
 * Prüft die Antwort eines anderen Linus-Add-ins. Was diese Version nicht versteht (neue Feldarten,
 * unstimmige Werte), fällt einzeln weg. `null`: kein Linus-Add-in oder nichts Brauchbares.
 */
export function parseSiblingSettings(id: string, answer: unknown): SiblingSettings | null {
  const known = LINUS_ADDONS.find((addon) => addon.id === id)
  if (!known || !isRaw(answer) || !Array.isArray(answer.sections)) return null
  const sections = answer.sections.flatMap((section) => parseSection(section) ?? [])
  if (sections.length === 0) return null
  return { id, name: isText(answer.name) ? answer.name : known.name, sections }
}
