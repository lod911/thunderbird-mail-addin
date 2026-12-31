import {
  type BlockReason,
  blockReasonOf,
  type MailSource,
  type TargetFolder,
} from '../core/mail-actions/block-reason'
import type { MailAction } from '../core/mail-actions/mail-actions'
import type { MailActionAnswer } from '../platform/mail-action-buttons'

export interface DecisionOps {
  loadActions(): Promise<MailAction[]>
  findTarget(action: MailAction): Promise<TargetFolder | null>
  refusalText(reason: BlockReason, action: MailAction): string
}

/**
 * Wohin die Mails eines Klicks gehen oder warum nicht. Das Verschieben selbst übernimmt das
 * Experiment: Dieses Skript hier beendet Thunderbird nach 30 Sekunden, auch mittendrin.
 */
export async function decideMailAction(
  id: string,
  sources: MailSource[],
  ops: DecisionOps,
): Promise<MailActionAnswer> {
  const action = (await ops.loadActions()).find((candidate) => candidate.id === id)
  if (!action) throw new Error(`Quick Action ${id} gibt es nicht`)
  const reason = blockReasonOf(action, sources, await ops.findTarget(action))
  if (reason) return { refusal: ops.refusalText(reason, action) }
  return { target: { accountId: action.accountId, folderPath: action.folderPath } }
}
