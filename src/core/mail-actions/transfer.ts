// Quick Actions in der Datei, mit der der User seine Einstellungen auf einen anderen Computer
// bringt. Kennungen von Konten gelten nur auf einem Computer; darum steht dort die Mail-Adresse.
import {
  cleanQuickActionName,
  QUICK_ACTION_NAME_LENGTH,
  quickActionNameProblem,
} from '../../linus-common/quick-actions'
import type { MailAction } from './mail-actions'

/** So steht eine Quick Action in der Datei */
export type TransferredAction = Pick<MailAction, 'name' | 'color' | 'folderPath'> & AccountMark

/** «Lokale Ordner» hat keine Adresse */
type AccountMark = { address: string } | { localFolders: true }

export interface TransferAccount {
  id: string
  /** «Lokale Ordner»; ein lokales Konto kann daneben eine eigene Adresse haben */
  isLocal: boolean
  /** Die Hauptadresse zuerst */
  addresses: string[]
  /** Pfade der Ordner, in die Mails gelegt werden können */
  folders: ReadonlySet<string>
  /** Pfade der übrigen Ordner, etwa Suchordner und Postausgang */
  blockedFolders: ReadonlySet<string>
}

export type LeftOutReason =
  | 'unreadable'
  | 'name'
  | 'color'
  | 'folder'
  /** In der Datei fehlt, zu welchem Konto sie gehört */
  | 'account'
  | 'accountMissing'
  | 'localFoldersMissing'
  | 'folderBlocked'
  | 'duplicate'
  | 'accountGone'
  | 'accountWithoutAddress'

export interface LeftOut {
  /** «Name», oder «Eintrag 3», wenn sie keinen hat */
  label: string
  reason: LeftOutReason
  /** Die Adresse, zu der es kein Konto gibt */
  detail?: string
}

export interface ExportedActions {
  entries: TransferredAction[]
  leftOut: LeftOut[]
}

export interface ImportedActions {
  added: number
  /** Gab es im selben Konto schon unter diesem Namen */
  replaced: number
  leftOut: LeftOut[]
  /** So viele Einträge über `MAX_TRANSFERRED` wurden nicht gelesen */
  tooMany: number
  /** Statt einer Liste steht etwas anderes in der Datei */
  isUnreadable: boolean
}

/** Der Weg des Dialogs zu Speicher und Konten; beide werfen, wenn das misslingt */
export interface QuickActionsTransfer {
  exportAll(): Promise<ExportedActions>
  /** `file` ist, was unter `quickActions` in der Datei steht, ungeprüft */
  importAll(file: unknown): Promise<ImportedActions>
}

export const MAX_TRANSFERRED = 200
const MAX_PATH_LENGTH = 1000
/** So lang darf eine Mail-Adresse höchstens sein (RFC 5321) */
const MAX_ADDRESS_LENGTH = 320

const quoted = (name: string): string => {
  const letters = [...name]
  const isLong = letters.length > QUICK_ACTION_NAME_LENGTH
  return `«${isLong ? `${letters.slice(0, QUICK_ACTION_NAME_LENGTH).join('')}…` : name}»`
}

export function exportMailActions(
  actions: readonly MailAction[],
  accounts: readonly TransferAccount[],
): ExportedActions {
  const entries: TransferredAction[] = []
  const leftOut: LeftOut[] = []
  for (const { name, color, accountId, folderPath } of actions) {
    const account = accounts.find(({ id }) => id === accountId)
    const address = account?.addresses[0]
    if (address) entries.push({ name, color, address, folderPath })
    else if (account?.isLocal) entries.push({ name, color, localFolders: true, folderPath })
    else {
      const reason = account ? 'accountWithoutAddress' : 'accountGone'
      leftOut.push({ label: quoted(name), reason })
    }
  }
  return { entries, leftOut }
}

const hasControls = (text: string): boolean => /\p{Cc}/u.test(text)

/** Prüft einen Eintrag der Datei streng; sonst sagt der Grund, was nicht stimmt. */
function readEntry(value: unknown): { name: string; entry: TransferredAction | LeftOutReason } {
  if (typeof value !== 'object' || value === null) return { name: '', entry: 'unreadable' }
  const { color, address, localFolders, folderPath, ...rest } = value as Record<string, unknown>
  const name = typeof rest.name === 'string' ? cleanQuickActionName(rest.name) : ''
  const refuse = (entry: LeftOutReason) => ({ name, entry })
  if (name === '' || [...name].length > QUICK_ACTION_NAME_LENGTH) return refuse('name')
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) return refuse('color')
  if (
    typeof folderPath !== 'string' ||
    !/^\/./u.test(folderPath) ||
    folderPath.length > MAX_PATH_LENGTH ||
    hasControls(folderPath)
  ) {
    return refuse('folder')
  }
  if (localFolders === true) return { name, entry: { name, color, folderPath, localFolders } }
  const cleaned = typeof address === 'string' ? address.trim() : ''
  if (cleaned === '' || cleaned.length > MAX_ADDRESS_LENGTH || hasControls(cleaned)) {
    return refuse('account')
  }
  return { name, entry: { name, color, folderPath, address: cleaned } }
}

function accountsFor(
  mark: AccountMark,
  accounts: readonly TransferAccount[],
): readonly TransferAccount[] {
  if ('localFolders' in mark) {
    const locals = accounts.filter(({ isLocal }) => isLocal)
    const withoutAddress = locals.filter(({ addresses }) => addresses.length === 0)
    return withoutAddress.length > 0 ? withoutAddress : locals
  }
  const wanted = mark.address.toLowerCase()
  const byMain = accounts.filter(({ addresses }) => addresses[0]?.toLowerCase() === wanted)
  if (byMain.length > 0) return byMain
  return accounts.filter(({ addresses }) => addresses.some((one) => one.toLowerCase() === wanted))
}

const isNamed = (action: MailAction, name: string, accountId: string): boolean =>
  quickActionNameProblem({ name, accountId }, [action]) === 'nameTaken'

/**
 * Ergänzt die Quick Actions um die aus der Datei. Bei gleichem Namen im selben Konto gilt die aus
 * der Datei; die Kennung bleibt, und mit ihr der Knopf an seinem Platz. `actions` ist `null`, wenn
 * es nichts zu speichern gibt.
 */
export function importMailActions(
  existing: readonly MailAction[],
  file: unknown,
  accounts: readonly TransferAccount[],
  newId: () => string,
): ImportedActions & { actions: MailAction[] | null } {
  const isList = Array.isArray(file)
  const list: unknown[] = isList ? file : []
  const actions = [...existing]
  const leftOut: LeftOut[] = []
  /** Kennungen, die schon einen Eintrag aus der Datei tragen */
  const filled = new Set<string>()
  let added = 0

  const takeEntry = (entry: TransferredAction): Omit<LeftOut, 'label'> | null => {
    const { name, color, folderPath } = entry
    // Mehrere Konten können dieselbe Adresse haben: Es gilt das, zu dem am meisten passt
    const [best] = accountsFor(entry, accounts)
      .map((account) => {
        const same = actions.find((action) => isNamed(action, name, account.id))
        const isFilled = same !== undefined && filled.has(same.id)
        const score =
          (isFilled ? 0 : 8) +
          (account.folders.has(folderPath) ? 4 : 0) +
          (same?.folderPath === folderPath ? 2 : 0) +
          (same ? 1 : 0)
        return { account, same, isFilled, score }
      })
      .sort((a, b) => b.score - a.score)
    if (!best) {
      return 'address' in entry
        ? { reason: 'accountMissing', detail: entry.address }
        : { reason: 'localFoldersMissing' }
    }
    const { account, same, isFilled } = best
    if (isFilled) return { reason: 'duplicate' }
    if (account.blockedFolders.has(folderPath)) return { reason: 'folderBlocked' }

    const id = same?.id ?? newId()
    const action: MailAction = { id, name, color, accountId: account.id, folderPath }
    filled.add(id)
    if (same) actions[actions.indexOf(same)] = action
    else {
      actions.push(action)
      added += 1
    }
    return null
  }

  for (const [index, value] of list.slice(0, MAX_TRANSFERRED).entries()) {
    const { name, entry } = readEntry(value)
    const problem = typeof entry === 'string' ? { reason: entry } : takeEntry(entry)
    const label = name === '' ? `Eintrag ${index + 1}` : quoted(name)
    if (problem) leftOut.push({ label, ...problem })
  }

  return {
    actions: filled.size > 0 ? actions : null,
    added,
    replaced: filled.size - added,
    leftOut,
    tooMany: Math.max(0, list.length - MAX_TRANSFERRED),
    isUnreadable: !isList,
  }
}
