import type { App } from './app'

/** Inhalt eines Anhangs unter seinem Namen; null, wenn er sich nicht lesen lässt (mit Meldung). */
async function readAttachment(app: App, key: string): Promise<File | null> {
  const entry = app.attachments?.entries.find((candidate) => candidate.key === key)
  if (!entry || !app.attachments) return null
  const file = await app.attachments.fileOf(key)
  if (!file) {
    app.showMessage(`«${entry.name}» lässt sich nicht lesen.`, true)
    return null
  }
  // Angehängte Dateien tragen den Namen nicht immer im File-Objekt
  return file.name ? file : new File([file], entry.name, { type: file.type })
}

/**
 * Doppelklick oder Enter auf einem Anhang: Eine Kopie geht im Programm auf, das Windows dafür
 * vorsieht (S8.1). Die Mail bleibt, wie sie ist, und der Editor offen.
 */
export async function openAttachment(app: App, key: string): Promise<void> {
  const file = await readAttachment(app, key)
  if (!file) return
  try {
    const openedAs = (await app.services.openAttachment?.(file)) ?? 'unavailable'
    const messages = {
      app: `«${file.name}» geht im passenden Programm auf.`,
      blocked: `«${file.name}» ist ein Programm oder Skript. Zur Sicherheit öffnet der Editor es nicht.`,
      unavailable: 'Anhänge lassen sich in dieser Ausgabe des Editors nicht öffnen.',
    }
    app.showMessage(messages[openedAs], openedAs !== 'app')
  } catch (error) {
    console.error('[Mail-Editor] Anhang nicht geöffnet', error)
    app.showMessage(`«${file.name}» liess sich nicht öffnen.`, true)
  }
}

/** «Speichern» im Vorschaubereich: eine Kopie an einem Ort nach Wahl. */
export async function saveAttachment(app: App, key: string): Promise<void> {
  const file = await readAttachment(app, key)
  if (!file) return
  try {
    if (await app.services.saveAttachment?.(file)) {
      app.showMessage(`«${file.name}» ist gespeichert.`)
    }
  } catch (error) {
    console.error('[Mail-Editor] Anhang nicht gespeichert', error)
    app.showMessage(`«${file.name}» liess sich nicht speichern.`, true)
  }
}
