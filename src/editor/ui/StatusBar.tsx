import { useEffect, useState } from 'preact/hooks'
import { type CheckFinding, checkMailHtml, lightOf } from '../../core/content/send-check'
import { selectionStats } from '../../editor-module/table/calculate'
import { cellText } from '../../editor-module/table/grid'
import type { App } from '../app'
import { MenuItem, Popover, tooltipOf } from './controls'

const CHECK_PAUSE_MS = 600

const LIGHT_TEXT = {
  green: 'Alles in Ordnung',
  yellow: 'Hinweise',
  red: 'Probleme',
}

/** Prüft den Text laufend, aber erst, wenn kurz nichts mehr geändert wird. */
function useFindings(app: App): CheckFinding[] {
  const [findings, setFindings] = useState<CheckFinding[]>([])
  useEffect(() => {
    let timer = 0
    let checked: string | null = null
    const check = () => {
      const html = app.editor?.area.html ?? ''
      if (html === checked) return
      checked = html
      setFindings(checkMailHtml(new DOMParser().parseFromString(html, 'text/html')))
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = window.setTimeout(check, CHECK_PAUSE_MS)
    }
    schedule()
    const unsubscribe = app.subscribe(schedule)
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [app])
  return findings
}

/** Fussleiste: Live-Statistik, Ampel, Meldungen und «Übernehmen». */
export function StatusBar({ app }: { app: App }) {
  const findings = useFindings(app)
  const { view, editor, snapshots } = app
  const cells = editor?.cells ?? []
  const stats = cells.length > 1 ? selectionStats(cells.map((cell) => cellText(cell))) : null
  const light = lightOf(findings)

  useEffect(() => {
    if (!view.message || view.message.isError) return
    const timer = setTimeout(() => app.update({ message: null }), 5000)
    return () => clearTimeout(timer)
  }, [app, view.message])

  return (
    <footer class="status-bar">
      <button
        type="button"
        class={`light ${light}`}
        title={findings.map(({ text }) => text).join('\n') || 'Keine Probleme gefunden'}
        onClick={() => {
          if (!view.preview) app.run('view.preview')
        }}
      >
        <i />
        {LIGHT_TEXT[light]}
        {findings.length > 0 && ` (${findings.length})`}
      </button>
      {snapshots.length > 0 && (
        <button type="button" class="recovery-hint" onClick={() => app.run('view.recovery')}>
          {snapshots.length === 1 ? '1 gesicherter Text' : `${snapshots.length} gesicherte Texte`}
        </button>
      )}
      {stats && (
        <span class="stats">
          Anzahl: {stats.count}
          {stats.numbers > 0 && (
            <>
              {' · '}Summe: <b>{stats.sum}</b> · Ø {stats.average} · Min {stats.min} · Max{' '}
              {stats.max}
            </>
          )}
        </span>
      )}
      {view.pen && (
        <span class="mode-hint">
          {view.pen.tool === 'draw' ? 'Linien zeichnen' : 'Linien radieren'}: über die Kanten der
          Tabelle fahren, Esc beendet
        </span>
      )}
      {view.painter && (
        <span class="mode-hint">
          Format-Pinsel: Ziel markieren{view.painter.locked ? ' (mehrfach)' : ''}, Esc beendet
        </span>
      )}
      {/* Fehler liest ein Bildschirmleser sofort vor */}
      <span
        class={view.message?.isError ? 'message error' : 'message'}
        role={view.message?.isError ? 'alert' : 'status'}
      >
        {view.message?.text}
      </span>
      {app.draft && (
        <span class="draft-saved" role="status">
          Entwurf gespeichert um {formatTime(app.draft.savedAt)}
        </span>
      )}
      {/* Beim Senden hält der Knopf nichts auf, siehe `requestClose` */}
      <button type="button" class="cancel" onClick={() => app.requestClose()}>
        {app.purpose === 'send' && view.busy ? 'In Thunderbird zeigen' : 'Abbrechen'}
      </button>
      {app.purpose === 'send' ? (
        <SendButtons app={app} />
      ) : (
        <button
          type="button"
          class="apply"
          disabled={view.busy || !app.session}
          title="Text übernehmen und Editor schliessen (Ctrl+S)"
          onClick={() => void app.apply()}
        >
          {app.purpose === 'signature' ? 'Signatur speichern' : 'Übernehmen'}
        </button>
      )}
    </footer>
  )
}

const formatTime = (date: Date) =>
  date.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })

/** Wie im Verfassen-Fenster: «Entwurf», «Senden» und dahinter «Später senden». */
function SendButtons({ app }: { app: App }) {
  const { busy } = app.view
  return (
    <>
      <button
        type="button"
        class="draft"
        disabled={busy}
        title={tooltipOf(app, 'file.saveDraft')}
        onClick={() => void app.saveDraft()}
      >
        Entwurf
      </button>
      <div class="send-group">
        <button
          type="button"
          class="send"
          disabled={busy}
          title={tooltipOf(app, 'file.send')}
          onClick={() => void app.apply()}
        >
          {busy ? 'Wird gesendet …' : 'Senden'}
        </button>
        <Popover app={app} id="send" title="Weitere Arten zu senden" disabled={busy}>
          {() => <MenuItem app={app} id="file.sendLater" />}
        </Popover>
      </div>
    </>
  )
}
