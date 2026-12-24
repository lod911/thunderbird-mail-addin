import { useEffect, useState } from 'preact/hooks'
import { isProgram, previewKind } from '../../core/attachments/preview-kind'
import { formatBytes } from '../../core/content/send-check'
import type { App } from '../app'
import type { AttachmentEntry } from '../attachment-state'
import { openAttachment, saveAttachment } from '../open-attachment'
import { loadViewer, type Viewer } from '../previews/viewers'
import { AdjustPane } from './AdjustPane'
import { Icon } from './Icon'
import { PaneFrame } from './PaneFrame'

/** Vorschaubereich rechts neben der Mail (S8.1); ohne Inhalt nicht da. */
export function SidePane({ app }: { app: App }) {
  const { side } = app.view
  usePdfWarmUp(app)
  // Gelöscht oder in der HTML-Ansicht ersetzt: Übernehmen träfe kein Bild mehr
  const isImageGone = side?.kind === 'adjust' && !side.image.isConnected
  useEffect(() => {
    if (isImageGone) app.update({ side: null })
  }, [app, isImageGone])
  if (!side || isImageGone) return null
  if (side.kind === 'adjust') {
    return <AdjustPane key={imageKey(side.image)} app={app} image={side.image} />
  }
  const entry = app.attachments?.entries.find(({ key }) => key === side.key)
  // Entfernt: Der Bereich schliesst sich mit
  return entry ? <AttachmentPane app={app} entry={entry} /> : null
}

/**
 * Der PDF-Betrachter ist gross. Hängt ein PDF an der Mail, lädt er im Hintergrund, sobald der
 * Editor steht und nichts zu tun hat; sonst erst beim ersten Gebrauch.
 */
function usePdfWarmUp(app: App) {
  const hasPdf = app.attachments?.entries.some(({ name }) => previewKind(name, '') === 'pdf')
  useEffect(() => {
    if (!hasPdf) return
    const idle = requestIdleCallback(() => {
      loadViewer('pdf').catch((error: unknown) => {
        console.error('[Mail-Editor] PDF-Betrachter nicht vorgeladen', error)
      })
    })
    return () => cancelIdleCallback(idle)
  }, [hasPdf])
}

const imageKeys = new WeakMap<HTMLImageElement, number>()
let imageCount = 0

/** Ein anderes Bild fängt mit seinen eigenen Reglern an. */
function imageKey(image: HTMLImageElement): number {
  const key = imageKeys.get(image) ?? ++imageCount
  imageKeys.set(image, key)
  return key
}

function AttachmentPane({ app, entry }: { app: App; entry: AttachmentEntry }) {
  const { key, name, size } = entry
  const isBlocked = isProgram(name)
  const close = () => {
    const opener = document.querySelector<HTMLElement>('.attachment-open[aria-pressed="true"]')
    app.update({ side: null })
    opener?.focus()
  }
  return (
    <PaneFrame
      app={app}
      label={`Vorschau: ${name}`}
      title={name}
      detail={size === null ? null : formatBytes(size)}
      onClose={close}
      actions={
        !isBlocked && (
          <>
            <button
              type="button"
              class="tool open-external"
              title="Im Programm öffnen, das Windows dafür vorsieht (Doppelklick auf den Anhang)"
              onClick={() => void openAttachment(app, key)}
            >
              Öffnen
            </button>
            {app.services.saveAttachment && (
              <button
                type="button"
                class="tool save-attachment"
                title="Kopie speichern"
                aria-label="Kopie speichern"
                onClick={() => void saveAttachment(app, key)}
              >
                <Icon name="save" />
              </button>
            )}
          </>
        )
      }
    >
      {isBlocked ? (
        <p class="preview-note">
          Das ist ein Programm oder Skript. Zur Sicherheit zeigt und öffnet der Editor es nicht.
        </p>
      ) : (
        <AttachmentPreview key={key} app={app} entry={entry} />
      )}
    </PaneFrame>
  )
}

type Loaded =
  | { state: 'loading' }
  | { state: 'none' }
  | { state: 'unreadable' }
  | { state: 'failed' }
  | { state: 'ready'; file: File; Viewer: Viewer }

const NOTES = {
  loading: 'Wird geladen …',
  none: 'Für diese Art von Datei gibt es keine Vorschau. Ein Doppelklick auf den Anhang öffnet sie im passenden Programm.',
  unreadable: 'Dieser Anhang lässt sich nicht lesen.',
  failed: 'Die Vorschau liess sich nicht laden.',
}

function AttachmentPreview({ app, entry: { key, name } }: { app: App; entry: AttachmentEntry }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })

  useEffect(() => {
    let isCurrent = true
    const show = (next: Loaded) => {
      if (isCurrent) setLoaded(next)
    }
    const load = async (): Promise<Loaded> => {
      // Beides zugleich: Der Betrachter kann da sein, bis der Inhalt gelesen ist
      const early = previewKind(name, '')
      const viewer = early && loadViewer(early)
      const file = (await app.attachments?.fileOf(key)) ?? null
      if (!file) return { state: 'unreadable' }
      const kind = previewKind(name, file.type)
      const Viewer = await (viewer ?? (kind && loadViewer(kind)))
      return Viewer ? { state: 'ready', file, Viewer } : { state: 'none' }
    }
    load().then(show, (error: unknown) => {
      console.error('[Mail-Editor] Vorschau nicht geladen', error)
      show({ state: 'failed' })
    })
    return () => {
      isCurrent = false
    }
  }, [app, key, name])

  if (loaded.state !== 'ready') {
    return (
      <p class="preview-note" role="status">
        {NOTES[loaded.state]}
      </p>
    )
  }
  return (
    <div class="preview-body">
      <loaded.Viewer app={app} file={loaded.file} name={name} />
    </div>
  )
}
