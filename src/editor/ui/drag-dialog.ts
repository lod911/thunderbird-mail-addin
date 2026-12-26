// Dialoge lassen sich an ihrem Titel verschieben. Die Lage gilt, bis der Dialog schliesst; beim
// nächsten Öffnen steht er wieder an seinem Platz.
import type { RefObject } from 'preact'
import { useLayoutEffect } from 'preact/hooks'

/** Woran gezogen wird: der Titel oder ein eigener Griff, dazu der Rand des Dialogs selbst */
const GRIP = 'h1, .shead, [data-grip]'
/** Was seine eigene Arbeit behält */
const BUSY = 'button, input, select, textarea, a, label, [role="option"], [role="tab"]'
/** So viel vom Dialog bleibt mindestens im Fenster, damit man ihn wieder fassen kann */
const KEPT_X = 80
const KEPT_Y = 40

interface Shift {
  x: number
  y: number
}

/** Die Verschiebung, mit der der Dialog (an `box`) noch fassbar im Fenster bleibt */
export function clampShift(
  shift: Shift,
  box: { left: number; right: number; top: number },
  view: { width: number; height: number },
): Shift {
  const x = Math.min(Math.max(shift.x, KEPT_X - box.right), view.width - KEPT_X - box.left)
  const y = Math.min(Math.max(shift.y, -box.top), view.height - KEPT_Y - box.top)
  return { x, y }
}

/** Macht den Dialog verschiebbar; liefert das Aufräumen */
export function makeDraggable(dialog: HTMLElement): () => void {
  let shift: Shift = { x: 0, y: 0 }
  let stop = () => {}

  const onPointerDown = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target : null
    if (event.button !== 0 || !target || target.closest(BUSY)) return
    const now = dialog.getBoundingClientRect()
    // Ein Klick auf den Schleier eines modalen <dialog> trifft den Dialog selbst
    const isInside =
      event.clientX >= now.left &&
      event.clientX <= now.right &&
      event.clientY >= now.top &&
      event.clientY <= now.bottom
    if (target === dialog ? !isInside : !target.closest(GRIP)) return
    const start = { x: event.clientX - shift.x, y: event.clientY - shift.y }
    // Wo der Dialog ohne Verschiebung stünde
    const home = { left: now.left - shift.x, right: now.right - shift.x, top: now.top - shift.y }
    const onMove = (move: PointerEvent) => {
      shift = clampShift({ x: move.clientX - start.x, y: move.clientY - start.y }, home, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
      dialog.style.translate = `${shift.x}px ${shift.y}px`
    }
    stop()
    stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      stop = () => {}
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    // Beim Ziehen wird kein Text markiert, und der Fokus bleibt, wo er ist
    event.preventDefault()
  }

  dialog.addEventListener('pointerdown', onPointerDown)
  return () => {
    dialog.removeEventListener('pointerdown', onPointerDown)
    stop()
  }
}

export function useDraggable(root: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => (root.current ? makeDraggable(root.current) : undefined), [])
}
