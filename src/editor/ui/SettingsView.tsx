import { Fragment } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { describeSettings, withSetting } from '../../core/settings/describe'
import { exportSettings, importSettings, type Settings } from '../../core/settings/settings'

/** Ausschnitt aus der Steuerung, den auch die Einstellungsseite liefern kann. */
export interface SettingsHost {
  settings: Settings
  readonly version: string
  changeSettings(patch: Partial<Settings>): void
}

export function SettingsView({ app }: { app: SettingsHost }) {
  const { settings } = app
  const [status, setStatus] = useState('')
  const [pasted, setPasted] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<Settings>) => app.changeSettings(patch)
  /** Die Felder kommen aus der Beschreibung; sie prüft auch, was zur Wahl steht */
  const change = (key: keyof Settings, value: string | boolean) => {
    const changed = withSetting(settings, key, value)
    if (changed) set({ [key]: changed[key] })
  }

  const importText = (text: string) => {
    const imported = importSettings(text)
    if (!imported) {
      setStatus('Das ist keine Einstellungs-Datei des Linus-Editors.')
      return
    }
    set(imported)
    setPasted('')
    setStatus('Einstellungen übernommen.')
  }

  return (
    <div class="settings">
      {describeSettings(settings).map((section) => (
        <Fragment key={section.id}>
          <h2>{section.title}</h2>
          {section.fields.map((field) => (
            <Fragment key={field.key}>
              {field.kind === 'check' ? (
                <label class="check">
                  <input
                    type="checkbox"
                    // Die Tests und die Prüfliste finden den Haken unter diesem Namen
                    class={field.key === 'hideOriginalButtons' ? 'hide-originals' : undefined}
                    checked={field.value === true}
                    onChange={(event) => change(field.key, event.currentTarget.checked)}
                  />
                  {field.label}
                </label>
              ) : (
                <label class="row">
                  {field.label}
                  <select
                    value={String(field.value)}
                    onChange={(event) => change(field.key, event.currentTarget.value)}
                  >
                    {field.options?.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {field.hint && <p class="hint">{field.hint}</p>}
            </Fragment>
          ))}
        </Fragment>
      ))}

      <h2>Auf einen anderen Computer übertragen</h2>
      <p class="hint">
        Enthält alle Einstellungen, Farben und Hausstile – keine Mails und keine Adressen.
      </p>
      <div class="choices">
        <button
          type="button"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([exportSettings(settings)], { type: 'application/json' }),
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
              .writeText(exportSettings(settings))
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
      <p class="hint version">Version {app.version}</p>
    </div>
  )
}
