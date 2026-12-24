export interface TakeOverOps {
  /** false, wenn das Verfassen-Fenster sichtbar bleiben soll */
  adopt(composeTabId: number): Promise<boolean>
  /** Mailtext, sobald Thunderbird ihn fertig aufgebaut hat */
  loadBody(composeTabId: number): Promise<{ isPlainText: boolean }>
  openEditor(composeTabId: number): Promise<unknown>
  show(composeTabId: number): Promise<void>
}

/**
 * «Nur Editor» (S7.9): Öffnet zu einem versteckten Verfassen-Fenster den Editor, egal wie es
 * aufging. Liefert false, wenn das Fenster nicht versteckt ist und darum niemand eingreift.
 */
export async function takeOverCompose(composeTabId: number, ops: TakeOverOps): Promise<boolean> {
  if (!(await ops.adopt(composeTabId))) return false
  try {
    // Nur-Text-Mails kann der Editor nicht bearbeiten; dort schreibt der User weiter
    if ((await ops.loadBody(composeTabId)).isPlainText) await ops.show(composeTabId)
    else await ops.openEditor(composeTabId)
  } catch (error) {
    await ops.show(composeTabId)
    throw error
  }
  return true
}
