import {
  buildEditorLaunchQuery,
  buildSignatureQuery,
  type EditorLaunchParams,
} from './editor-launch'

const EDITOR_PAGE = 'editor/editor.html'
const CHECK_PAGE = 'check/check.html'

async function openPopup(path: string, width: number, height: number): Promise<number> {
  const window = await messenger.windows.create({
    type: 'popup',
    url: messenger.runtime.getURL(path),
    width,
    height,
  })
  if (window.id === undefined) throw new Error('Fenster ohne windowId erstellt.')
  return window.id
}

/** Öffnet das Editor-Fenster und liefert dessen windowId. Breit genug für eine einzeilige Leiste. */
export const openEditorWindow = (params: EditorLaunchParams): Promise<number> =>
  openPopup(EDITOR_PAGE + buildEditorLaunchQuery(params), 1180, 820)

export const openSignatureWindow = (identityId: string): Promise<number> =>
  openPopup(EDITOR_PAGE + buildSignatureQuery(identityId), 1180, 640)

/** Rückfrage der Senden-Prüfung für ein Verfassen-Fenster. */
export const openCheckWindow = (composeTabId: number): Promise<number> =>
  openPopup(`${CHECK_PAGE}?composeTabId=${composeTabId}`, 520, 360)

/** Holt ein Fenster nach vorn; false, wenn es nicht mehr offen ist. */
export async function focusWindow(windowId: number): Promise<boolean> {
  try {
    await messenger.windows.update(windowId, { focused: true })
    return true
  } catch {
    return false
  }
}

export async function currentWindowId(): Promise<number> {
  const current = await messenger.windows.getCurrent()
  if (current.id === undefined) throw new Error('Aktuelles Fenster ohne windowId.')
  return current.id
}

export async function openWindowIds(): Promise<number[]> {
  const windows = await messenger.windows.getAll()
  return windows.flatMap(({ id }) => (id === undefined ? [] : [id]))
}

/** Schliesst das Fenster der aufrufenden Seite (z. B. den Editor nach «Übernehmen»). */
export async function closeCurrentWindow(): Promise<void> {
  await messenger.windows.remove(await currentWindowId())
}

export function onWindowClosed(listener: (windowId: number) => void): void {
  messenger.windows.onRemoved.addListener(listener)
}

/** Meldet, dass das Verfassen-Fenster geschlossen wurde (auch nach dem Senden). */
export function onComposeClosed(composeTabId: number, listener: () => void): void {
  messenger.tabs.onRemoved.addListener((tabId) => {
    if (tabId === composeTabId) listener()
  })
}

export async function openLink(url: string): Promise<void> {
  await messenger.windows.openDefaultBrowser(url)
}
