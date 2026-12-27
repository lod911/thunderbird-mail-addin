// Was der Tab «Einstellungen» (`src/settings`) von Thunderbird braucht, ausser dem, was auch der
// Editor braucht: sich schliessen und die Zeile mit der eigenen Adresse ausblenden.

/** Schliesst den Tab, in dem die Seite steht: nach «Schliessen» im Dialog */
export async function closeTab(): Promise<void> {
  const current = await messenger.tabs.getCurrent()
  if (current?.id !== undefined) await messenger.tabs.remove(current.id)
}

/** Als Tab geöffnet, stünde über dem Dialog eine Zeile mit der Adresse der Seite */
export async function hideAddressBar(): Promise<boolean> {
  const { mainWindow } = messenger as unknown as {
    mainWindow?: { hideAddressBar(): Promise<boolean> }
  }
  return (await mainWindow?.hideAddressBar()) ?? false
}
