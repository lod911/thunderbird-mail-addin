import license from '../../../LICENSE?raw'
import notice from '../../../NOTICE?raw'
import type { App } from '../app'
import { WebLink } from './WebLink'

const REPOSITORY = 'https://github.com/lod911/thunderbird-mail-addin'

/** Lasche «Über»: Urhebervermerk und Lizenz. NOTICE verlangt den Vermerk in der Oberfläche. */
export default function AboutTab({ app }: { app: App }) {
  return (
    <>
      <h2>Linus-Mail mit Linus-Editor</h2>
      <p class="version">Version {app.version}</p>
      <p class="copyright">
        Copyright (C) 2026 Li.O.
        <br />
        <WebLink app={app} url={REPOSITORY}>
          {REPOSITORY}
        </WebLink>
      </p>
      <p>
        Linus-Mail ist freie Software unter der GNU General Public License, Version 3 oder später.
        Du darfst es nutzen, weitergeben und ändern, solange dieser Vermerk erhalten bleibt und
        alles, was darauf aufbaut, unter derselben Lizenz steht. Es gibt keine Gewährleistung.
      </p>
      <details>
        <summary>Vermerk und Zusatz zur Namensnennung (NOTICE)</summary>
        <pre class="legal-text">{notice}</pre>
      </details>
      <details>
        <summary>Lizenztext (LICENSE)</summary>
        <pre class="legal-text">{license}</pre>
      </details>
    </>
  )
}
