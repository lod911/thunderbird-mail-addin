/** Schnittstelle aus src/experiment/; fehlt in der Build-Variante ohne Experiment. */
interface ComposeVisibilityApi {
  setEditorOnly(isEditorOnly: boolean): Promise<void>
  showNext(): Promise<void>
  cancelShowNext(): Promise<void>
  isHidden(tabId: number): Promise<boolean>
  isVisible(tabId: number): Promise<boolean>
  show(tabId: number): Promise<void>
  closeAsking(tabId: number): Promise<boolean>
  discard(tabId: number): Promise<void>
  quitAfterClose(): Promise<void>
  onCloseRequested: {
    addListener(listener: (isQuitting: boolean) => void, tabId: number): void
  }
}

const experiment = (): ComposeVisibilityApi | undefined =>
  (messenger as unknown as { composeVisibility?: ComposeVisibilityApi }).composeVisibility

// Sitzungsspeicher, weil Thunderbird das Hintergrundskript nach kurzer Ruhe beendet
const HIDDEN_PREFIX = 'hidden:'
/** Nur ohne Experiment: Das nächste Fenster soll sichtbar bleiben */
const SHOW_NEXT = 'showNext'

/** Gehört dieses Verfassen-Fenster zu einem Editor, der selbst sendet? */
export async function isComposeHidden(composeTabId: number): Promise<boolean> {
  const key = HIDDEN_PREFIX + composeTabId
  return (await messenger.storage.session.get(key))[key] === true
}

/** Versteckt sendet nur der Editor; nach einem Absturz kann das Fenster doch zu sehen sein. */
export async function isEditorSending(composeTabId: number): Promise<boolean> {
  if (!(await isComposeHidden(composeTabId))) return false
  return !((await experiment()?.isVisible(composeTabId)) ?? false)
}

/**
 * Sagt dem Experiment, ob es neue Verfassen-Fenster verstecken soll. Es merkt sich das über den
 * Neustart hinaus, denn beim Öffnen eines Fensters schläft das Hintergrundskript womöglich.
 */
export async function setEditorOnly(isEditorOnly: boolean): Promise<void> {
  await experiment()?.setEditorOnly(isEditorOnly)
}

/** Öffnet mit `open` ein Verfassen-Fenster, das auch bei «Nur Editor» sichtbar ist. */
export async function openVisible(open: () => Promise<unknown>): Promise<void> {
  const api = experiment()
  if (!api) await messenger.storage.session.set({ [SHOW_NEXT]: true })
  await api?.showNext()
  try {
    await open()
  } catch (error) {
    await api?.cancelShowNext()
    throw error
  } finally {
    if (!api) await messenger.storage.session.remove(SHOW_NEXT)
  }
}

const wasOpenedVisible = async () =>
  (await messenger.storage.session.get(SHOW_NEXT))[SHOW_NEXT] === true

/**
 * Übernimmt ein eben geöffnetes Verfassen-Fenster für den Editor; false, wenn es sichtbar bleiben
 * soll. Lässt es sich nicht verstecken, wird es minimiert.
 */
export async function adoptCompose(composeTabId: number, isEditorOnly: boolean): Promise<boolean> {
  const api = experiment()
  // Das Experiment hat beim Öffnen entschieden; seither kann die Arbeitsweise gewechselt haben
  const isWanted =
    (await api?.isHidden(composeTabId).catch(reportHiding)) ??
    (isEditorOnly && !(await wasOpenedVisible()))
  if (!isWanted) return false
  await messenger.storage.session.set({ [HIDDEN_PREFIX + composeTabId]: true })
  const isVisible = (await api?.isVisible(composeTabId).catch(() => true)) ?? true
  if (isVisible) await updateWindowOf(composeTabId, { state: 'minimized' })
  return true
}

/** Zeigt ein verstecktes Verfassen-Fenster; andere bleiben, wie sie sind. */
export async function showHiddenCompose(composeTabId: number): Promise<void> {
  if (!(await isComposeHidden(composeTabId))) return
  await messenger.storage.session.remove(HIDDEN_PREFIX + composeTabId)
  const isVisible = (await experiment()?.isVisible(composeTabId)) ?? true
  if (isVisible) await updateWindowOf(composeTabId, { state: 'normal', focused: true })
  else await experiment()?.show(composeTabId)
}

/**
 * Der Editor ist weg, ohne zu senden: Eine unveränderte Mail schliesst sich mit, zu einer
 * geänderten fragt Thunderbird wie beim Schliessen des Verfassen-Fensters.
 */
export async function closeHiddenCompose(composeTabId: number): Promise<void> {
  if (!(await isComposeHidden(composeTabId))) return
  const isHandled = await experiment()?.closeAsking(composeTabId)
  if (isHandled) await messenger.storage.session.remove(HIDDEN_PREFIX + composeTabId)
  else await showHiddenCompose(composeTabId)
}

/** Verwirft die Mail ohne Frage; ein selbst gespeicherter Entwurf bleibt. */
export async function discardHiddenCompose(composeTabId: number): Promise<void> {
  const api = experiment()
  // Ohne Experiment kann ein automatisch gespeicherter Entwurf zurückbleiben
  if (api) await api.discard(composeTabId)
  else await messenger.tabs.remove(composeTabId)
}

/**
 * Im Editor aufzurufen: Das «X» und das Beenden von Thunderbird warten ab jetzt auf ihn. Ohne
 * Experiment schliesst das Fenster wie jedes andere.
 */
export function onCloseRequested(
  composeTabId: number,
  listener: (isQuitting: boolean) => void,
): void {
  experiment()?.onCloseRequested.addListener(listener, composeTabId)
}

/** Holt das unterbrochene Beenden nach, sobald das aufrufende Fenster zu ist. */
export async function quitAfterClose(): Promise<void> {
  await experiment()?.quitAfterClose()
}

async function updateWindowOf(
  composeTabId: number,
  update: { state: 'minimized' | 'normal'; focused?: boolean },
): Promise<void> {
  const { windowId } = await messenger.tabs.get(composeTabId)
  if (windowId !== undefined) await messenger.windows.update(windowId, update)
}

function reportHiding(error: unknown): undefined {
  console.warn('[Mail-Editor] Verfassen-Fenster lässt sich nicht verstecken', error)
}
