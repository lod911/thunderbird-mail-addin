import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'

interface MailActionsApi {
  setButtons(buttons: Pick<MailAction, 'id' | 'name' | 'color'>[]): Promise<void>
  onClicked: { addListener(listener: (id: string, windowId: number) => void): void }
}

// Ohne Experiment gibt es die Knöpfe nicht
const api = () => (messenger as unknown as { mailActions?: MailActionsApi }).mailActions

/**
 * Bietet genau die gespeicherten Quick Actions in Thunderbirds Dialog «Symbolleiste anpassen» an.
 * Knöpfe, die der User schon gesetzt hat, bleiben an ihrem Platz; wer in der Liste fehlt, verliert
 * ihn endgültig. Darum gilt nur eine echte Liste: Sonst bleiben die Knöpfe, wie sie sind.
 */
export async function setMailActionButtons(stored: unknown): Promise<void> {
  if (stored === undefined) return
  if (!Array.isArray(stored)) throw new Error('Gespeicherte Quick Actions sind keine Liste')
  const buttons = parseMailActions(stored).map(({ id, name, color }) => ({ id, name, color }))
  await api()?.setButtons(buttons)
}

/** Klick auf einen Knopf; `windowId` ist das Hauptfenster, in dem geklickt wurde. */
export function onMailActionClicked(listener: (id: string, windowId: number) => void): void {
  api()?.onClicked.addListener(listener)
}
