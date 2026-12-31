import type { BlockReason } from '../core/mail-actions/block-reason'
import type { MailAction } from '../core/mail-actions/mail-actions'
import { getMessage } from './i18n'

const REASON_KEYS: Record<BlockReason, string> = {
  targetUncertain: 'mailActionTargetUncertain',
  folderMissing: 'mailActionFolderMissing',
  folderReadOnly: 'mailActionFolderReadOnly',
  nothingSelected: 'mailActionNothingSelected',
  severalAccounts: 'mailActionSeveralAccounts',
  otherAccount: 'mailActionOtherAccount',
  alreadyThere: 'mailActionAlreadyThere',
  sourceReadOnly: 'mailActionSourceReadOnly',
  moving: 'mailActionStillMoving',
}

const SHORT_KEYS: Record<BlockReason, string> = {
  targetUncertain: 'mailActionShortTargetUncertain',
  folderMissing: 'mailActionShortFolderMissing',
  folderReadOnly: 'mailActionShortFolderReadOnly',
  nothingSelected: 'mailActionShortNothingSelected',
  severalAccounts: 'mailActionShortSeveralAccounts',
  otherAccount: 'mailActionShortOtherAccount',
  alreadyThere: 'mailActionShortAlreadyThere',
  sourceReadOnly: 'mailActionShortSourceReadOnly',
  moving: 'mailActionShortStillMoving',
}

/** Der Grund kurz, für die Zeile im Befehlsmenü; `accountName` ist das Konto der Quick Action */
export const shortRefusalText = (reason: BlockReason, accountName: string): string =>
  getMessage(SHORT_KEYS[reason], [accountName])

/** Warum eine Quick Action nichts tun darf: am grauen Knopf und nach einem Klick derselbe Text */
export const refusalText = (reason: BlockReason, { name }: Pick<MailAction, 'name'>): string =>
  getMessage(REASON_KEYS[reason], [name])
