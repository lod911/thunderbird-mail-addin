import { useMemo, useRef, useState } from 'preact/hooks'
import { checkMailHtml } from '../../core/content/send-check'
import { CLIENTS, clientById, SCREENS, type ScreenId } from '../../core/preview/clients'
import { simulateClient } from '../../core/preview/simulate'
import type { App } from '../app'
import { Icon } from './Icon'

/** Empfänger-Brille: so sieht die Mail in anderen Programmen ungefähr aus. */
export function PreviewPanel({ app }: { app: App }) {
  const [clientId, setClientId] = useState('gmail')
  const [screenId, setScreenId] = useState<ScreenId>('desktop')
  const [dark, setDark] = useState(false)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const mail = app.mailHtml()
  const client = clientById(clientId)
  const screen = SCREENS.find(({ id }) => id === screenId) ?? SCREENS[2]
  const { html, notes } = useMemo(() => simulateClient(mail, client, dark), [mail, client, dark])
  const findings = useMemo(
    () => checkMailHtml(new DOMParser().parseFromString(mail, 'text/html')),
    [mail],
  )

  return (
    <section class="preview-panel" aria-label="Empfänger-Brille">
      <div class="toolbar">
        <div class="group">
          <select
            value={clientId}
            aria-label="Mail-Programm des Empfängers"
            onChange={(event) => setClientId(event.currentTarget.value)}
          >
            {CLIENTS.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div class="group">
          {SCREENS.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              class={id === screenId ? 'tool active' : 'tool'}
              data-screen={id}
              onClick={() => setScreenId(id)}
            >
              {name}
            </button>
          ))}
        </div>
        <div class="group">
          <button
            type="button"
            class={dark ? 'tool active' : 'tool'}
            aria-pressed={dark}
            onClick={() => setDark(!dark)}
          >
            Dunkel
          </button>
        </div>
        <div class="group end">
          <button
            type="button"
            class="tool"
            title="Brille schliessen"
            aria-label="Brille schliessen"
            onClick={() => app.run('view.preview')}
          >
            <Icon name="close" />
          </button>
        </div>
      </div>
      <div class="screen-host">
        <iframe
          ref={frameRef}
          title={`Annäherung: ${client.name}`}
          class="screen"
          style={{ width: `${screen.width}px` }}
          sandbox=""
          srcdoc={html}
        />
      </div>
      <div class="preview-notes">
        <p class="hint">
          Annäherung nach festen Regeln, kein echtes {client.name}. Im Zweifel hilft eine Testmail.
        </p>
        <ul>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
          {findings.map(({ severity, text }) => (
            <li key={text} class={severity}>
              {text}
            </li>
          ))}
        </ul>
        {notes.length + findings.length === 0 && <p>Alles kommt an wie hier gezeigt.</p>}
      </div>
    </section>
  )
}
