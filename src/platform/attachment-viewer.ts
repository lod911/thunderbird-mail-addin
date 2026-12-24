/** Wie ein Anhang aufging: im Programm von Windows oder gar nicht. */
export type OpenedAs = 'app' | 'blocked' | 'unavailable'

interface AttachmentViewerApi {
  open(file: File, name: string): Promise<Exclude<OpenedAs, 'unavailable'>>
  save(file: File, name: string): Promise<boolean>
  print(frameName: string): Promise<void>
}

/** Fehlt, wenn Thunderbird Experimente sperrt (Ausgabe ohne Experiment). */
const viewer = () =>
  (messenger as unknown as { attachmentViewer?: AttachmentViewerApi }).attachmentViewer

/** Öffnet eine Kopie des Anhangs ausserhalb des Editors (S7.13, S8.1). */
export async function openAttachmentFile(file: File): Promise<OpenedAs> {
  const api = viewer()
  if (!api) return 'unavailable'
  return api.open(file, file.name)
}

/** Speichern und Drucken gibt es nur mit dem Experiment; ohne fehlen die Knöpfe dafür. */
export function attachmentTools() {
  const api = viewer()
  if (!api) return {}
  return {
    saveAttachment: (file: File) => api.save(file, file.name),
    printFrame: (name: string) => api.print(name),
  }
}
