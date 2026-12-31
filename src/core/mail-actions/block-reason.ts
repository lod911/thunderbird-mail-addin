import type { MailAction } from './mail-actions'

/** Ordner, in dem mindestens eine der gewählten Mails liegt */
export interface MailSource {
  accountId: string
  folderPath: string
  /** Aus einem schreibgeschützten Ordner würde Thunderbird Mails kopieren statt verschieben. */
  isRemovable: boolean
}

export interface TargetFolder {
  canAddMessages: boolean
}

export type BlockReason =
  | 'folderMissing'
  | 'folderReadOnly'
  | 'nothingSelected'
  | 'severalAccounts'
  | 'otherAccount'
  | 'alreadyThere'
  | 'sourceReadOnly'

/** Warum eine Quick Action jetzt nichts tun darf. Sie verschiebt alle gewählten Mails oder keine. */
export function blockReasonOf(
  { accountId, folderPath }: Pick<MailAction, 'accountId' | 'folderPath'>,
  sources: MailSource[],
  target: TargetFolder | null,
): BlockReason | null {
  if (!target) return 'folderMissing'
  if (!target.canAddMessages) return 'folderReadOnly'
  if (sources.length === 0) return 'nothingSelected'
  if (new Set(sources.map((source) => source.accountId)).size > 1) return 'severalAccounts'
  if (sources.some((source) => source.accountId !== accountId)) return 'otherAccount'
  if (sources.every((source) => source.folderPath === folderPath)) return 'alreadyThere'
  if (sources.some((source) => !source.isRemovable)) return 'sourceReadOnly'
  return null
}
