export interface EditorWindowOps {
  openEditor(composeTabId: number, clickedAt: number | null): Promise<number>
  /** false, wenn das Fenster nicht mehr offen ist */
  focusWindow(windowId: number): Promise<boolean>
  recall(composeTabId: number): Promise<number | null>
  remember(composeTabId: number, windowId: number): Promise<void>
}

/**
 * Zuordnung Verfassen-Fenster (composeTabId) ↔ Editor-Fenster (windowId). Sie liegt im
 * Sitzungsspeicher, weil Thunderbird das Hintergrundskript nach kurzer Ruhe beendet.
 */
export class EditorRegistry {
  // Ein zweiter Klick während des Öffnens wartet auf dasselbe Fenster
  readonly #opening = new Map<number, Promise<number>>()
  readonly #ops: EditorWindowOps

  constructor(ops: EditorWindowOps) {
    this.#ops = ops
  }

  async openOrFocus(composeTabId: number, clickedAt: number | null = null): Promise<number> {
    const running = this.#opening.get(composeTabId)
    if (running) return running
    const opening = this.#openOrFocus(composeTabId, clickedAt)
    this.#opening.set(composeTabId, opening)
    try {
      return await opening
    } finally {
      this.#opening.delete(composeTabId)
    }
  }

  async #openOrFocus(composeTabId: number, clickedAt: number | null): Promise<number> {
    const known = await this.#ops.recall(composeTabId)
    if (known !== null && (await this.#ops.focusWindow(known))) return known
    const windowId = await this.#ops.openEditor(composeTabId, clickedAt)
    await this.#ops.remember(composeTabId, windowId)
    return windowId
  }
}
