import type { MailAction } from './mail-actions'

/** Wo ein Ordner liegt, in der Schreibweise der Quick Actions */
export type FolderPlace = Pick<MailAction, 'accountId' | 'folderPath'>

// Auf ganze Pfadteile: «/Kunden alt» liegt nicht in «/Kunden»
const isBelow = (path: string, parent: string) => path.startsWith(`${parent}/`)

/**
 * Zeigt nach dem Umbenennen oder Verschieben eines Ordners wieder auf ihn, auch wenn der Zielordner
 * darin liegt. `null`, wenn keine Quick Action betroffen ist.
 */
export function followFolder(
  actions: readonly MailAction[],
  from: FolderPlace,
  to: FolderPlace,
): MailAction[] | null {
  const isAffected = ({ accountId, folderPath }: MailAction) =>
    accountId === from.accountId &&
    (folderPath === from.folderPath || isBelow(folderPath, from.folderPath))
  if (!actions.some(isAffected)) return null
  return actions.map((action) =>
    isAffected(action)
      ? {
          ...action,
          accountId: to.accountId,
          folderPath: to.folderPath + action.folderPath.slice(from.folderPath.length),
        }
      : action,
  )
}

/** So löscht Thunderbird einen Ordner: Er liegt danach im Papierkorb. */
export function isMoveToTrash(from: string, to: string, trashPaths: readonly string[]): boolean {
  const isInTrash = (path: string) => trashPaths.some((trash) => isBelow(path, trash))
  return isInTrash(to) && !isInTrash(from)
}
