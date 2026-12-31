import type { TargetFolder } from '../core/mail-actions/block-reason'
import type { MailAction } from '../core/mail-actions/mail-actions'

export async function findTargetFolder({
  accountId,
  folderPath,
}: Pick<MailAction, 'accountId' | 'folderPath'>): Promise<TargetFolder | null> {
  const [folder] = await messenger.folders.query({ accountId, path: folderPath })
  if (!folder?.id) return null
  const { canAddMessages } = await messenger.folders.getFolderCapabilities(folder.id)
  return { canAddMessages: canAddMessages ?? false }
}
