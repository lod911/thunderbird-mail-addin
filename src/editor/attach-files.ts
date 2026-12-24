import type { App } from './app'

/** Hängt Dateien an; false, sobald die Mail unterwegs ist: Sie fehlten darin. */
export function attachFiles(app: App, files: readonly File[]): boolean {
  if (app.view.busy) {
    app.showMessage('Während des Sendens lässt sich nichts mehr anhängen.', true)
    return false
  }
  app.attachments?.add(files)
  return true
}

/** Wohin gerade Dateien gezogen werden: `header` = loslassen hängt sie an. */
export type FileDrag = 'header' | 'elsewhere' | null

const isInHeader = ({ target }: Event) =>
  target instanceof Element && target.closest('.mail-header') !== null

/**
 * Dateien auf dem Kopfbereich werden Anhang. Überall sonst (ausser im Textfeld) geschieht nichts:
 * Sonst wäre es Thunderbird überlassen, ob es die Datei anstelle des Editors öffnet.
 */
export function watchFileDrag(app: App, onDrag: (drag: FileDrag) => void): () => void {
  const listeners = new AbortController()
  const onFiles = (type: string, handle: (event: DragEvent, transfer: DataTransfer) => void) =>
    document.addEventListener(
      type,
      (event) => {
        const { dataTransfer } = event as DragEvent
        if (dataTransfer?.types.includes('Files')) handle(event as DragEvent, dataTransfer)
      },
      { signal: listeners.signal },
    )

  onFiles('dragover', (event, transfer) => {
    const isHeader = isInHeader(event)
    onDrag(isHeader ? 'header' : 'elsewhere')
    // Das Textfeld nimmt Dateien selbst an
    if (event.defaultPrevented) return
    event.preventDefault()
    transfer.dropEffect = isHeader ? 'copy' : 'none'
  })
  onFiles('dragleave', ({ relatedTarget }) => {
    if (relatedTarget === null) onDrag(null)
  })
  onFiles('drop', (event, transfer) => {
    onDrag(null)
    if (event.defaultPrevented) return
    event.preventDefault()
    if (isInHeader(event)) attachFiles(app, [...transfer.files])
  })
  return () => listeners.abort()
}
