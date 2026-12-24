import { composeSettled } from './compose'
import { getMessage } from './i18n'

export const RESPONSE_KINDS = ['reply', 'replyAll', 'forward'] as const
export type ResponseKind = (typeof RESPONSE_KINDS)[number]

/** Menüeinträge und Tastenkürzel heissen gleich: «ed-reply» usw. */
const idOf = (kind: ResponseKind) => `ed-${kind}`
const kindOf = (id: string | number) => RESPONSE_KINDS.find((kind) => idOf(kind) === id) ?? null

/**
 * «Antworten» usw. beim Rechtsklick in der Nachrichtenliste. Im Lesefenster setzt das
 * Experiment drei Knöpfe ein (`mainWindow`); ohne es bleibt ein Knopf mit diesem Menü, weil
 * Thunderbird jedem Add-in dort nur einen erlaubt.
 */
export function createResponseMenus(): void {
  for (const kind of RESPONSE_KINDS) {
    messenger.menus.create({
      id: idOf(kind),
      title: getMessage(`${kind}InEditor`),
      contexts: ['message_list', 'message_display_action_menu'],
    })
  }
}

/** Meldet die gewählte Antwort-Art samt der gemeinten Mail. */
export function onRespond(listener: (kind: ResponseKind, messageId: number) => void): void {
  messenger.menus.onClicked.addListener(async (info, tab) => {
    const kind = kindOf(info.menuItemId)
    if (!kind) return
    const messageId = info.selectedMessages?.messages[0]?.id ?? (await currentMessageId(tab?.id))
    if (messageId !== undefined) listener(kind, messageId)
  })
  messenger.commands.onCommand.addListener(async (name, tab) => {
    const kind = kindOf(name)
    if (!kind) return
    const messageId = await currentMessageId(tab?.id)
    if (messageId !== undefined) listener(kind, messageId)
  })
}

/** «Neue Mail»: Knopf in der Symbolleiste oder Tastenkürzel. */
export function onNewMail(listener: (tabId: number | undefined) => void): void {
  messenger.action.onClicked.addListener((tab) => listener(tab.id))
  messenger.commands.onCommand.addListener((name, tab) => {
    if (name === 'ed-new') listener(tab?.id)
  })
}

/** Angezeigte Mail; ohne Nachrichtenbereich die in der Liste markierte. */
export async function currentMessageId(tabId: number | undefined): Promise<number | undefined> {
  if (tabId === undefined) return undefined
  const displayed = await messenger.messageDisplay.getDisplayedMessages(tabId).catch(() => null)
  // Manifest V3 liefert eine MessageList, die Typen kennen nur die Liste aus V2
  const list = displayed as unknown as messenger.messages.MessageList | null
  if (list?.messages?.[0]) return list.messages[0].id
  const selected = await messenger.mailTabs.getSelectedMessages(tabId).catch(() => null)
  return selected?.messages[0]?.id
}

/** Öffnet das Verfassen-Fenster und liefert dessen composeTabId. */
export async function beginResponse(kind: ResponseKind, messageId: number): Promise<number> {
  const tab = await (kind === 'forward'
    ? beginForward(messageId)
    : messenger.compose.beginReply(messageId, kind === 'reply' ? 'replyToSender' : 'replyToAll'))
  if (tab.id === undefined) throw new Error('Verfassen-Fenster ohne composeTabId.')
  await composeSettled(tab.id)
  return tab.id
}

/**
 * Öffnet eine neue, leere Mail und liefert deren composeTabId. Absender ist wie bei Thunderbirds
 * eigenem Knopf der des Kontos, dessen Ordner gerade offen ist.
 */
export async function beginNewMail(
  tabId: number | undefined,
  options: { isPlainText?: false } = {},
): Promise<number> {
  const sender = await senderOfFolder(tabId)
  const tab = await messenger.compose.beginNew({ ...options, ...sender })
  if (tab.id === undefined) throw new Error('Verfassen-Fenster ohne composeTabId.')
  await composeSettled(tab.id)
  return tab.id
}

async function senderOfFolder(tabId: number | undefined): Promise<{ identityId?: string }> {
  if (tabId === undefined) return {}
  const mailTab = await messenger.mailTabs.get(tabId).catch(() => null)
  const accountId = mailTab?.displayedFolder?.accountId
  const identity = accountId ? await messenger.identities.getDefault(accountId) : null
  return identity?.id ? { identityId: identity.id } : {}
}

/** Ohne Absender nimmt Thunderbird den falschen oder öffnet gar kein Fenster. */
async function beginForward(messageId: number): Promise<messenger.tabs.Tab> {
  const identityId = await senderFor(messageId)
  return messenger.compose.beginForward(
    messageId,
    'forwardInline',
    identityId ? { identityId } : undefined,
  )
}

/** Wie Thunderbird selbst: die angeschriebene Adresse des Kontos, sonst dessen Standard. */
async function senderFor(messageId: number): Promise<string | undefined> {
  const { folder, recipients, ccList } = await messenger.messages.get(messageId)
  const accountId = folder?.accountId
  const own = accountId ? await messenger.identities.list(accountId) : []
  const candidates = own.length > 0 ? own : await messenger.identities.list()
  const addressed = [...recipients, ...ccList].join(' ').toLowerCase()
  const match = candidates.find(({ email }) => email && addressed.includes(email.toLowerCase()))
  const standard = accountId && !match ? await messenger.identities.getDefault(accountId) : null
  return (match ?? standard ?? candidates[0])?.id
}
