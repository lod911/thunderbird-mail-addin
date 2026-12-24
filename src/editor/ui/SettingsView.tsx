import { useRef, useState } from 'preact/hooks'
import {
  exportSettings,
  importSettings,
  type SendCheckMode,
  type Settings,
  type WorkMode,
} from '../../core/settings/settings'
import { FONT_SIZES, FONTS } from '../../editor-module/format/styles'

/** Ausschnitt aus der Steuerung, den auch die Einstellungsseite liefern kann. */
export interface SettingsHost {
  settings: Settings
  readonly version: string
  changeSettings(patch: Partial<Settings>): void
}

const WORK_MODE_HINTS: Record<WorkMode, string> = {
  editorOnly:
    'Jede neue Mail, Antwort und jeder Entwurf öffnet sich direkt im Editor, und du sendest von dort. Nur-Text-Mails bleiben bei Thunderbird. Ausnahmsweise im Thunderbird-Fenster schreiben: im Editor über «Optionen → Im Thunderbird-Fenster weiterschreiben», oder im Hauptfenster über «Extras → Im Thunderbird-Fenster schreiben».',
  sideBySide:
    'Das Thunderbird-Fenster bleibt sichtbar. Du öffnest den Editor von dort, wählst «Übernehmen» und sendest im Thunderbird-Fenster.',
}

export function SettingsView({ app }: { app: SettingsHost }) {
  const { settings } = app
  const [status, setStatus] = useState('')
  const [pasted, setPasted] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<Settings>) => app.changeSettings(patch)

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
      <h2>Arbeitsweise</h2>
      <label class="row">
        Mails schreiben
        <select
          value={settings.workMode}
          onChange={(event) => set({ workMode: event.currentTarget.value as WorkMode })}
        >
          <option value="editorOnly">Nur Editor</option>
          <option value="sideBySide">Editor und Thunderbird-Fenster</option>
        </select>
      </label>
      <p class="hint">
        {WORK_MODE_HINTS[settings.workMode]} Eine Änderung gilt ab der nächsten Mail.
      </p>
      {settings.workMode === 'editorOnly' && (
        <label class="check">
          <input
            type="checkbox"
            class="hide-originals"
            checked={settings.hideOriginalButtons}
            onChange={(event) => set({ hideOriginalButtons: event.currentTarget.checked })}
          />
          Thunderbirds eigene Knöpfe «Neue Nachricht», «Antworten» und «Weiterleiten» ausblenden
        </label>
      )}

      <h2>Text</h2>
      <label class="row">
        Schriftart
        <select
          value={settings.font}
          onChange={(event) => set({ font: event.currentTarget.value })}
        >
          {FONTS.map(({ name, safe }) => (
            <option key={name} value={name}>
              {safe ? name : `${name} (mit Ersatzschrift)`}
            </option>
          ))}
        </select>
      </label>
      <label class="row">
        Schriftgrösse
        <select
          value={settings.fontSize}
          onChange={(event) => set({ fontSize: event.currentTarget.value })}
        >
          {FONT_SIZES.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </label>
      <label class="row">
        Abstand nach einem Absatz
        <select
          value={String(settings.paragraphSpacing)}
          onChange={(event) => set({ paragraphSpacing: Number(event.currentTarget.value) })}
        >
          <option value="0">Keiner (wie Outlook)</option>
          <option value="4">Klein</option>
          <option value="8">Normal</option>
          <option value="14">Gross</option>
        </select>
      </label>

      <h2>Antworten und Senden</h2>
      <label class="check">
        <input
          type="checkbox"
          checked={settings.replyHeader}
          onChange={(event) => set({ replyHeader: event.currentTarget.checked })}
        />
        Antwortkopf wie in Outlook (Von, Gesendet, An, Betreff)
      </label>
      <label class="row">
        Prüfung beim Senden
        <select
          value={settings.sendCheck}
          onChange={(event) => set({ sendCheck: event.currentTarget.value as SendCheckMode })}
        >
          <option value="errors">Nur bei schweren Problemen anhalten</option>
          <option value="all">Auch bei Hinweisen anhalten</option>
          <option value="off">Aus</option>
        </select>
      </label>

      <h2>Bilder und Sicherung</h2>
      <label class="row">
        Bilder verkleinern auf höchstens
        <select
          value={String(settings.imageMaxWidth)}
          onChange={(event) => set({ imageMaxWidth: Number(event.currentTarget.value) })}
        >
          <option value="800">800 Pixel</option>
          <option value="1200">1200 Pixel</option>
          <option value="1600">1600 Pixel</option>
          <option value="0">Nie verkleinern</option>
        </select>
      </label>
      <label class="row">
        Gesicherte Texte aufbewahren
        <select
          value={String(settings.snapshotDays)}
          onChange={(event) => set({ snapshotDays: Number(event.currentTarget.value) })}
        >
          <option value="3">3 Tage</option>
          <option value="14">14 Tage</option>
          <option value="60">60 Tage</option>
        </select>
      </label>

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
