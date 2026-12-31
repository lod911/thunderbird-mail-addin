// Gespräch mit dem Add-in Linus-Kalender: Es fragt, Linus-Mail antwortet. Nach Einstellungen,
// Befehlen und Quick Actions darf jedes Linus-Add-in fragen (siehe `core/settings/describe`,
// `core/commands/shared` und `linus-common/quick-actions-conversation`), alles andere nur
// Linus-Kalender. Auf eine Frage, die diese Version nicht kennt, schweigt Linus-Mail; der Kalender
// macht dann ohne Linus-Mail weiter.

import { isSharedCommand, SHARED_COMMANDS, type SharedCommandId } from '../core/commands/shared'
import { describeSettings, withSetting } from '../core/settings/describe'
import type { Settings } from '../core/settings/settings'
import { LINUS_ADDONS, SETTINGS_GROUP, siblingsOf } from '../core/settings/siblings'
import {
  answerQuickActionCommands,
  type QuickActionCommandsAccess,
} from '../linus-common/quick-action-commands'
import type { QuickActionsAccess } from '../linus-common/quick-actions'
import { answerQuickActions } from '../linus-common/quick-actions-conversation'
import type { SettingsAnswer } from '../linus-common/settings'
import { RESPONSE_KINDS, type ResponseKind } from './respond'
import { getAddonVersion } from './runtime'

export const LINUS_CALENDAR_ID = 'calendar-addin@lod911'
const OWN_ID = 'mail-addin@lod911'
/** Unter diesem Namen stehen die Befehle im Befehlsmenü der anderen Add-ins */
const OWN_NAME = LINUS_ADDONS.find(({ id }) => id === OWN_ID)?.name ?? ''
const SIBLING_IDS = new Set(siblingsOf(OWN_ID).map(({ id }) => id))

export interface CalendarBridgeHost {
  /** «Antworten» usw. im Editor öffnen */
  respond(kind: ResponseKind, messageId: number): void
  /** Neue Mail im Editor öffnen */
  newMail(): void
  /** Die gespeicherten Einstellungen, geprüft */
  loadSettings(): Promise<Settings>
  /** Speichert die Einstellungen und passt Thunderbird an die Arbeitsweise an */
  saveSettings(settings: Settings): Promise<void>
  /** Konten, Ordner und Quick Actions, derselbe Zugang wie im eigenen Dialog */
  quickActions: QuickActionsAccess
  /** Die Quick Actions im Befehlsmenü */
  quickActionCommands: QuickActionCommandsAccess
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

const describe = (settings: Settings): SettingsAnswer => ({
  ...SETTINGS_GROUP,
  quickActions: true,
  sections: describeSettings(settings),
})

/**
 * Ein Feld der Einstellungen ändern. Die Antwort beschreibt den Stand danach: Ein Feld kann andere
 * erscheinen oder verschwinden lassen.
 */
async function setSetting(request: Request, host: CalendarBridgeHost): Promise<SettingsAnswer> {
  const settings = await host.loadSettings()
  const changed = withSetting(settings, request.key, request.value)
  if (changed) await host.saveSettings(changed)
  return { ...describe(changed ?? settings), changed: changed !== null }
}

/**
 * Editor: bittet Linus-Kalender, «Zeit finden» für die Mail in diesem Fenster zu öffnen.
 * false: Das Add-in fehlt, ist abgeschaltet oder kennt die Bitte noch nicht.
 */
export async function requestFindTime(editorWindowId: number, subject: string): Promise<boolean> {
  try {
    const answer = (await messenger.runtime.sendMessage(LINUS_CALENDAR_ID, {
      type: 'findTime',
      editorWindowId,
      subject,
    })) as { handled?: unknown } | undefined
    return answer?.handled === true
  } catch {
    return false
  }
}

/**
 * Editor: nimmt die Tabelle aus «Zeit finden» an. Jedes Editor-Fenster hört mit; es antwortet nur
 * jenes, für das die Tabelle bestimmt ist.
 */
export function onInsertTable(editorWindowId: number, insert: (html: string) => boolean): void {
  messenger.runtime.onMessageExternal.addListener((message: unknown, sender) => {
    if (sender.id !== LINUS_CALENDAR_ID) return undefined
    const request = (message ?? {}) as Request
    if (request.type !== 'insertTable' || request.editorWindowId !== editorWindowId) {
      return undefined
    }
    const { html } = request
    return Promise.resolve({ inserted: typeof html === 'string' && insert(html) })
  })
}

/** Was die Befehle aus `core/commands/shared.ts` tun; fehlt einer, meldet es TypeScript */
const RUN: Record<SharedCommandId, (host: CalendarBridgeHost) => void> = {
  'new-mail': (host) => host.newMail(),
}

function runCommand(request: Request, host: CalendarBridgeHost) {
  if (!isSharedCommand(request.id)) return { ok: false }
  RUN[request.id](host)
  return { ok: true }
}

/** Hintergrund: beantwortet die Fragen von Linus-Kalender und der anderen Linus-Add-ins. */
export function hostCalendarBridge(host: CalendarBridgeHost): void {
  messenger.runtime.onMessageExternal.addListener((message: unknown, sender) => {
    if (!sender.id || !SIBLING_IDS.has(sender.id)) return undefined
    const request = (message ?? {}) as Request
    switch (request.type) {
      case 'settings':
        return host.loadSettings().then(describe)
      case 'setSetting':
        return setSetting(request, host)
      case 'commands':
        return Promise.resolve({ name: OWN_NAME, commands: SHARED_COMMANDS })
      case 'runCommand':
        return Promise.resolve(runCommand(request, host))
      case 'quickActions':
      case 'changeQuickActions':
        return answerQuickActions(host.quickActions, request)
      case 'quickActionCommands':
      case 'runQuickAction':
        return answerQuickActionCommands(host.quickActionCommands, request)
    }
    if (sender.id !== LINUS_CALENDAR_ID) return undefined
    switch (request.type) {
      case 'ping':
        return Promise.resolve({ version: getAddonVersion() })
      case 'respond':
        return respond(request, host)
    }
    return undefined
  })
}
