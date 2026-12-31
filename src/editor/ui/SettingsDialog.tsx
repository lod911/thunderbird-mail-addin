// Der Dialog «Einstellungen» ist der gemeinsame Baustein aller Linus-Add-ins
// (`src/linus-common`). Hier steht nur, was Linus-Mail dazugibt: die eigenen Einstellungen, wie
// `core/settings/describe.ts` sie beschreibt, das Übertragen auf einen anderen Computer und was
// es unter «Über» von sich sagt (`platform/about.ts`). Geladen wird diese Datei erst beim Öffnen
// der Einstellungen (`dialogs.tsx`); die Stile des Dialogs bringt das Startpaket mit. Derselbe
// Dialog steht im Tab «Einstellungen» (`src/settings`), den der Schraubenschlüssel der
// Add-on-Verwaltung öffnet; darum kennt er vom Editor nur, was `SettingsHost` nennt.
import { createContext } from 'preact'
import { useContext, useMemo, useRef, useState } from 'preact/hooks'
import { exportReport, importReport } from '../../core/mail-actions/transfer-report'
import { describeSettings, withSetting } from '../../core/settings/describe'
import { exportSettings, importSettings, type Settings } from '../../core/settings/settings'
import { LINUS_MAIL_ID, SETTINGS_GROUP } from '../../core/settings/siblings'
import {
  type ExtraSection,
  SettingsDialog as LinusSettings,
  type SiblingAccess,
} from '../../linus-common/SettingsDialog'
import type { AppServices } from '../app'
import { useDraggable } from './drag-dialog'

export type SettingsServices = Pick<
  AppServices,
  | 'siblingSettings'
  | 'quickActions'
  | 'quickActionsTransfer'
  | 'openLink'
  | 'loadPublishedChangelog'
>

/** Was der Dialog braucht: im Editor die App selbst, im Tab «Einstellungen» die Seite */
export interface SettingsHost {
  settings: Settings
  /** Die installierte Version laut Manifest */
  version: string
  changeSettings(patch: Partial<Settings>): void
  services: SettingsServices
}

interface SettingsDialogProps {
  app: SettingsHost
  onClose(): void
  /** Der Dialog ist der einzige Inhalt eines Tabs (`src/settings`) */
  asPage?: boolean
}

const Host = createContext<SettingsHost | null>(null)

function useHost(): SettingsHost {
  const app = useContext(Host)
  if (!app) throw new Error('Abschnitt ohne Einstellungen')
  return app
}

function saveAsFile(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'linus-editor-einstellungen.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Abschnitt «Übertragen»: Einstellungen als Datei oder Text auf einen anderen Computer bringen */
function TransferSection() {
  const app = useHost()
  const [status, setStatus] = useState('')
  const [pasted, setPasted] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const transfer = app.services.quickActionsTransfer

  const importText = async (text: string) => {
    setStatus('')
    const imported = importSettings(text)
    if (!imported) {
      setStatus('Das ist keine Einstellungs-Datei des Linus-Editors.')
      return
    }
    app.changeSettings(imported.settings)
    setPasted('')
    if (!transfer || imported.quickActions === undefined) {
      setStatus('Einstellungen übernommen.')
      return
    }
    setStatus(importReport(await transfer.importAll(imported.quickActions).catch(() => null)))
  }

  /** `done`: die Meldung, wenn nichts fehlt */
  const exportTo = async (write: (text: string) => void | Promise<void>, done: string) => {
    setStatus('')
    const exported = transfer
      ? await transfer.exportAll().catch(() => null)
      : { entries: undefined, leftOut: [] }
    await write(exportSettings(app.settings, exported?.entries))
    setStatus(exportReport(done, exported))
  }

  return (
    <div class="settings" data-section="transfer">
      <h2>Auf einen anderen Computer übertragen</h2>
      <p class="hint">
        Enthält alle Einstellungen, Farben und Hausstile, dazu die Quick Actions mit Name, Farbe,
        Zielordner und der Mail-Adresse des Kontos. Mails sind nicht dabei.
      </p>
      <div class="choices">
        <button type="button" onClick={() => exportTo(saveAsFile, '')}>
          Als Datei speichern
        </button>
        <button
          type="button"
          onClick={() =>
            exportTo(
              (text) => navigator.clipboard.writeText(text),
              'In die Zwischenablage kopiert.',
            )
          }
        >
          Kopieren
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          Datei laden …
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (event) => {
            const input = event.currentTarget
            const file = input.files?.[0]
            if (file) await importText(await file.text())
            input.value = ''
          }}
        />
      </div>
      <label class="row">
        Oder kopierten Text einfügen
        <input
          type="text"
          value={pasted}
          placeholder="{ &quot;schemaVersion&quot;: 1, … }"
          onInput={(event) => setPasted(event.currentTarget.value)}
        />
      </label>
      {pasted && (
        <button type="button" onClick={() => importText(pasted)}>
          Einstellungen übernehmen
        </button>
      )}
      {status && (
        <p class="hint" role="status">
          {status}
        </p>
      )}
    </div>
  )
}

// Nur was Linus-Mail allein hat; «Über» steht in jedem Linus-Add-in am Ende der Gruppe
const EXTRAS: ExtraSection[] = [
  { id: 'transfer', title: 'Übertragen', load: async () => ({ default: TransferSection }) },
]

export function SettingsDialog({ app, onClose, asPage = false }: SettingsDialogProps) {
  const service = app.services.siblingSettings
  const siblings = useMemo((): SiblingAccess => {
    // Eine Frage an alle beim Öffnen; ein Add-in, das fehlt, fällt still weg
    const all = service?.load().catch(() => []) ?? Promise.resolve([])
    return {
      settings: async (addonId) => (await all).find((group) => group.addonId === addonId) ?? null,
      setSetting: async (addonId, key, value) =>
        (await service?.set(addonId, key, value).catch(() => null)) ?? null,
      about: async (addonId) => (await service?.about?.(addonId).catch(() => null)) ?? null,
    }
  }, [service])
  // Erst beim Öffnen von «Über» geholt: Change-Log, Pakete und Lizenz gehören nicht in den Start
  const describeSelf = useMemo(
    () => async () => {
      const { describeAbout } = await import('../../platform/about')
      return describeAbout({
        version: app.version,
        loadPublished: () => app.services.loadPublishedChangelog(),
      })
    },
    [app],
  )

  return (
    <Host.Provider value={app}>
      <LinusSettings
        own={{
          id: LINUS_MAIL_ID,
          ...SETTINGS_GROUP,
          sections: describeSettings(app.settings),
          change: (key, value) => {
            const changed = withSetting(app.settings, key, value)
            const name = key as keyof Settings
            if (changed) app.changeSettings({ [name]: changed[name] })
          },
          extras: EXTRAS,
          ...(app.services.quickActions && { quickActions: app.services.quickActions }),
          about: describeSelf,
        }}
        siblings={siblings}
        openLink={(url) => app.services.openLink(url)}
        siblingHint={(_, name) =>
          `Diese Einstellungen gehören zum Add-in ${name} und gelten sofort.`
        }
        // Im eigenen Tab gibt es nichts, wovor sich der Dialog verschieben liesse
        {...(asPage ? { asPage } : { useFrame: useDraggable })}
        onClose={onClose}
      />
    </Host.Provider>
  )
}
