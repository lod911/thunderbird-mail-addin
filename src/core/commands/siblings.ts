// Befehls-Gespräch unter den Linus-Add-ins, nach dem Muster des Einstellungs-Gesprächs
// (`core/settings/siblings`): Jedes Add-in nennt die Befehle, die sich von aussen ausführen lassen,
// damit jedes Befehlsmenü (Ctrl+Shift+P) die Befehle aller installierten Add-ins zeigt.
//
// Frage:   { type: 'commands' }            Antwort: { name, commands }
// Frage:   { type: 'runCommand', id }      Antwort: { ok }
import { LINUS_ADDONS } from '../settings/siblings'

export interface SiblingCommand {
  id: string
  title: string
  /** Kurze Erklärung */
  hint?: string
  /** Tastenkürzel zur Anzeige, z. B. «Ctrl+Shift+F» */
  keys?: string
  /** Suchwörter, Deutsch und Englisch */
  keywords?: string[]
}

export interface SiblingCommands {
  /** Kennung des Add-ins, dem die Befehle gehören */
  id: string
  name: string
  commands: SiblingCommand[]
}

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

function parseCommand(raw: unknown): SiblingCommand | null {
  if (!isRaw(raw) || !isText(raw.id) || !isText(raw.title)) return null
  const keywords = Array.isArray(raw.keywords) ? raw.keywords.filter(isText) : []
  return {
    id: raw.id,
    title: raw.title,
    ...(isText(raw.hint) && { hint: raw.hint }),
    ...(isText(raw.keys) && { keys: raw.keys }),
    ...(keywords.length > 0 && { keywords }),
  }
}

/**
 * Prüft die Antwort eines anderen Linus-Add-ins auf «commands». Ein Befehl, der nicht passt, fällt
 * einzeln weg; von doppelten Kennungen gilt die erste. `null`: kein Linus-Add-in oder keine Befehle.
 */
export function parseSiblingCommands(id: string, answer: unknown): SiblingCommands | null {
  const known = LINUS_ADDONS.find((addon) => addon.id === id)
  if (!known || !isRaw(answer) || !Array.isArray(answer.commands)) return null
  const commands: SiblingCommand[] = []
  for (const raw of answer.commands) {
    const command = parseCommand(raw)
    if (command && !commands.some((other) => other.id === command.id)) commands.push(command)
  }
  if (commands.length === 0) return null
  return { id, name: isText(answer.name) ? answer.name : known.name, commands }
}
