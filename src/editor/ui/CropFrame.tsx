import { useEffect, useRef } from 'preact/hooks'
import { dragFrame, HANDLES, type Handle } from '../../core/images/crop-frame'
import type { Rect } from '../../core/images/recipe'
import type { App, CropState } from '../app'
import { applyCrop, cancelCrop } from '../crop'
import { trackDrag } from '../mouse'

interface Box {
  left: number
  top: number
  width: number
  height: number
}

const HANDLE_LABELS: Record<Exclude<Handle, 'move'>, string> = {
  nw: 'Ecke oben links',
  n: 'Kante oben',
  ne: 'Ecke oben rechts',
  e: 'Kante rechts',
  se: 'Ecke unten rechts',
  s: 'Kante unten',
  sw: 'Ecke unten links',
  w: 'Kante links',
}

/** Kleinster Ausschnitt in Bildpunkten der Anzeige */
const MIN_SIZE = 12
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

const percent = (value: number) => `${value * 100}%`

/**
 * Rahmen über dem Bild beim Zuschneiden. Ziehen am Rahmen verschiebt ihn, an den Griffen ändert
 * es die Grösse; mit der Tastatur dasselbe über die Pfeiltasten. Enter übernimmt, Escape bricht ab.
 */
export function CropFrame({ app, crop, box }: { app: App; crop: CropState; box: Box }) {
  const moveRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    moveRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return
      // Enter auf einem Knopf der Leiste (z. B. «Abbrechen», «1:1») tut, was der Knopf sagt
      const isToolbarButton = (event.target as Element).closest?.('.toolbar.context button')
      if (event.key === 'Enter' && isToolbarButton) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Enter') void applyCrop(app)
      else cancelCrop(app)
    }
    // Ein Klick daneben schneidet zu, wie in Word; nur Escape und «Abbrechen» verwerfen
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Element
      if (!target.closest('.crop-area, .toolbar.context')) void applyCrop(app)
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('mousedown', onMouseDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('mousedown', onMouseDown, true)
    }
  }, [app])

  const ratio = crop.aspect === null ? null : (crop.aspect * box.height) / box.width
  const min = Math.min(0.5, Math.max(MIN_SIZE / box.width, MIN_SIZE / box.height))
  const update = (frame: Rect) => {
    const { crop: current } = app.view
    if (current) app.update({ crop: { ...current, frame } })
  }
  const startDrag = (handle: Handle) => (event: MouseEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const start = crop.frame
    const move = (current: MouseEvent) =>
      update(
        dragFrame(
          start,
          handle,
          (current.clientX - event.clientX) / box.width,
          (current.clientY - event.clientY) / box.height,
          ratio,
          min,
        ),
      )
    trackDrag(move, move)
  }
  const nudge = (handle: Handle) => (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key]
    if (!arrow) return
    event.preventDefault()
    event.stopPropagation()
    const step = event.shiftKey ? 10 : 1
    const { crop: current } = app.view
    if (!current) return
    update(
      dragFrame(
        current.frame,
        handle,
        (arrow[0] * step) / box.width,
        (arrow[1] * step) / box.height,
        ratio,
        min,
      ),
    )
  }

  const { x, y, w, h } = crop.frame
  const point = (handle: Exclude<Handle, 'move'>) => ({
    left: percent(handle.includes('w') ? x : handle.includes('e') ? x + w : x + w / 2),
    top: percent(handle.includes('n') ? y : handle.includes('s') ? y + h : y + h / 2),
  })
  return (
    <div
      class="crop-area"
      style={{
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }}
    >
      <div class="crop-shade" style={{ left: 0, top: 0, width: '100%', height: percent(y) }} />
      <div
        class="crop-shade"
        style={{ left: 0, top: percent(y + h), width: '100%', height: percent(1 - y - h) }}
      />
      <div
        class="crop-shade"
        style={{ left: 0, top: percent(y), width: percent(x), height: percent(h) }}
      />
      <div
        class="crop-shade"
        style={{
          left: percent(x + w),
          top: percent(y),
          width: percent(1 - x - w),
          height: percent(h),
        }}
      />
      <button
        ref={moveRef}
        type="button"
        class="crop-frame"
        style={{ left: percent(x), top: percent(y), width: percent(w), height: percent(h) }}
        aria-label="Ausschnitt: mit den Pfeiltasten verschieben, Enter schneidet zu, Escape bricht ab"
        onMouseDown={startDrag('move')}
        onKeyDown={nudge('move')}
      />
      {HANDLES.map((handle) => (
        <button
          key={handle}
          type="button"
          class={`crop-handle ${handle}`}
          style={point(handle)}
          aria-label={`${HANDLE_LABELS[handle]}: mit den Pfeiltasten ziehen`}
          onMouseDown={startDrag(handle)}
          onKeyDown={nudge(handle)}
        />
      ))}
    </div>
  )
}
