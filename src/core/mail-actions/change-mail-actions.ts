import {
  cleanQuickActionName,
  type QuickActionChange,
  type QuickActionProblem,
  quickActionNameProblem,
} from '../../linus-common/quick-actions'
import { type MailAction, parseMailActions } from './mail-actions'

export interface AppliedChange {
  /** Die neue Liste; `null`: Es gibt nichts zu speichern */
  actions: MailAction[] | null
  /** Kennung der angelegten, geänderten oder zurückgeholten Quick Action */
  id?: string
  problem?: QuickActionProblem
}

const refuse = (problem: QuickActionProblem): AppliedChange => ({ actions: null, problem })

/**
 * Wendet eine Änderung aus den Einstellungen auf den neusten Stand an. Ob es den Zielordner gibt,
 * ist hier nicht bekannt; das prüft, wer die Änderung entgegennimmt.
 */
export function applyMailActionChange(
  actions: readonly MailAction[],
  change: QuickActionChange,
  newId: string,
): AppliedChange {
  switch (change.kind) {
    case 'add':
      return put(actions, { ...change.draft, id: newId }, actions.length)
    case 'edit': {
      const at = actions.findIndex(({ id }) => id === change.id)
      const action = actions[at]
      if (!action) return refuse('gone')
      const { target, ...changes } = change.changes
      return put(actions, { ...action, ...changes, ...target }, at)
    }
    case 'remove': {
      const left = actions.filter(({ id }) => id !== change.id)
      return left.length === actions.length ? refuse('gone') : { actions: left }
    }
    case 'restore': {
      const { id } = change.action
      if (actions.some((action) => action.id === id)) return { actions: null, id }
      return put(actions, change.action, change.at)
    }
  }
}

/** Setzt die Quick Action an diesen Platz, anstelle der bisherigen mit ihrer Kennung */
function put(actions: readonly MailAction[], wanted: MailAction, at: number): AppliedChange {
  const others = actions.filter(({ id }) => id !== wanted.id)
  // Der Speicher verwirft Namen mit Tabulatoren und Umbrüchen
  const name = cleanQuickActionName(wanted.name)
  const problem = quickActionNameProblem({ ...wanted, name }, others)
  if (problem) return refuse(problem)
  const [action] = parseMailActions([{ ...wanted, name }])
  if (!action) throw new Error('Quick Action mit ungültigen Angaben')
  return { actions: others.toSpliced(at, 0, action), id: action.id }
}
