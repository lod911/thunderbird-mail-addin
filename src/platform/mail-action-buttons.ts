import type { MailSelection, MailSource } from '../core/mail-actions/block-reason'
import type { FolderPlace } from '../core/mail-actions/follow-folder'
import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'

/** Zielordner, in den das Experiment die Mails verschiebt, oder der Text, warum es nichts tut */
export type MailActionAnswer = { target: FolderPlace } | { refusal: string }

/** Je Quick Action der Text, warum sie nichts tun darf, oder `null`, wenn sie frei ist */
export type MailActionRefusals = Record<string, string | null>

type SelectionListener = (selection: MailSelection) => Promise<MailActionRefusals>

type ClickListener = (
  id: string,
  windowId: number,
  sources: MailSource[],
) => Promise<MailActionAnswer>

interface MailActionsApi {
  setButtons(buttons: Pick<MailAction, 'id' | 'name' | 'color'>[]): Promise<void>
  recheckButtons(): Promise<void>
  getRefusals(windowId: number): Promise<MailActionRefusals>
  onClicked: { addListener(listener: ClickListener): void }
  onSelectionChanged: { addListener(listener: SelectionListener): void }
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

/**
 * Fragt, welche Knöpfe grau sein sollen, sobald in einem Hauptfenster Mails anderer Ordner markiert
 * sind. Das Experiment merkt sich die Antworten und fragt dasselbe erst nach
 * `recheckMailActionButtons` wieder oder wenn sich die Ordner ändern.
 */
export function onMailSelectionChanged(listener: SelectionListener): void {
  api()?.onSelectionChanged.addListener(listener)
}

/**
 * Nach jeder Änderung an den Quick Actions und nach dem Löschen eines Kontos: Ein anderer oder
 * fehlender Zielordner ändert, was grau ist.
 */
export async function recheckMailActionButtons(): Promise<void> {
  await api()?.recheckButtons()
}

/** Was die Knöpfe dieses Hauptfensters jetzt sagen, für das, was dort gerade markiert ist */
export async function loadMailActionRefusals(windowId: number): Promise<MailActionRefusals> {
  return (await api()?.getRefusals(windowId)) ?? {}
}
