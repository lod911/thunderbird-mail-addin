import type { BlockReason, MailSelection, MailSource } from '../core/mail-actions/block-reason'
import type { FolderPlace } from '../core/mail-actions/follow-folder'
import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'

/** Zielordner, in den das Experiment die Mails verschiebt, oder der Text, warum es nichts tut */
export type MailActionAnswer = { target: FolderPlace } | { refusal: string }

export interface MailActionRefusal {
  reason: BlockReason
  text: string
}

/** Je Quick Action, warum sie nichts tun darf, oder `null`, wenn sie frei ist */
export type MailActionRefusals = Record<string, MailActionRefusal | null>

/** Was in einem Hauptfenster markiert ist und was die Quick Actions damit dürfen */
export interface MailActionMenuState {
  /** `null`: Es sind mehrere Hauptfenster offen, und keines war gemeint */
  windowId: number | null
  /** Steht für genau die markierten Mails */
  selection: string
  refusals: MailActionRefusals
}

type SelectionListener = (selection: MailSelection) => Promise<MailActionRefusals>

type ClickListener = (
  id: string,
  windowId: number,
  sources: MailSource[],
) => Promise<MailActionAnswer>

interface MailActionsApi {
  setButtons(buttons: Pick<MailAction, 'id' | 'name' | 'color'>[]): Promise<void>
  recheckButtons(): Promise<void>
  getMenuState(windowId: number | null): Promise<MailActionMenuState | null>
  runAction(id: string, windowId: number, selection: string): Promise<string | null>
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

/**
 * Dieselben Gründe wie an den Knöpfen, für das, was gerade markiert ist
 *
 * @param windowId `null`: das Hauptfenster, wenn nur eines offen ist
 * @returns `null`: Es ist kein Hauptfenster
 */
export async function loadMenuState(windowId: number | null): Promise<MailActionMenuState | null> {
  return (await api()?.getMenuState(windowId)) ?? null
}

/**
 * Wie ein Klick auf den Knopf, aber nur, wenn noch genau die Mails markiert sind, für die
 * `selection` steht. Endet, sobald das Verschieben beginnt; was danach kommt, meldet das Hauptfenster.
 *
 * @returns Der Text, warum nichts verschoben wird, sonst `null`
 */
export async function runMailAction(
  id: string,
  windowId: number,
  selection: string,
): Promise<string | null> {
  const mailActions = api()
  if (!mailActions) throw new Error('Das Experiment der Quick Actions fehlt')
  return mailActions.runAction(id, windowId, selection)
}
