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

/** Warum eine Quick Action nichts tun darf: am grauen Knopf und nach einem Klick derselbe Text */
export const refusalText = (reason: BlockReason, { name }: Pick<MailAction, 'name'>): string =>
  getMessage(REASON_KEYS[reason], [name])
