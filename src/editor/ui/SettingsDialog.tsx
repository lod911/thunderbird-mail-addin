// Der Dialog «Einstellungen» ist der gemeinsame Baustein aller Linus-Add-ins
// (`src/linus-common`). Hier steht nur, was Linus-Mail dazugibt: die eigenen Einstellungen, wie
// `core/settings/describe.ts` sie beschreibt, das Übertragen auf einen anderen Computer und die
// Abschnitte «Change-Log», «3rd-Party Libraries» und «Über». Geladen wird diese Datei erst beim
// Öffnen der Einstellungen (`dialogs.tsx`); die Stile des Dialogs bringt das Startpaket mit.
import type { ComponentType } from 'preact'
import { createContext } from 'preact'
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { describeSettings, withSetting } from '../../core/settings/describe'
import { exportSettings, importSettings, type Settings } from '../../core/settings/settings'
import { LINUS_MAIL_ID } from '../../core/settings/siblings'
import {
  type ExtraSection,
  SettingsDialog as LinusSettings,
  type SiblingAccess,
} from '../../linus-common/SettingsDialog'
import type { App } from '../app'
import { useDraggable } from './drag-dialog'

const Host = createContext<App | null>(null)

function useHost(): App {
  const app = useContext(Host)
  if (!app) throw new Error('Abschnitt ohne Editor')
  return app
}

/** Abschnitt «Übertragen»: Einstellungen als Datei oder Text auf einen anderen Computer bringen */
function TransferSection() {
  const app = useHost()
  const [status, setStatus] = useState('')
  const [pasted, setPasted] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const importText = (text: string) => {
    const imported = importSettings(text)
    if (!imported) {
      setStatus('Das ist keine Einstellungs-Datei des Linus-Editors.')
      return
    }
    app.changeSettings(imported)
    setPasted('')
    setStatus('Einstellungen übernommen.')
  }

  return (
    <div class="settings" data-section="transfer">
      <h2>Auf einen anderen Computer übertragen</h2>
      <p class="hint">
        Enthält alle Einstellungen, Farben und Hausstile – keine Mails und keine Adressen.
      </p>
      <div class="choices">
        <button
          type="button"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([exportSettings(app.settings)], { type: 'application/json' }),
            )
            const link = document.createElement('a')
            link.href = url
            link.download = 'linus-editor-einstellungen.json'
            link.click()
            setTimeout(() => URL.revokeObjectURL(url), 60_000)
          }}
        >
          Als Datei speichern
        </button>
        <button
          type="button"
          onClick={() =>
            navigator.clipboard
              .writeText(exportSettings(app.settings))
              .then(() => setStatus('In die Zwischenablage kopiert.'))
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
            if (file) importText(await file.text())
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

/** Die Laschen aus `editor/about` brauchen den Editor; erst beim Öffnen geladen */
const about =
  (load: () => Promise<{ default: ComponentType<{ app: App }> }>): ExtraSection['load'] =>
  async () => {
    const { default: View } = await load()
    function AboutSection() {
      const app = useHost()
      return (
        <div class="about">
          <View app={app} />
        </div>
      )
    }
    return { default: AboutSection }
  }

// Wie in Linus-Kalender und Linus-Suche: dieselben drei Abschnitte am Ende, davor das Eigene
const EXTRAS: ExtraSection[] = [
  { id: 'transfer', title: 'Übertragen', load: async () => ({ default: TransferSection }) },
  { id: 'changelog', title: 'Change-Log', load: about(() => import('../about/ChangelogTab')) },
  {
    id: 'libraries',
    title: '3rd-Party Libraries',
    load: about(() => import('../about/LibrariesTab')),
  },
  { id: 'about', title: 'Über', load: about(() => import('../about/AboutTab')) },
]

export function SettingsDialog({ app }: { app: App }) {
  const service = app.services.siblingSettings
  const siblings = useMemo((): SiblingAccess => {
    // Eine Frage an alle beim Öffnen; ein Add-in, das fehlt, fällt still weg
    const all = service?.load().catch(() => []) ?? Promise.resolve([])
    return {
      settings: async (addonId) => (await all).find((group) => group.addonId === addonId) ?? null,
      setSetting: async (addonId, key, value) =>
        (await service?.set(addonId, key, value).catch(() => null)) ?? null,
    }
  }, [service])

  // Wie bei jedem Dialog des Editors: Danach steht der Cursor wieder im Text
  useEffect(() => () => void requestAnimationFrame(() => app.editor?.focus()), [app])

  return (
    <Host.Provider value={app}>
      <LinusSettings
        own={{
          id: LINUS_MAIL_ID,
          name: 'Linus-Editor',
          sections: describeSettings(app.settings),
          change: (key, value) => {
            const changed = withSetting(app.settings, key, value)
            const name = key as keyof Settings
            if (changed) app.changeSettings({ [name]: changed[name] })
          },
          extras: EXTRAS,
        }}
        siblings={siblings}
        siblingHint={(_, name) =>
          `Diese Einstellungen gehören zum Add-in ${name} und gelten sofort.`
        }
        useFrame={useDraggable}
        onClose={() => {
          app.endPreview()
          app.update({ dialog: null })
        }}
      />
    </Host.Provider>
  )
}
