import { getMessage } from './i18n'
import { currentMessageId, RESPONSE_KINDS, type ResponseKind } from './respond'

export type ComposeStart = 'new' | ResponseKind

const PARENT_ID = 'thunderbird'
const STARTS = ['new', ...RESPONSE_KINDS] as const
const idOf = (start: ComposeStart) => `${PARENT_ID}-${start}`

/** Einträge einer Mail, die es schon gibt; ohne gewählte Mail lassen sie sich nicht wählen */
const responseIds = RESPONSE_KINDS.map(idOf)

/**
 * «Extras → Im Thunderbird-Fenster schreiben» (S7.10): der bewusste Weg am Editor vorbei. Erst
 * sichtbar, wenn die Arbeitsweise feststeht (`showThunderbirdMenus`).
 */
export function createThunderbirdMenus(): void {
  const contexts: messenger.menus.ContextType[] = ['tools_menu']
  messenger.menus.create({
    id: PARENT_ID,
    title: getMessage('writeInThunderbird'),
    contexts,
    visible: false,
  })
  for (const start of STARTS) {
    messenger.menus.create({
      id: idOf(start),
      parentId: PARENT_ID,
      title: getMessage(`${start}InThunderbird`),
      contexts,
    })
  }
}

/** Nur bei «Nur Editor» nötig; sonst führt jeder Weg ohnehin ins Verfassen-Fenster. */
export async function showThunderbirdMenus(isVisible: boolean): Promise<void> {
  await messenger.menus.update(PARENT_ID, { visible: isVisible })
}

/** Lässt die Einträge zum Antworten nur bei gewählter Mail zu, sobald sich «Extras» öffnet. */
export function watchThunderbirdMenus(menusReady: Promise<unknown>): void {
  messenger.menus.onShown.addListener(async (info, tab) => {
    if (!info.contexts.includes('tools_menu')) return
    await menusReady
    const enabled = (await currentMessageId(tab?.id)) !== undefined
    await Promise.all(responseIds.map((id) => messenger.menus.update(id, { enabled })))
    await messenger.menus.refresh()
  })
}

/** Meldet die Wahl samt der Mail, zu der geantwortet wird; null bei «Neue Nachricht». */
export function onThunderbirdMenu(
  listener: (start: ComposeStart, messageId: number | null, tabId: number | undefined) => void,
): void {
  messenger.menus.onClicked.addListener(async (info, tab) => {
    const start = STARTS.find((candidate) => idOf(candidate) === info.menuItemId)
    if (!start) return
    const messageId = start === 'new' ? null : await currentMessageId(tab?.id)
    if (messageId !== undefined) listener(start, messageId, tab?.id)
  })
}
