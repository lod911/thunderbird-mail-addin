/**
 * Recht, die Zwischenablage zu lesen. Es ist freiwillig, damit Updates nicht auf eine
 * Zustimmung warten. Muss direkt aus einem Klick oder Tastendruck aufgerufen werden.
 */
export async function requestClipboard(): Promise<boolean> {
  try {
    return await messenger.permissions.request({ permissions: ['clipboardRead'] })
  } catch (error) {
    console.warn('[Mail-Editor] Recht für die Zwischenablage nicht erhalten', error)
    return false
  }
}
