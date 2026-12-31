import type { TargetFolder } from '../core/mail-actions/block-reason'
import type { FolderPlace } from '../core/mail-actions/follow-folder'

export async function findTargetFolder({
  accountId,
  folderPath,
}: FolderPlace): Promise<TargetFolder | null> {
  const [folder] = await messenger.folders.query({ accountId, path: folderPath })
  if (!folder?.id) return null
  const { canAddMessages } = await messenger.folders.getFolderCapabilities(folder.id)
  return { canAddMessages: canAddMessages ?? false }
}
