import type { Settings } from '../core/settings/settings'
import { setEditorOnly } from './compose-visibility'
import { setOriginalButtonsHidden } from './main-window'
import { showThunderbirdMenus } from './thunderbird-menus'

/**
 * Passt Thunderbird an die Arbeitsweise an: Verfassen-Fenster, «Extras» und, nur wenn der User es
 * wünscht, die Originalknöpfe. Offene Mails bleiben, wie sie sind.
 */
export async function applyWorkMode({
  workMode,
  hideOriginalButtons,
}: Pick<Settings, 'workMode' | 'hideOriginalButtons'>): Promise<void> {
  const isEditorOnly = workMode === 'editorOnly'
  await Promise.all([
    setEditorOnly(isEditorOnly),
    setOriginalButtonsHidden(isEditorOnly && hideOriginalButtons),
    showThunderbirdMenus(isEditorOnly),
  ])
}
