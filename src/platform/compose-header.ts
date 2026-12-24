import type { MailOptions } from '../core/content/mail-options'
import { formatRecipient, parseRecipients } from '../core/recipients/parse-recipients'
import type { Recipient } from '../core/recipients/recipient'
import type { MailingList } from './address-book'
import type { ComposeMail } from './compose'

type ComposeDetails = messenger.compose.ComposeDetails

/** Bei Manifest 3 heisst die Kennung `nodeId`, die Typen kennen nur `id`. */
type ComposeRecipient =
  string | { id?: string; nodeId?: string; type: 'contact' | 'mailingList' | undefined }

/** Kopfzeilen der Mail, die der Editor bearbeitet. */
export interface ComposeHeader extends MailOptions {
  identityId: string
  to: Recipient[]
  cc: Recipient[]
  bcc: Recipient[]
  subject: string
}

/** Was Thunderbird geliefert hat, geht unverändert zurück, auch wenn wir es nicht verstehen. */
const originals = new WeakMap<Recipient, ComposeRecipient>()

export function fromComposeRecipients(
  list: ComposeDetails['to'],
  mailingLists: readonly MailingList[] = [],
): Recipient[] {
  const entries = (list === undefined ? [] : [list].flat()) as ComposeRecipient[]
  return entries.map((entry) => {
    const recipient = typeof entry === 'string' ? fromText(entry, mailingLists) : fromNode(entry)
    originals.set(recipient, entry)
    return recipient
  })
}

/** Anführungszeichen setzt Thunderbird je nach Zeichen in Name und Beschreibung. */
const lettersOf = (text: string) => text.replace(/[\s"\\<>]+/g, '')

function fromText(text: string, mailingLists: readonly MailingList[]): Recipient {
  const letters = lettersOf(text)
  const known = mailingLists.find(
    ({ name, description }) => lettersOf(name + (description || name)) === letters,
  )
  if (known) return { kind: 'mailingList', id: known.id, name: known.name }
  // Ohne Beschreibung steht eine Liste als «Team <Team>» da, auch wenn sie inzwischen fehlt
  const [, quoted, plain, target] = /^(?:"(.*)"|(.*?)) <([^<>@]+)>$/.exec(text) ?? []
  const name = quoted ?? plain
  if (name !== undefined && name === target) return { kind: 'mailingList', id: text, name }
  const [first, ...rest] = parseRecipients(text)
  return first && rest.length === 0 ? first : { kind: 'address', name: '', email: text }
}

function fromNode({ id, nodeId = id ?? '', type }: Exclude<ComposeRecipient, string>): Recipient {
  const name = type === 'contact' ? 'Kontakt aus dem Adressbuch' : 'Verteilerliste'
  return { kind: 'mailingList', id: nodeId, name }
}

export function toComposeRecipients(recipients: readonly Recipient[]): ComposeRecipient[] {
  return recipients.map(
    (recipient) =>
      originals.get(recipient) ??
      (recipient.kind === 'address'
        ? formatRecipient(recipient)
        : { nodeId: recipient.id, type: 'mailingList' }),
  )
}

/** Kopfzeilen, wie sie beim Öffnen in der Mail stehen. */
export function headerOfMail(
  { identityId, recipients, subject, options }: ComposeMail,
  mailingLists?: readonly MailingList[],
): ComposeHeader {
  return {
    ...options,
    identityId: identityId ?? '',
    to: fromComposeRecipients(recipients.to, mailingLists),
    cc: fromComposeRecipients(recipients.cc, mailingLists),
    bcc: fromComposeRecipients(recipients.bcc, mailingLists),
    subject,
  }
}

/** Dieselbe Mail mit den im Editor geänderten Kopfzeilen. */
export function mailWithHeader(mail: ComposeMail, header: ComposeHeader): ComposeMail {
  const { identityId, subject, priority, returnReceipt, ...recipients } = header
  return {
    ...mail,
    identityId: identityId || null,
    subject,
    recipients: toDetails(recipients),
    options: { priority, returnReceipt },
  }
}

function toDetails({
  to,
  cc,
  bcc,
}: Partial<ComposeHeader>): Pick<ComposeDetails, 'to' | 'cc' | 'bcc'> {
  const lists = {
    ...(to && { to: toComposeRecipients(to) }),
    ...(cc && { cc: toComposeRecipients(cc) }),
    ...(bcc && { bcc: toComposeRecipients(bcc) }),
  }
  return lists as Pick<ComposeDetails, 'to' | 'cc' | 'bcc'>
}

/** Schreibt nur die genannten Felder; alles andere (Antwort-an, Newsgruppen …) bleibt stehen. */
export async function writeComposeHeader(
  composeTabId: number,
  { to, cc, bcc, ...others }: Partial<Omit<ComposeHeader, 'identityId'>>,
): Promise<void> {
  await messenger.compose.setComposeDetails(composeTabId, {
    ...toDetails({ to, cc, bcc }),
    ...others,
  })
}

type SenderState = Pick<ComposeHeader, 'cc' | 'bcc' | 'returnReceipt'> & { html: string }

export interface SenderSwitch {
  before: SenderState
  after: SenderState
}

/**
 * Wechselt den Absender. Thunderbird tauscht dabei die Signatur im Mailtext und passt Cc, Bcc und
 * die Lesebestätigung an, wenn die Konten-Einstellungen etwas dazu vorgeben.
 */
export async function switchComposeSender(
  composeTabId: number,
  identityId: string,
  mailingLists?: readonly MailingList[],
): Promise<SenderSwitch> {
  const before = await loadSenderState(composeTabId, mailingLists)
  await messenger.compose.setComposeDetails(composeTabId, { identityId })
  return { before, after: await loadSenderState(composeTabId, mailingLists) }
}

async function loadSenderState(
  composeTabId: number,
  mailingLists?: readonly MailingList[],
): Promise<SenderState> {
  const { body, cc, bcc, returnReceipt } = await messenger.compose.getComposeDetails(composeTabId)
  return {
    html: body ?? '',
    returnReceipt: returnReceipt ?? false,
    cc: fromComposeRecipients(cc, mailingLists),
    bcc: fromComposeRecipients(bcc, mailingLists),
  }
}

/** Eine Mail an eine Newsgruppe braucht keine weiteren Empfänger. */
export async function hasNewsgroups(composeTabId: number): Promise<boolean> {
  const { newsgroups } = await messenger.compose.getComposeDetails(composeTabId)
  return (newsgroups?.length ?? 0) > 0
}

export interface Sender {
  id: string
  label: string
}

/** Alle Absender, angeschrieben wie in Thunderbird. */
export async function listSenders(): Promise<Sender[]> {
  const identities = await messenger.identities.list()
  return identities.flatMap(({ id, name, email = '', label }) => {
    if (!id) return []
    const address = name ? `${name} <${email}>` : email
    return [{ id, label: label ? `${address} (${label})` : address }]
  })
}
