import type { TargetedKeyboardEvent } from 'preact'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { formatBytes } from '../../core/content/send-check'
import type { App } from '../app'
import { attachFiles, type FileDrag, watchFileDrag } from '../attach-files'
import type { AttachmentEntry } from '../attachment-state'
import { openAttachment } from '../open-attachment'
import { Icon } from './Icon'
import './attachment-bar.css'

const STATUS_TEXT: Record<AttachmentEntry['status'], string | null> = {
  attached: null,
  adding: 'wird angehängt …',
  failed: 'nicht angehängt',
}

/** Knopf im Kopfbereich; der Befehl «Anhang hinzufügen» öffnet dieselbe Dateiauswahl. */
export function AttachButton({ app }: { app: App }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        class="attach-button"
        title="Dateien anhängen, oder hierher ziehen"
        onClick={() => inputRef.current?.click()}
      >
        <Icon name="attachment" />
        Anhang
      </button>
      <input
        ref={inputRef}
        class="attachment-file"
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const input = event.currentTarget
          attachFiles(app, [...(input.files ?? [])])
          input.value = ''
        }}
      />
    </>
  )
}

/** Zeile mit den Anhängen; ohne Anhänge leer. Zeigt beim Ziehen, wo man ablegen kann. */
export function AttachmentBar({ app }: { app: App }) {
  const id = useId()
  const [drag, setDrag] = useState<FileDrag>(null)
  useEffect(() => watchFileDrag(app, setDrag), [app])
  const entries = app.attachments?.entries ?? []
  const canDrop = drag !== null && !app.view.busy && !app.view.dialog

  return (
    <>
      {entries.length > 0 && (
        <div class="mail-header-row">
          <span id={id} class="attachments-label">
            Anhänge
          </span>
          <AttachmentList
            labelId={id}
            entries={entries}
            shown={app.view.side?.kind === 'attachment' ? app.view.side.key : null}
            onShow={(key) =>
              app.update({ side: key === null ? null : { kind: 'attachment', key } })
            }
            onOpen={(key) => void openAttachment(app, key)}
            onRemove={(key) => app.attachments?.remove(key)}
          />
        </div>
      )}
      {canDrop && (
        <div class={drag === 'header' ? 'attachment-drop over' : 'attachment-drop'}>
          <Icon name="attachment" />
          {drag === 'header' ? 'Loslassen, um anzuhängen' : 'Hier ablegen, um anzuhängen'}
        </div>
      )}
    </>
  )
}

interface AttachmentListProps {
  labelId: string
  entries: readonly AttachmentEntry[]
  /** Anhang im Vorschaubereich */
  shown: string | null
  /** null schliesst den Vorschaubereich */
  onShow(key: string | null): void
  onOpen(key: string): void
  onRemove(key: string): void
}

function AttachmentList({
  labelId,
  entries,
  shown,
  onShow,
  onOpen,
  onRemove,
}: AttachmentListProps) {
  const listRef = useRef<HTMLUListElement>(null)
  // Ein Tabstopp für alle, wie bei den Empfängern; dazwischen gehen die Pfeiltasten
  const [stop, setStop] = useState(0)
  const isRemoving = useRef(false)
  const current = Math.min(stop, entries.length - 1)

  const focusEntry = (index: number) => {
    const next = Math.max(0, Math.min(index, entries.length - 1))
    setStop(next)
    listRef.current?.querySelectorAll<HTMLButtonElement>('.attachment-open')[next]?.focus()
  }
  // Mit dem entfernten Knopf fiele der Fokus ins Leere, und die nächste Taste ginge an niemanden.
  // Erst wenn der Eintrag wirklich weg ist, darum die Abhängigkeit.
  useLayoutEffect(() => {
    if (isRemoving.current) focusEntry(current)
    isRemoving.current = false
  }, [entries.length])
  const remove = (key: string) => {
    isRemoving.current = true
    if (entries.length === 1) document.querySelector<HTMLElement>('.attach-button')?.focus()
    onRemove(key)
  }
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLUListElement>) => {
    const target = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      Home: 0,
      End: entries.length - 1,
    }[event.key]
    const entry = entries[current]
    if (target !== undefined) {
      focusEntry(target)
      // Ist der Vorschaubereich offen, blättert man mit den Pfeiltasten durch die Anhänge
      const next = entries[target]
      if (shown !== null && next) onShow(next.key)
    } else if (event.key === 'Escape' && shown !== null) {
      // Sonst gälte Esc auch noch als «Abbrechen»
      event.preventDefault()
      onShow(null)
    } else if (event.key === 'Delete' && entry) remove(entry.key)
    else if (event.key === 'Enter' && entry) onOpen(entry.key)
    else return
    event.preventDefault()
  }

  return (
    <ul ref={listRef} class="attachments" aria-labelledby={labelId} onKeyDown={onKeyDown}>
      {entries.map(({ key, name, size, status }, index) => {
        const statusText = STATUS_TEXT[status]
        const detail = statusText ?? (size === null ? null : formatBytes(size))
        const label = [name, detail].filter(Boolean).join(', ')
        return (
          <li key={key} class={`attachment ${status}`}>
            {/* Ein Klick oder die Leertaste zeigt, Doppelklick oder Enter öffnet im Programm */}
            <button
              type="button"
              class="attachment-open"
              title={`${name} – Klick zeigt, Doppelklick öffnet im Programm`}
              aria-label={label}
              aria-pressed={shown === key}
              aria-description="Leertaste zeigt, Enter öffnet im Programm, Entf entfernt"
              aria-keyshortcuts="Space Enter Delete"
              tabIndex={index === current ? 0 : -1}
              onFocus={() => setStop(index)}
              onClick={() => onShow(key)}
              onDblClick={() => onOpen(key)}
            >
              {status === 'failed' && <Icon name="warning" />}
              <span class="attachment-name">{name}</span>
              {detail && <span class="attachment-detail">{detail}</span>}
            </button>
            <button
              type="button"
              class="attachment-remove"
              title="Entfernen"
              aria-label={`${label}: entfernen`}
              tabIndex={-1}
              onClick={() => remove(key)}
            >
              <Icon name="close" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
