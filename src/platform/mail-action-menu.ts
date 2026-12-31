// Die Quick Actions im Befehlsmenü (Strg+Umschalt+P) aller Linus-Add-ins. Verschoben wird auf
// demselben Weg wie nach einem Klick auf den Knopf.
import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'
import type {
  QuickActionCommand,
  QuickActionCommandsAccess,
  QuickActionMenu,
} from '../linus-common/quick-action-commands'
import { getMessage } from './i18n'
import { loadMenuState, type MailActionRefusal, runMailAction } from './mail-action-buttons'
import { shortRefusalText } from './mail-action-messages'
import { loadStoredMailActions } from './storage'

const severalWindows = ({ name }: MailAction) => ({
  short: getMessage('mailActionShortSeveralWindows'),
  text: getMessage('mailActionSeveralWindows', [name]),
})

async function loadMenu(windowId: number | null): Promise<QuickActionMenu | null> {
  const actions = parseMailActions(await loadStoredMailActions())
  if (actions.length === 0) return null
  const [state, accounts] = await Promise.all([
    loadMenuState(windowId),
    messenger.accounts.list(false),
  ])
  if (!state) return null
  const accountNames = new Map(accounts.map(({ id, name }) => [id, name]))
  const isNameUnique = ({ name }: MailAction) =>
    actions.filter((action) => action.name === name).length === 1

  const blockedBy = (action: MailAction, refusal: MailActionRefusal, account: string) => {
    const { reason, text } = refusal
    const short = shortRefusalText(reason, account)
    // «Nur für Mails aus …» nennt das Konto schon
    const isClear = isNameUnique(action) || reason === 'otherAccount'
    return { short: isClear ? short : `${account} · ${short}`, text }
  }
  const commandOf = (action: MailAction): QuickActionCommand | null => {
    const refusal = state.refusals[action.id]
    // Gerade erst angelegt: Die Auskunft kennt sie noch nicht
    if (refusal === undefined && state.windowId !== null) return null
    const { id, name, color, accountId } = action
    const account = accountNames.get(accountId) ?? ''
    const blocked =
      state.windowId === null
        ? severalWindows(action)
        : refusal && blockedBy(action, refusal, account)
    return {
      id,
      name,
      color,
      detail: blocked ? blocked.short : account,
      ...(blocked && { hint: blocked.text, blocked: true as const }),
      keywords: [...(account ? [account] : []), 'verschieben', 'Ordner'],
    }
  }
  return {
    windowId: state.windowId,
    selection: state.selection,
    actions: actions.map(commandOf).filter((command) => command !== null),
  }
}

export const quickActionCommandsAccess: QuickActionCommandsAccess = {
  load: (windowId) =>
    loadMenu(windowId).catch((error: unknown) => {
      console.error('[Mail-Editor] Quick Actions fehlen im Befehlsmenü', error)
      return null
    }),
  async run({ id, windowId, selection }) {
    try {
      const refusal = await runMailAction(id, windowId, selection)
      return refusal === null ? { ok: true } : { ok: false, message: refusal }
    } catch (error) {
      console.error('[Mail-Editor] Quick Action ist fehlgeschlagen', error)
      return { ok: false, message: getMessage('mailActionMenuFailed') }
    }
  },
}
