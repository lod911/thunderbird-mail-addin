import { useEffect, useState } from 'preact/hooks'
import installedChangelog from '../../changelog.json'
import {
  type ChangelogEntry,
  entriesAfter,
  entriesUpTo,
  parseChangelog,
} from '../../core/changelog/changelog'
import type { App } from '../app'

type Check = 'running' | 'failed' | { newer: ChangelogEntry[] }

/** Lasche «Change-Log»: Neuerungen bis zur installierten Version, darüber eine neuere. */
export default function ChangelogTab({ app }: { app: App }) {
  const [check, setCheck] = useState<Check>('running')
  useEffect(() => {
    let isCurrent = true
    app.services
      .loadPublishedChangelog()
      .then((published) => entriesAfter(parseChangelog(published), app.version))
      .then(
        (newer) => isCurrent && setCheck({ newer }),
        (error: unknown) => {
          console.warn('[Mail-Editor] Neue Version nicht geprüft', error)
          if (isCurrent) setCheck('failed')
        },
      )
    return () => {
      isCurrent = false
    }
  }, [app])

  return (
    <>
      <div role="status">
        <UpdateNote check={check} />
      </div>
      <h2>Installiert: Version {app.version}</h2>
      <Entries entries={entriesUpTo(parseChangelog(installedChangelog), app.version)} />
    </>
  )
}

function UpdateNote({ check }: { check: Check }) {
  if (check === 'running') return <p class="hint">Sucht nach einer neueren Version …</p>
  if (check === 'failed') {
    return (
      <p class="hint">
        Ob es eine neuere Version gibt, liess sich nicht feststellen. Vielleicht fehlt die
        Verbindung zum Internet.
      </p>
    )
  }
  const [latest] = check.newer
  if (!latest) return <p class="hint">Du hast die neueste Version.</p>
  return (
    <section class="update-note">
      <h2>Version {latest.version} steht bereit</h2>
      <p>
        Thunderbird holt sie von selbst. Sofort geht es im Hauptfenster über ≡ → Add-ons und Themes
        → ⚙ → Nach Updates suchen. Das kommt dazu:
      </p>
      <Entries entries={check.newer} />
    </section>
  )
}

function Entries({ entries }: { entries: readonly ChangelogEntry[] }) {
  return entries.map(({ version, date, changes }) => (
    <section key={version} class="changelog-entry">
      <h3>
        {version} <time dateTime={date}>{date.split('-').reverse().join('.')}</time>
      </h3>
      <ul>
        {changes.map((change) => (
          <li key={change}>{change}</li>
        ))}
      </ul>
    </section>
  ))
}
