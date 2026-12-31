// Seite des Tabs «Einstellungen»: Ihn öffnet der Schraubenschlüssel in der Add-on-Verwaltung.
import { render } from 'preact'
import { parseSettings } from '../core/settings/settings'
import { loadPublishedChangelog } from '../platform/published-changelog'
import { quickActionsAccess, quickActionsTransfer } from '../platform/quick-actions'
import { getAddonVersion } from '../platform/runtime'
import { closeTab, hideAddressBar } from '../platform/settings-tab'
import {
  loadSiblingAbout,
  loadSiblingSettings,
  setSiblingSetting,
} from '../platform/sibling-settings'
import { loadStoredSettings, onStoredSettingsChanged, storeSettings } from '../platform/storage'
import { openLink } from '../platform/windows'
import { applyWorkMode } from '../platform/work-mode'
import { type PageServices, SettingsPage } from './SettingsPage'
import '../editor/editor.css'

const report = (what: string) => (error: unknown) => {
  console.error(`[Linus-Mail] ${what}`, error)
}

const root = document.getElementById('app')
if (root) {
  void hideAddressBar().catch(() => false)
  const initial = parseSettings(await loadStoredSettings().catch(() => null))
  // Was die Seite selbst gespeichert hat, kommt als Änderung zurück: Das ist nichts Neues
  let saved = JSON.stringify(initial)
  const services: PageServices = {
    version: getAddonVersion(),
    save(next) {
      saved = JSON.stringify(next)
      storeSettings(next)
        .then(() => applyWorkMode(next))
        .catch(report('Einstellungen konnten nicht gespeichert werden'))
    },
    onChanged(listener) {
      onStoredSettingsChanged((stored) => {
        const next = parseSettings(stored)
        const text = JSON.stringify(next)
        if (text === saved) return
        saved = text
        listener(next)
      })
    },
    siblingSettings: {
      load: loadSiblingSettings,
      set: setSiblingSetting,
      about: loadSiblingAbout,
    },
    quickActions: quickActionsAccess,
    quickActionsTransfer,
    openLink: (url) => void openLink(url).catch(report('Link konnte nicht geöffnet werden')),
    loadPublishedChangelog,
    close: () => void closeTab().catch(report('Tab konnte nicht geschlossen werden')),
  }
  render(<SettingsPage initial={initial} services={services} />, root)
}
