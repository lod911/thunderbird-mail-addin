interface MainWindowApi {
  setOriginalButtonsHidden(isHidden: boolean): Promise<void>
}

/**
 * Blendet Thunderbirds eigene Knöpfe zum Verfassen und Antworten aus oder ein. Ohne Experiment
 * bleiben sie immer stehen.
 */
export async function setOriginalButtonsHidden(isHidden: boolean): Promise<void> {
  const { mainWindow } = messenger as unknown as { mainWindow?: MainWindowApi }
  await mainWindow?.setOriginalButtonsHidden(isHidden)
}
