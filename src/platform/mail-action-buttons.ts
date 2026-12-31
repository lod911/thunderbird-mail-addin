import type { MailSource } from '../core/mail-actions/block-reason'
import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'

/** Zielordner, in den das Experiment die Mails verschiebt, oder der Text, warum es nichts tut */
export type MailActionAnswer =
  { target: Pick<MailAction, 'accountId' | 'folderPath'> } | { refusal: string }

type ClickListener = (
  id: string,
  windowId: number,
  sources: MailSource[],
) => Promise<MailActionAnswer>

interface MailActionsApi {
  setButtons(buttons: Pick<MailAction, 'id' | 'name' | 'color'>[]): Promise<void>
  onClicked: { addListener(listener: ClickListener): void }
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

/**
 * Klick auf einen Knopf; `windowId` ist das Hauptfenster, in dem geklickt wurde, `sources` nennt die
 * Ordner der Mails, die dort im Augenblick des Klicks markiert waren. Die Antwort führt das
 * Experiment aus.
 */
export function onMailActionClicked(listener: ClickListener): void {
  api()?.onClicked.addListener(listener)
}
