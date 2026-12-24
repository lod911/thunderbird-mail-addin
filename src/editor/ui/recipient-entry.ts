import type { ComponentType, Ref } from 'preact'
import type { Recipient } from '../../core/recipients/recipient'

/**
 * Textfeld, in dem ein neuer Empfänger getippt wird. Der Kopfbereich (S7.3) bringt ein schlichtes
 * mit; das mit Vorschlägen aus dem Adressbuch (S7.4) lässt sich an derselben Stelle einsetzen.
 */
export interface RecipientEntryProps {
  id: string
  /** Beschriftung für Screenreader, z. B. «An» */
  label: string
  value: string
  /** Schon eingetragene Empfänger der ganzen Mail; werden nicht nochmals vorgeschlagen */
  existing: readonly Recipient[]
  inputRef?: Ref<HTMLInputElement>
  onInput(text: string): void
  /** Vorschlag gewählt; der Kopfbereich trägt ihn ein und leert das Feld */
  onPick(recipient: Recipient): void
  /** Tasten, die das Feld nicht selbst verbraucht hat (Enter, Tab, Rücktaste …) */
  onKeyDown(event: KeyboardEvent): void
  onPaste(event: ClipboardEvent): void
  onBlur(event: FocusEvent): void
}

export type RecipientEntry = ComponentType<RecipientEntryProps>

/** Suche im Adressbuch; ordnet und filtert nicht. In Tests eine Attrappe. */
export type RecipientSearch = (text: string) => Promise<Recipient[]>
