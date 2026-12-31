import type { DraftSnapshot } from '../core/content/snapshots'
import { type MailAction, parseMailActions } from '../core/mail-actions/mail-actions'

const SETTINGS_KEY = 'settings'
const MAIL_ACTIONS_KEY = 'mailActions'
const SNAPSHOT_PREFIX = 'snapshot:'
const EDITOR_PREFIX = 'editor:'
const LIVE_PREFIX = 'live:'

/** Gespeicherte Einstellungen, ungeprüft (Prüfung: `parseSettings`). */
export async function loadStoredSettings(): Promise<unknown> {
  return (await messenger.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY]
}

export async function storeSettings(settings: object): Promise<void> {
  await messenger.storage.local.set({ [SETTINGS_KEY]: settings })
}

/** Meldet Einstellungen, die irgendein Fenster gespeichert hat (auch das eigene). */
export function onStoredSettingsChanged(listener: (settings: unknown) => void): void {
  messenger.storage.onChanged.addListener((changes, area) => {
    const change = changes[SETTINGS_KEY]
    if (area === 'local' && change) listener(change.newValue)
  })
}

/** Gespeicherte Quick Actions, ungeprüft (Prüfung: `parseMailActions`). */
export async function loadStoredMailActions(): Promise<unknown> {
  return (await messenger.storage.local.get(MAIL_ACTIONS_KEY))[MAIL_ACTIONS_KEY]
}

/**
 * Einziger Weg, die Quick Actions zu ändern: Hintergrundskript und Einstellungen ändern sie beide,
 * auch gleichzeitig. Die Sperre gilt über alle Seiten des Add-ins. `change` bekommt den neusten
 * Stand; `null` heisst, es gibt nichts zu ändern.
 */
export async function changeMailActions(
  change: (actions: MailAction[]) => MailAction[] | null,
): Promise<void> {
  await navigator.locks.request(MAIL_ACTIONS_KEY, async () => {
    const changed = change(parseMailActions(await loadStoredMailActions()))
    if (changed) await messenger.storage.local.set({ [MAIL_ACTIONS_KEY]: changed })
  })
}

export function onStoredMailActionsChanged(listener: () => void): void {
  messenger.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[MAIL_ACTIONS_KEY]) listener()
  })
}

// Ein Eintrag je Zwischenstand: Mehrere Editoren überschreiben sich so nicht gegenseitig

export async function loadStoredSnapshots(): Promise<unknown[]> {
  const all = await messenger.storage.local.get()
  return Object.keys(all)
    .filter((key) => key.startsWith(SNAPSHOT_PREFIX))
    .map((key) => all[key])
}

export async function storeSnapshot(snapshot: DraftSnapshot): Promise<void> {
  await messenger.storage.local.set({ [SNAPSHOT_PREFIX + snapshot.id]: snapshot })
}

export async function removeSnapshots(ids: readonly string[]): Promise<void> {
  await messenger.storage.local.remove(ids.map((id) => SNAPSHOT_PREFIX + id))
}

// Sitzungsspeicher: überlebt das Schlafen des Hintergrundskripts, nicht aber einen Neustart

/** Editor-Fenster, das zuletzt für dieses Verfassen-Fenster geöffnet wurde. */
export async function recallEditorWindow(composeTabId: number): Promise<number | null> {
  const key = EDITOR_PREFIX + composeTabId
  const value: unknown = (await messenger.storage.session.get(key))[key]
  return typeof value === 'number' ? value : null
}

export async function rememberEditorWindow(composeTabId: number, windowId: number): Promise<void> {
  await messenger.storage.session.set({ [EDITOR_PREFIX + composeTabId]: windowId })
}

/** Verfassen-Fenster, zu dem dieses Editor-Fenster gehört. */
export async function recallComposeOf(editorWindowId: number): Promise<number | null> {
  const all = await messenger.storage.session.get()
  const entry = Object.entries(all).find(
    ([key, windowId]) => key.startsWith(EDITOR_PREFIX) && windowId === editorWindowId,
  )
  return entry ? Number(entry[0].slice(EDITOR_PREFIX.length)) : null
}

/** Merkt, dass dieser Zwischenstand zu einem offenen Fenster gehört. */
export async function markSnapshotLive(id: string, windowId: number): Promise<void> {
  await messenger.storage.session.set({ [LIVE_PREFIX + id]: windowId })
}

/** Kennungen der Zwischenstände, deren Editor noch offen ist. */
export async function liveSnapshotIds(openWindowIds: readonly number[]): Promise<Set<string>> {
  const all = await messenger.storage.session.get()
  return new Set(
    Object.entries(all)
      .filter(([key, windowId]) => key.startsWith(LIVE_PREFIX) && openWindowIds.includes(windowId))
      .map(([key]) => key.slice(LIVE_PREFIX.length)),
  )
}
