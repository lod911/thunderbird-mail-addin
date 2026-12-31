import type { FolderPlace } from '../core/mail-actions/follow-folder'

type MailFolder = messenger.folders.MailFolder

const placeOf = ({ accountId, path }: MailFolder): FolderPlace | null =>
  accountId ? { accountId, folderPath: path } : null

/**
 * Ein Ordner heisst neu anders oder liegt neu woanders. Thunderbird meldet nur den Ordner selbst,
 * nicht jene darunter. Der Listener muss beim Start des Hintergrundskripts angemeldet sein, sonst
 * weckt ein Ereignis es nicht.
 */
export function onFolderChanged(
  listener: (from: FolderPlace, to: FolderPlace) => Promise<void>,
): void {
  const changed = async (original: MailFolder, current: MailFolder) => {
    const from = placeOf(original)
    const to = placeOf(current)
    if (from && to) await listener(from, to)
  }
  messenger.folders.onRenamed.addListener(changed)
  messenger.folders.onMoved.addListener(changed)
}

/** Mit einem Konto verschwinden seine Ordner, ohne dass Thunderbird sie einzeln meldet. */
export function onAccountDeleted(listener: () => Promise<void>): void {
  messenger.accounts.onDeleted.addListener(() => listener())
}

export async function loadTrashPaths(accountId: string): Promise<string[]> {
  const folders = await messenger.folders.query({ accountId, specialUse: ['trash'] })
  return folders.map(({ path }) => path)
}
