import {
  type AddressRecipient,
  isSameRecipient,
  isValidEmail,
} from '../core/recipients/parse-recipients'
import type { Recipient } from '../core/recipients/recipient'
import type { SenderSwitch } from '../platform/compose-header'
import type { InOrder } from './in-order'
import type { MailHeaderFields, MailHeaderIdentity } from './ui/MailHeader'

/** Verbindung zum Verfassen-Fenster; in Tests eine Attrappe. */
export interface MailHeaderPort {
  write(patch: Partial<Omit<MailHeaderFields, 'identityId'>>): Promise<void>
  switchSender(identityId: string): Promise<SenderSwitch>
  hasNewsgroups(): Promise<boolean>
}

export interface MailHeaderStateOptions {
  fields: MailHeaderFields
  identities: readonly MailHeaderIdentity[]
  port: MailHeaderPort
  inOrder: InOrder
}

const TYPING_PAUSE_MS = 300

/**
 * Kopfbereich der offenen Mail. Schreibt jede Änderung ins Verfassen-Fenster, damit die Mail dort
 * immer vollständig ist. Was sich nicht schreiben liess, bleibt bis zum nächsten Versuch vorgemerkt.
 */
export class MailHeaderState {
  fields: MailHeaderFields
  /** Seit dem Öffnen geändert */
  isModified = false
  readonly identities: readonly MailHeaderIdentity[]
  /** Setzt der Kopfbereich: trägt ein, was in einem Empfängerfeld erst getippt ist */
  readonly commitRef: { current: (() => void) | null } = { current: null }
  /** Erhält nach einem Absenderwechsel den Mailtext mit der neuen Signatur */
  onSenderSwitched: ((mailHtml: string) => void) | null = null
  private pending: Partial<MailHeaderFields> = {}
  private isWriting = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly port: MailHeaderPort
  private readonly inOrder: InOrder
  private readonly listeners = new Set<() => void>()

  constructor({ fields, identities, port, inOrder }: MailHeaderStateOptions) {
    this.fields = fields
    this.identities = identities
    this.port = port
    this.inOrder = inOrder
  }

  subscribe(listener: () => void): void {
    this.listeners.add(listener)
  }

  get hasRecipients(): boolean {
    const { to, cc, bcc } = this.fields
    return to.length + cc.length + bcc.length > 0
  }

  /** Fehlt im Verfassen-Fenster noch etwas? */
  get isPending(): boolean {
    return this.isWriting || Object.keys(this.pending).length > 0
  }

  change(patch: Partial<MailHeaderFields>): void {
    this.isModified = true
    this.pending = { ...this.pending, ...patch }
    this.show(patch)
    clearTimeout(this.timer)
    const isTyping = Object.keys(patch).every((field) => field === 'subject')
    if (isTyping) this.timer = setTimeout(() => this.writeInBackground(), TYPING_PAUSE_MS)
    else this.writeInBackground()
  }

  /** Trägt noch nicht eingetragenen Text ein; danach stimmen `fields` und `isModified`. */
  commitInput(): void {
    this.commitRef.current?.()
  }

  /** Schreibt alles, was noch aussteht. Wirft, wenn das nicht gelingt. */
  flush(): Promise<void> {
    clearTimeout(this.timer)
    return this.inOrder(() => this.writePending())
  }

  /** Bringt den Kopf für das Senden in Ordnung; liefert sonst, was dagegen spricht. */
  async prepareSend(): Promise<string | null> {
    this.commitInput()
    const { to, cc, bcc } = this.fields
    const invalid = [...to, ...cc, ...bcc].find(isInvalid)
    if (invalid) {
      return `Die Mail wurde nicht gesendet: «${invalid.email}» ist keine gültige Adresse.`
    }
    try {
      await this.flush()
      if (this.hasRecipients || (await this.port.hasNewsgroups())) return null
      return 'Die Mail wurde nicht gesendet: Es fehlt ein Empfänger.'
    } catch (error) {
      console.error('[Mail-Editor] Kopfzeilen konnten nicht geschrieben werden', error)
      return 'Die Mail wurde nicht gesendet: Absender, Empfänger oder Betreff liessen sich nicht in die Mail schreiben. Versuch es nochmals.'
    }
  }

  private show(patch: Partial<MailHeaderFields>): void {
    this.fields = { ...this.fields, ...patch }
    for (const listener of this.listeners) listener()
  }

  private writeInBackground(): void {
    this.flush().catch((error: unknown) => {
      console.error('[Mail-Editor] Kopfzeilen konnten noch nicht geschrieben werden', error)
    })
  }

  private async writePending(): Promise<void> {
    this.isWriting = true
    try {
      await this.writeInTurn()
    } finally {
      this.isWriting = false
    }
  }

  private async writeInTurn(): Promise<void> {
    const { identityId, ...patch } = this.pending
    this.pending = {}
    try {
      if (Object.keys(patch).length > 0) await this.port.write(patch)
    } catch (error) {
      this.pending = { ...patch, ...(identityId && { identityId }), ...this.pending }
      throw error
    }
    if (identityId === undefined) return
    try {
      // Erst nach den Empfängern: Thunderbird ergänzt beim Wechsel feste Cc und Bcc
      this.senderSwitched(await this.port.switchSender(identityId))
    } catch (error) {
      this.pending = { identityId, ...this.pending }
      throw error
    }
  }

  private senderSwitched({ before, after }: SenderSwitch): void {
    const merge = (field: 'cc' | 'bcc') =>
      withChange(this.fields[field], before[field], after[field])
    const next = { cc: merge('cc'), bcc: merge('bcc') }
    // Inzwischen im Editor Geändertes steht noch an und muss die neuen Empfänger enthalten
    for (const field of ['cc', 'bcc'] as const) {
      if (this.pending[field]) this.pending[field] = next[field]
    }
    const { returnReceipt = after.returnReceipt } = this.pending
    this.show({ ...next, returnReceipt })
    this.onSenderSwitched?.(after.html)
  }
}

const isInvalid = (recipient: Recipient): recipient is AddressRecipient =>
  recipient.kind === 'address' && !isValidEmail(recipient.email)

const includes = (list: readonly Recipient[], recipient: Recipient) =>
  list.some((other) => isSameRecipient(other, recipient))

/** Überträgt nur, was Thunderbird geändert hat; die Einträge des Editors bleiben dieselben. */
function withChange(
  current: Recipient[],
  before: readonly Recipient[],
  after: readonly Recipient[],
): Recipient[] {
  const removed = before.filter((recipient) => !includes(after, recipient))
  const added = after.filter((recipient) => !includes([...before, ...current], recipient))
  if (removed.length + added.length === 0) return current
  return [...current.filter((recipient) => !includes(removed, recipient)), ...added]
}
