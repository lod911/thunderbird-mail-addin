import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { formatBytes } from '../../core/content/send-check'
import { TEXT_LIMIT } from './read-text'
import './text-previews.css'

interface LoadedProps<T> {
  file: File
  /** Muss über die Zeichnungen hinweg dieselbe Funktion sein; null = nichts zu zeigen */
  load(file: File): Promise<T | null>
  /** Hinweis, wenn `load` null liefert */
  empty: string
  children(value: T): ComponentChildren
}

/** Liest und zerlegt die Datei und zeigt dann den Inhalt. */
export function Loaded<T>({ file, load, empty, children }: LoadedProps<T>) {
  const [state, setState] = useState<{ value: T | null } | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let isCurrent = true
    load(file).then(
      (value) => isCurrent && setState({ value }),
      (error: unknown) => {
        console.error('[Mail-Editor] Vorschau gescheitert', error)
        if (isCurrent) setState('failed')
      },
    )
    return () => {
      isCurrent = false
    }
  }, [file, load])

  if (state === 'loading') return <Note text="Wird geladen …" />
  if (state === 'failed') return <Note text="Dieser Anhang lässt sich nicht lesen." />
  if (state.value === null) return <Note text={empty} />
  return <>{children(state.value)}</>
}

const Note = ({ text }: { text: string }) => (
  <p class="preview-note" role="status">
    {text}
  </p>
)

export const BINARY =
  'Diese Datei enthält Binärdaten und keinen Text. Ein Doppelklick auf den Anhang öffnet sie im passenden Programm.'

export const CutNote = ({ file }: { file: File }) => (
  <p class="preview-warning">
    Gekürzt: Hier steht nur der Anfang ({formatBytes(TEXT_LIMIT)} von {formatBytes(file.size)}).
  </p>
)
