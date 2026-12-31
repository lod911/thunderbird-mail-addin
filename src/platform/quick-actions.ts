// Was der Eintrag «Quick Actions» in den Einstellungen von Thunderbird braucht: Konten mit ihren
// Ordnern und den Speicher. Alles darin lässt sich als Nachricht verschicken.
import { type AppliedChange, applyMailActionChange } from '../core/mail-actions/change-mail-actions'
import { folderNameOf } from '../core/mail-actions/folder-name'
import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'
import {
  exportMailActions,
  importMailActions,
  type QuickActionsTransfer,
  type TransferAccount,
} from '../core/mail-actions/transfer'
import {
  type FolderPlace,
  folderPlaces,
  type QuickActionAccount,
  type QuickActionChange,
  type QuickActionFolder,
  type QuickActionProblem,
  type QuickActionsAccess,
  type QuickActionsState,
} from '../linus-common/quick-actions'
import { findTargetFolder } from './mail-action-target'
import { changeMailActions, loadStoredMailActions, onStoredMailActionsChanged } from './storage'

type MailFolder = messenger.folders.MailFolder

/** Ein Ordnerwechsel meldet sich oft mehrfach, dazu ändert der Hintergrund gleich den Speicher */
const QUIET_MS = 150

/** Suchordner nehmen keine Mails auf, und aus dem Postausgang würde Thunderbird sie senden. */
const isTarget = ({ isVirtual, specialUse }: MailFolder): boolean =>
  !isVirtual && !specialUse?.includes('outbox')

const foldersOf = (parent: MailFolder | undefined): QuickActionFolder[] =>
  (parent?.subFolders ?? []).filter(isTarget).map((folder) => {
    const folders = foldersOf(folder)
    return {
      path: folder.path,
      name: folder.name ?? folderNameOf(folder.path),
      ...(folders.length > 0 && { folders }),
    }
  })

/** In Newsgroups lässt sich nichts verschieben */
const listAccounts = async () =>
  (await messenger.accounts.list(true)).filter(({ type }) => type !== 'nntp')

const loadAccounts = async (): Promise<QuickActionAccount[]> =>
  (await listAccounts()).map(({ id, name, identities, rootFolder }) => {
    const address = identities[0]?.email
    return { id, name, ...(address && { address }), folders: foldersOf(rootFolder) }
  })

async function load(): Promise<QuickActionsState> {
  const [accounts, stored] = await Promise.all([loadAccounts(), loadStoredMailActions()])
  const places = new Map<string, Map<string, FolderPlace>>(
    accounts.map(({ id, folders }) => [id, folderPlaces(folders)]),
  )
  const actions = parseMailActions(stored).map((action) => ({
    ...action,
    folderName:
      places.get(action.accountId)?.get(action.folderPath)?.names.at(-1) ??
      folderNameOf(action.folderPath),
  }))
  return { accounts, actions }
}

/** Der Zielordner darf fehlen; steht er da, muss er einer sein, den der User wählen könnte */
async function restoreProblem(target: MailAction): Promise<QuickActionProblem | null> {
  const account = (await loadAccounts()).find(({ id }) => id === target.accountId)
  if (!account || folderPlaces(account.folders).has(target.folderPath)) return null
  return (await findTargetFolder(target)) ? 'folderReadOnly' : null
}

async function targetProblem(change: QuickActionChange): Promise<QuickActionProblem | null> {
  if (change.kind === 'restore') return restoreProblem(change.action)
  const target =
    change.kind === 'add'
      ? change.draft
      : change.kind === 'edit'
        ? change.changes.target
        : undefined
  if (!target) return null
  const account = (await loadAccounts()).find(({ id }) => id === target.accountId)
  if (!account || !folderPlaces(account.folders).has(target.folderPath)) return 'folderMissing'
  const folder = await findTargetFolder(target)
  if (!folder) return 'folderMissing'
  return folder.canAddMessages ? null : 'folderReadOnly'
}

async function applyChange(change: QuickActionChange): Promise<Omit<AppliedChange, 'actions'>> {
  const problem = await targetProblem(change)
  if (problem) return { problem }
  let applied: AppliedChange = { actions: null }
  await changeMailActions((actions) => {
    applied = applyMailActionChange(actions, change, crypto.randomUUID())
    return applied.actions
  })
  const { actions: _, ...outcome } = applied
  return outcome
}

const pathsBelow = (folder: MailFolder | undefined): string[] =>
  (folder?.subFolders ?? []).flatMap((below) => [below.path, ...pathsBelow(below)])

const loadTransferAccounts = async (): Promise<TransferAccount[]> =>
  (await listAccounts()).map(({ id, type, identities, rootFolder }) => {
    const folders = new Set(folderPlaces(foldersOf(rootFolder)).keys())
    return {
      id,
      // So heisst «Lokale Ordner» für Add-ins mit Manifest 3, in Thunderbird selbst `none`
      isLocal: type === 'local',
      addresses: identities.flatMap(({ email }) => (email ? [email] : [])),
      folders,
      blockedFolders: new Set(pathsBelow(rootFolder).filter((path) => !folders.has(path))),
    }
  })

export const quickActionsTransfer: QuickActionsTransfer = {
  async exportAll() {
    const [accounts, stored] = await Promise.all([loadTransferAccounts(), loadStoredMailActions()])
    return exportMailActions(parseMailActions(stored), accounts)
  },
  async importAll(file) {
    const accounts = await loadTransferAccounts()
    const importInto = (actions: MailAction[]) =>
      importMailActions(actions, file, accounts, () => crypto.randomUUID())
    let imported = importInto([])
    await changeMailActions((actions) => {
      imported = importInto(actions)
      return imported.actions
    })
    const { actions: _, ...outcome } = imported
    return outcome
  },
}

const listeners = new Set<() => void>()
let isWatching = false

/** Die Ereignisse werden einmal je Seite abonniert, gleich wie oft der Abschnitt aufgeht. */
function watch(): void {
  if (isWatching) return
  isWatching = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const changed = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      for (const listener of listeners) listener()
    }, QUIET_MS)
  }
  const { accounts, folders } = messenger
  onStoredMailActionsChanged(changed)
  folders.onCreated.addListener(changed)
  folders.onRenamed.addListener(changed)
  folders.onMoved.addListener(changed)
  folders.onCopied.addListener(changed)
  folders.onDeleted.addListener(changed)
  accounts.onCreated.addListener(changed)
  accounts.onDeleted.addListener(changed)
  accounts.onUpdated.addListener(changed)
}

export const quickActionsAccess: QuickActionsAccess = {
  load,
  async change(change) {
    const outcome = await applyChange(change)
    return { state: await load(), ...outcome }
  },
  onChanged(listener) {
    watch()
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
