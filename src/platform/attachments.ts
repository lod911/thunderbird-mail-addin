/** Anhang der Mail im Verfassen-Fenster. Eingebettete Bilder gehören nicht dazu. */
export interface Attachment {
  id: number
  name: string
  /** Bytes; null, wenn Thunderbird sie nicht kennt */
  size: number | null
}

const fromCompose = ({ id, name = '', size = -1 }: messenger.compose.ComposeAttachment) => ({
  id,
  name,
  size: size >= 0 ? size : null,
})

export async function listAttachments(composeTabId: number): Promise<Attachment[]> {
  return (await messenger.compose.listAttachments(composeTabId)).map(fromCompose)
}

/**
 * Hängt eine Datei an; Thunderbird kopiert ihren Inhalt sofort. Übergeht es sie, weil es sie schon
 * kennt, liefert es trotzdem eine neue Kennung: Was wirklich in der Mail steckt, sagt nur
 * `listAttachments`.
 */
export async function addAttachment(composeTabId: number, file: File): Promise<Attachment> {
  return fromCompose(await messenger.compose.addAttachment(composeTabId, { file }))
}

export async function removeAttachment(composeTabId: number, id: number): Promise<void> {
  await messenger.compose.removeAttachment(composeTabId, id)
}

/** Kopie im Speicher: Mit dem Verfassen-Fenster löscht Thunderbird die Dateien dahinter. */
export async function loadAttachmentFile(id: number): Promise<File> {
  const file = await messenger.compose.getAttachmentFile(id)
  return new File([await file.arrayBuffer()], file.name, { type: file.type })
}

/** Anhang hinzugekommen oder entfernt, auch durch den Editor selbst. */
export function onAttachmentsChanged(composeTabId: number, listener: () => void): void {
  const ifOwn = (tab: messenger.tabs.Tab) => {
    if (tab.id === composeTabId) listener()
  }
  messenger.compose.onAttachmentAdded.addListener(ifOwn)
  messenger.compose.onAttachmentRemoved.addListener(ifOwn)
}
