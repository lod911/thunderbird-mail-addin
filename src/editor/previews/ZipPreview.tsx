import { isProgram } from '../../core/attachments/preview-kind'
import { listZip, type ZipListing } from '../../core/attachments/zip'
import { formatBytes } from '../../core/content/send-check'
import { Loaded } from './Loaded'
import type { PreviewProps } from './viewers'

/** Inhaltsverzeichnis eines ZIP; entpackt wird nichts. */
export default function ZipPreview({ file }: PreviewProps) {
  return (
    <Loaded
      file={file}
      load={listZip}
      empty="Diese ZIP-Datei ist beschädigt oder unvollständig; ihr Inhalt lässt sich nicht lesen."
    >
      {(listing) => <Listing {...listing} />}
    </Loaded>
  )
}

function Listing({ entries, count }: ZipListing) {
  const files = entries.filter(({ isFolder }) => !isFolder)
  const total = files.reduce((sum, { size }) => sum + size, 0)
  return (
    <>
      <div class="preview-tools">
        <span>
          {files.length} {files.length === 1 ? 'Datei' : 'Dateien'}
          {files.length > 0 && `, entpackt ${formatBytes(total)}`}
        </span>
        {files.some(({ isEncrypted }) => isEncrypted) && (
          <span class="preview-info">Mit Passwort geschützt</span>
        )}
      </div>
      {count > entries.length && (
        <p class="preview-warning">
          Gekürzt: Hier stehen {entries.length} von {count} Einträgen.
        </p>
      )}
      <div class="preview-scroll">
        {files.length === 0 && <p class="preview-note">Diese ZIP-Datei ist leer.</p>}
        <table class="zip-table">
          <tbody>
            {files.map(({ name, size }, index) => {
              const cut = name.search(/[^/\\]*$/)
              return (
                <tr key={index}>
                  <td>
                    <span class="preview-muted">{name.slice(0, cut)}</span>
                    {name.slice(cut)}
                    {isProgram(name) && <span class="preview-danger">Programm</span>}
                  </td>
                  <td class="number">{formatBytes(size)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
