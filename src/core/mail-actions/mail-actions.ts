/** Quick Action: ein Knopf in der obersten Leiste, der Mails in einen festen Ordner legt. */
export interface MailAction {
  id: string
  name: string
  /** `#rrggbb` */
  color: string
  accountId: string
  /** Pfad des Zielordners im Konto, wie ihn Thunderbird nennt: `/Archiv/2026` */
  folderPath: string
}

const MAX_NAME_LENGTH = 30

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

const isName = (value: unknown): value is string =>
  isText(value) &&
  value.trim() !== '' &&
  [...value].length <= MAX_NAME_LENGTH &&
  !/\p{Cc}/u.test(value)

function parseMailAction(value: unknown): MailAction | null {
  if (typeof value !== 'object' || value === null) return null
  const { id, name, color, accountId, folderPath } = value as Record<string, unknown>
  // Die Kennung wird Teil von Namen und Selektoren in Thunderbirds Leiste
  if (!isText(id) || !/^[\w-]+$/.test(id)) return null
  if (!isName(name)) return null
  if (!isText(color) || !/^#[\da-f]{6}$/i.test(color)) return null
  if (!isText(accountId)) return null
  if (!isText(folderPath) || !folderPath.startsWith('/')) return null
  return { id, name, color, accountId, folderPath }
}

/**
 * Prüft gespeicherte Quick Actions streng; Kaputtes fällt einzeln weg, ebenso eine Kennung, die es
 * schon gibt. Gleiche Namen im selben Konto bleiben: Die Kennung unterscheidet sie, und keine Quick
 * Action darf still verschwinden.
 */
export function parseMailActions(value: unknown): MailAction[] {
  const actions: MailAction[] = []
  for (const entry of Array.isArray(value) ? value : []) {
    const action = parseMailAction(entry)
    if (action && !actions.some(({ id }) => id === action.id)) actions.push(action)
  }
  return actions
}
