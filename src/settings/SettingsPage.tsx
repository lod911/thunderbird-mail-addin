// Der Tab, den der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet: nur der Dialog
// «Einstellungen», derselbe wie im Editor, mit Linus-Editor zuoberst. Eine Mail gibt es hier
// nicht; was der Dialog sonst vom Editor bekommt, stellt diese Seite.
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { Settings } from '../core/settings/settings'
import type { AppServices } from '../editor/app'
import { SettingsDialog, type SettingsHost } from '../editor/ui/SettingsDialog'
import '../linus-common/settings-dialog.css'

export interface PageServices
  extends Pick<AppServices, 'siblingSettings' | 'openLink' | 'loadPublishedChangelog'> {
  /** Die installierte Version laut Manifest */
  version: string
  save(settings: Settings): void
  /** Ein Editor-Fenster oder ein anderes Linus-Add-in hat die Einstellungen geändert */
  onChanged(listener: (settings: Settings) => void): void
  /** Schliesst den Tab */
  close(): void
}

interface SettingsPageProps {
  /** Die Einstellungen, wie sie beim Öffnen gespeichert sind */
  initial: Settings
  services: PageServices
}

export function SettingsPage({ initial, services }: SettingsPageProps) {
  const [settings, setSettings] = useState(initial)
  useEffect(() => services.onChanged(setSettings), [services])
  const host = useMemo(
    (): SettingsHost => ({
      settings,
      version: services.version,
      changeSettings: (patch) => {
        const next = { ...settings, ...patch }
        setSettings(next)
        services.save(next)
      },
      services,
    }),
    [settings, services],
  )
  return <SettingsDialog asPage app={host} onClose={services.close} />
}
