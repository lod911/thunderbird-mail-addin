import libraries from 'virtual:libraries'
import type { App } from '../app'
import { WebLink } from './WebLink'

type Library = (typeof libraries.bundled)[number]

/** Lasche «3rd-Party Libraries»: verwendete Pakete mit npm-Seite und Quellcode. */
export default function LibrariesTab({ app }: { app: App }) {
  return (
    <>
      <h2>Im Add-in enthalten</h2>
      <LibraryTable app={app} list={libraries.bundled} />
      <p class="hint">
        pdfjs-dist bringt selbst noch mit: die Symbolschriften von Foxit und den JBIG2-Entpacker aus
        PDFium sowie OpenJPEG. Diese Teile haben keine eigene npm-Seite.
      </p>
      <h2>Nur für Entwicklung und Tests</h2>
      <p class="hint">Damit wird das Add-in gebaut und geprüft. Es enthält nichts davon.</p>
      <LibraryTable app={app} list={libraries.tools} />
    </>
  )
}

function LibraryTable({ app, list }: { app: App; list: readonly Library[] }) {
  return (
    <table class="libraries">
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Version</th>
          <th scope="col">Lizenz</th>
          <th scope="col">Links</th>
        </tr>
      </thead>
      <tbody>
        {list.map(({ name, version, license, npmUrl, sourceUrl }) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{version}</td>
            <td>{license}</td>
            <td>
              <WebLink app={app} url={npmUrl} label={`npm-Seite von ${name}`}>
                npm
              </WebLink>
              {sourceUrl && (
                <WebLink app={app} url={sourceUrl} label={`Quellcode von ${name}`}>
                  Quellcode
                </WebLink>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
