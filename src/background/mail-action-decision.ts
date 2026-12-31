import {
  type BlockReason,
  blockReasonOf,
  type MailSelection,
  type MailSource,
  type TargetFolder,
} from '../core/mail-actions/block-reason'
import type { MailAction } from '../core/mail-actions/mail-actions'
import type {
  MailActionAnswer,
  MailActionRefusal,
  MailActionRefusals,
} from '../platform/mail-action-buttons'

export interface DecisionOps {
  loadActions(): Promise<MailAction[]>
  /** `false`, wenn ein gespeicherter Zielordner inzwischen ein anderer Ordner sein kann */
  areTargetsCurrent(): boolean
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
  // Ob schon verschoben wird, prüft das Experiment selbst, im Augenblick des Klicks
  const refusal = await refusalOf(action, { sources, isMoving: false }, ops)
  if (refusal) return { refusal: refusal.text }
  return { target: { accountId: action.accountId, folderPath: action.folderPath } }
}

/** Je Quick Action, warum sie jetzt nichts tun darf, oder `null`, wenn sie frei ist */
export async function mailActionRefusals(
  selection: MailSelection,
  ops: DecisionOps,
): Promise<MailActionRefusals> {
  const actions = await ops.loadActions()
  return Object.fromEntries(
    await Promise.all(
      actions.map(async (action) => [action.id, await refusalOf(action, selection, ops)]),
    ),
  )
}

async function refusalOf(
  action: MailAction,
  selection: MailSelection,
  ops: DecisionOps,
): Promise<MailActionRefusal | null> {
  const target = await ops.findTarget(action)
  const reason = ops.areTargetsCurrent()
    ? blockReasonOf(action, selection, target)
    : 'targetUncertain'
  return reason && { reason, text: ops.refusalText(reason, action) }
}
