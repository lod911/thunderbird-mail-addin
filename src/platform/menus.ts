import { createResponseMenus } from './respond'
import { createThunderbirdMenus } from './thunderbird-menus'

const OPEN_EDITOR_MENU_ID = 'open-editor'
const EDITOR_PAGES = 'editor/*'

export interface MenuEntry {
  /** Kennung des Befehls im Editor */
  id: string
  title: string
}

/**
 * Rechtsklick-Einträge: «Im Editor bearbeiten» im Verfassen-Fenster und die Befehle im
 * Text des Editors. Thunderbirds eigene Einträge (Rechtschreibvorschläge) bleiben stehen.
 */
export async function createMenus(
  openEditorTitle: string,
  editorEntries: readonly MenuEntry[],
): Promise<void> {
  // create() bei jedem Start: Menüeinträge überleben das Neuladen des Add-ins nicht zuverlässig
  await messenger.menus.removeAll()
  messenger.menus.create({
    id: OPEN_EDITOR_MENU_ID,
    title: openEditorTitle,
    contexts: ['compose_body'],
  })
  for (const { id, title } of editorEntries) {
    messenger.menus.create({
      id,
      title,
      contexts: ['editable'],
      documentUrlPatterns: [messenger.runtime.getURL(EDITOR_PAGES)],
    })
  }
  createResponseMenus()
  createThunderbirdMenus()
}

/** Rechtsklick im Mailtext des Verfassen-Fensters. */
export function onOpenEditorMenu(listener: (composeTabId: number) => void): void {
  messenger.menus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === OPEN_EDITOR_MENU_ID && tab?.id !== undefined) listener(tab.id)
  })
}

/**
 * Verbindet die Einträge mit dem Editor, in dessen Fenster diese Funktion läuft.
 * Beim Öffnen des Menüs erscheinen nur die Befehle, die an dieser Stelle möglich sind.
 */
export async function connectEditorMenu(
  ids: readonly string[],
  isAvailable: (id: string) => boolean,
  run: (id: string) => void,
): Promise<void> {
  const own = await messenger.tabs.getCurrent()
  messenger.menus.onShown.addListener(async (_info, tab) => {
    if (tab?.id !== own?.id) return
    await Promise.all(ids.map((id) => messenger.menus.update(id, { visible: isAvailable(id) })))
    await messenger.menus.refresh()
  })
  messenger.menus.onClicked.addListener((info, tab) => {
    const id = String(info.menuItemId)
    if (tab?.id === own?.id && ids.includes(id)) run(id)
  })
}
