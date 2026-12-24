import type { ComponentChildren } from 'preact'
import { useRef, useState } from 'preact/hooks'
import type { App } from '../app'
import { Icon } from './Icon'
import './side-pane.css'

const MIN_WIDTH = 240
/** So viel bleibt der Mail mindestens; darunter legt sich der Bereich über sie (side-pane.css) */
const MIN_MAIL_WIDTH = 320
const STEP = 20

interface PaneFrameProps {
  app: App
  label: string
  title: string
  detail?: string | null
  actions?: ComponentChildren
  children: ComponentChildren
  onClose(): void
}

/** Rahmen des Bereichs: verstellbare Breite, Titelzeile, Schliessen. */
export function PaneFrame({
  app,
  label,
  title,
  detail,
  actions,
  children,
  onClose,
}: PaneFrameProps) {
  const ref = useRef<HTMLElement>(null)
  const [dragged, setDragged] = useState<number | null>(null)
  const width = dragged ?? app.settings.previewWidth

  const clamp = (wanted: number) => {
    const available = ref.current?.parentElement?.clientWidth ?? wanted + MIN_MAIL_WIDTH
    return Math.round(Math.max(MIN_WIDTH, Math.min(wanted, available - MIN_MAIL_WIDTH)))
  }
  const startDrag = (event: PointerEvent) => {
    event.preventDefault()
    const right = ref.current?.getBoundingClientRect().right ?? 0
    // Der Griff soll unter dem Zeiger bleiben, auch wenn man ihn nicht ganz am Rand fasst
    const offset = right - (ref.current?.offsetWidth ?? 0) - event.clientX
    const listeners = new AbortController()
    const { signal } = listeners
    const widthAt = ({ clientX }: PointerEvent) => clamp(right - clientX - offset)
    const finish = (previewWidth: number | null) => {
      listeners.abort()
      setDragged(null)
      if (previewWidth !== null) app.changeSettings({ previewWidth })
    }
    window.addEventListener('pointermove', (move) => setDragged(widthAt(move)), { signal })
    window.addEventListener('pointerup', (up) => finish(widthAt(up)), { signal })
    window.addEventListener('pointercancel', () => finish(null), { signal })
  }
  const resizeByKey = (event: KeyboardEvent) => {
    const direction = { ArrowLeft: 1, ArrowRight: -1 }[event.key]
    if (!direction) return
    event.preventDefault()
    // Von der wirklichen Breite aus: Gewünscht sein kann mehr, als das Fenster hergibt
    const current = ref.current?.offsetWidth ?? width
    app.changeSettings({ previewWidth: clamp(current + direction * STEP) })
  }

  return (
    <section
      ref={ref}
      class="side-pane"
      aria-label={label}
      style={{ '--pane-width': `${width}px` }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        onClose()
      }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: verschiebbarer Trenner, ein <hr> kann das nicht */}
      <div
        class="pane-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label="Breite des Vorschaubereichs"
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        tabIndex={0}
        title="Ziehen ändert die Breite"
        onPointerDown={startDrag}
        onKeyDown={resizeByKey}
      />
      <header class="pane-header">
        <span class="pane-title" title={title}>
          {title}
        </span>
        {detail && <span class="pane-detail">{detail}</span>}
        <span class="pane-actions">
          {actions}
          <button
            type="button"
            class="tool close-pane"
            title="Vorschau schliessen (Escape)"
            aria-label="Vorschau schliessen"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </span>
      </header>
      {children}
    </section>
  )
}
