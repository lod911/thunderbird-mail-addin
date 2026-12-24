import { DEFAULT_MAIL_OPTIONS, type MailOptions } from '../core/content/mail-options'

export interface ComposeBody {
  /** Ganzes HTML-Dokument des Mailtexts; null bei Nur-Text-Mails */
  html: string | null
  isPlainText: boolean
}

type ComposeDetails = messenger.compose.ComposeDetails

/** Mailtext samt den Angaben, die der Editor beim Öffnen braucht. */
export interface ComposeMail extends ComposeBody {
  subject: string
  /** Original-Mail bei Antworten und Weiterleitungen; null sonst (auch bei Entwürfen) */
  originalMessageId: number | null
  identityId: string | null
  recipients: Pick<ComposeDetails, 'to' | 'cc' | 'bcc'>
  options: MailOptions
}

function bodyOf(details: ComposeDetails): ComposeBody {
  const isPlainText = details.isPlainText === true
  return { html: isPlainText ? null : (details.body ?? ''), isPlainText }
}

export async function loadComposeBody(composeTabId: number): Promise<ComposeBody> {
  return bodyOf(await messenger.compose.getComposeDetails(composeTabId))
}

/** Zitat und Signatur setzt Thunderbird teils verzögert ein: warten, bis der Text ruhig ist. */
export async function composeSettled(composeTabId: number): Promise<void> {
  const read = async () => (await messenger.compose.getComposeDetails(composeTabId)).body
  let last = await read()
  for (let tries = 0; tries < 20; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 150))
    const now = await read()
    if (now === last) return
    last = now
  }
}

/** Meldet jedes neue Verfassen-Fenster, egal wer es geöffnet hat; weckt das Hintergrundskript. */
export function onComposeOpened(listener: (composeTabId: number) => void): void {
  messenger.windows.onCreated.addListener(async (window) => {
    if (window.type !== 'messageCompose' || window.id === undefined) return
    const [tab] = await messenger.tabs.query({ windowId: window.id })
    if (tab?.id !== undefined) listener(tab.id)
  })
}

export async function loadComposeMail(composeTabId: number): Promise<ComposeMail> {
  const details = await messenger.compose.getComposeDetails(composeTabId)
  // Bei Entwürfen zeigt relatedMessageId auf den Entwurf selbst, nicht auf die Original-Mail
  const hasOriginal = details.type === 'reply' || details.type === 'forward'
  return {
    ...bodyOf(details),
    subject: details.subject ?? '',
    originalMessageId: (hasOriginal && details.relatedMessageId) || null,
    identityId: details.identityId ?? null,
    recipients: { to: details.to, cc: details.cc, bcc: details.bcc },
    options: {
      priority: details.priority ?? DEFAULT_MAIL_OPTIONS.priority,
      returnReceipt: details.returnReceipt ?? DEFAULT_MAIL_OPTIONS.returnReceipt,
    },
  }
}

/** Schreibt den ganzen HTML-Mailtext ins Verfassen-Fenster zurück (compose API seit TB 74). */
export async function applyComposeBody(composeTabId: number, html: string): Promise<void> {
  await messenger.compose.setComposeDetails(composeTabId, { body: html })
}

/** `now`: sofort, ohne Verbindung in den Postausgang. `later`: immer in den Postausgang. */
export type SendTime = 'now' | 'later'

/**
 * Sendet wie der Knopf im Verfassen-Fenster, das sich danach schliesst. Wirft, wenn nicht
 * gesendet wurde.
 */
export async function sendMail(
  composeTabId: number,
  time: SendTime = 'now',
  closeTimeoutMs = 3000,
): Promise<void> {
  const { headerMessageId } = await (time === 'later'
    ? messenger.compose.sendMessage(composeTabId, { mode: 'sendLater' })
    : messenger.compose.sendMessage(composeTabId))
  // Ohne Kennung ist der Erfolg nicht sicher: Thunderbird meldet ihn auch, wenn etwa der
  // Ausgangsserver fehlt. Das Verfassen-Fenster schliesst es aber nur nach dem Senden.
  if (headerMessageId || (await isTabClosed(composeTabId, closeTimeoutMs))) return
  throw new Error('Thunderbird hat die Mail nicht gesendet.')
}

/**
 * Speichert die Mail als Entwurf; ein früherer Stand davon wird ersetzt. Wirft, wenn Thunderbird
 * einen Fehler meldet. Die gelieferten Nachrichten sagen nichts aus: Bei IMAP können sie fehlen.
 */
export async function saveDraft(composeTabId: number): Promise<void> {
  await messenger.compose.saveMessage(composeTabId, { mode: 'draft' })
}

async function isTabClosed(tabId: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const isOpen = await messenger.tabs.get(tabId).then(
      () => true,
      () => false,
    )
    if (!isOpen) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** Öffnet eine neue Mail mit Empfängern, Betreff und Absender der bisherigen. */
export async function openNewMail(
  mail: ComposeMail,
  html: string,
  attachments: readonly File[] = [],
): Promise<void> {
  await messenger.compose.beginNew({
    ...mail.recipients,
    ...mail.options,
    subject: mail.subject,
    ...(mail.identityId ? { identityId: mail.identityId } : {}),
    isPlainText: false,
    body: html,
    ...(attachments.length > 0 && { attachments: attachments.map((file) => ({ file })) }),
  })
}

/** Thunderbirds Versandformat: «Automatisch», «nur Text», «nur HTML», «HTML und Text» */
export type DeliveryFormat = 'auto' | 'plaintext' | 'html' | 'both'

export interface BeforeSendMail {
  composeTabId: number
  deliveryFormat?: DeliveryFormat
  /** HTML-Mailtext; null bei Nur-Text-Mails */
  html: string | null
}

export interface BeforeSendDecision {
  /** Senden abbrechen; das Verfassen-Fenster bleibt offen */
  cancel?: boolean
  deliveryFormat?: DeliveryFormat
}

/**
 * Beim Senden (auch «Später senden»), unabhängig vom Editor. Thunderbird wartet, bis die
 * Regel entschieden hat; das Verfassen-Fenster ist so lange gesperrt.
 */
export function onBeforeSend(rule: (mail: BeforeSendMail) => Promise<BeforeSendDecision>): void {
  const listener = async (
    tab: messenger.tabs.Tab,
    details: ComposeDetails,
  ): Promise<BeforeSendAnswer> => {
    const { cancel, deliveryFormat } = await rule({
      composeTabId: tab.id ?? -1,
      deliveryFormat: details.deliveryFormat,
      html: bodyOf(details).html,
    })
    if (cancel) return { cancel: true }
    return deliveryFormat ? { details: { deliveryFormat } } : {}
  }
  // Thunderbird wartet auf ein Promise; die Typen kennen nur die direkte Antwort
  messenger.compose.onBeforeSend.addListener(
    listener as unknown as (
      ...args: Parameters<typeof listener>
    ) => Awaited<ReturnType<typeof listener>>,
  )
}

interface BeforeSendAnswer {
  cancel?: boolean
  details?: ComposeDetails
}

/** Knopf im Verfassen-Fenster; das Tastenkürzel (_execute_compose_action) löst ihn ebenfalls aus. */
export function onComposeActionClicked(listener: (composeTabId: number) => void): void {
  messenger.composeAction.onClicked.addListener((tab) => {
    if (tab.id !== undefined) listener(tab.id)
  })
}
