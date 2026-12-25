// Gespräch mit dem Add-in Linus-Kalender: Es fragt, Linus-Mail antwortet. Keinem anderen Add-in
// wird geantwortet. Auf eine Frage, die diese Version nicht kennt, schweigt Linus-Mail; der
// Kalender macht dann ohne Linus-Mail weiter.
import { RESPONSE_KINDS, type ResponseKind } from './respond'
import { getAddonVersion } from './runtime'

export const LINUS_CALENDAR_ID = 'calendar-addin@lod911'

export interface CalendarBridgeHost {
  /** «Antworten» usw. im Editor öffnen */
  respond(kind: ResponseKind, messageId: number): void
}

type Request = { type?: unknown } & Record<string, unknown>

/**
 * Die Nummer einer Mail gilt nur in dieser Sitzung und ist nicht zugesichert über Add-ins hinweg.
 * Darum zählt die Kennung (Message-ID): Passt die Nummer nicht dazu, wird gesucht.
 */
async function findMessage(messageId: unknown, headerMessageId: unknown): Promise<number | null> {
  if (typeof headerMessageId !== 'string' || headerMessageId === '') return null
  if (typeof messageId === 'number') {
    const known = await messenger.messages.get(messageId).catch(() => null)
    if (known?.headerMessageId === headerMessageId) return messageId
  }
  // Ohne `returnMessageListId` kommt eine Liste, die Typen kennen auch deren Kennung
  const found = (await messenger.messages
    .query({ headerMessageId })
    .catch(() => null)) as messenger.messages.MessageList | null
  return found?.messages?.[0]?.id ?? null
}

async function respond(request: Request, host: CalendarBridgeHost) {
  const kind = RESPONSE_KINDS.find((candidate) => candidate === request.kind)
  const messageId = kind ? await findMessage(request.messageId, request.headerMessageId) : null
  if (!kind || messageId === null) return { handled: false }
  host.respond(kind, messageId)
  return { handled: true }
}

/** Hintergrund: beantwortet die Fragen von Linus-Kalender. */
export function hostCalendarBridge(host: CalendarBridgeHost): void {
  messenger.runtime.onMessageExternal.addListener((message: unknown, sender) => {
    if (sender.id !== LINUS_CALENDAR_ID) return undefined
    const request = (message ?? {}) as Request
    switch (request.type) {
      case 'ping':
        return Promise.resolve({ version: getAddonVersion() })
      case 'respond':
        return respond(request, host)
    }
    return undefined
  })
}
