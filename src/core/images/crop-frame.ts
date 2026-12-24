import type { Rect } from './recipe'

/** Griff am Ausschnittrahmen: Himmelsrichtung oder der ganze Rahmen */
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'move'

export const HANDLES: readonly Exclude<Handle, 'move'>[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
]

export const FULL_FRAME: Rect = { x: 0, y: 0, w: 1, h: 1 }

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)

/** Grösster Rahmen mit dem Verhältnis `ratio` (Breite / Höhe, in Bruchteilen) um dieselbe Mitte. */
export function fitRatio(frame: Rect, ratio: number): Rect {
  let w = Math.min(1, ratio)
  let h = w / ratio
  if (h > 1) {
    h = 1
    w = ratio
  }
  const cx = frame.x + frame.w / 2
  const cy = frame.y + frame.h / 2
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h }
}

/**
 * Rahmen nach dem Ziehen eines Griffs um `dx`, `dy` (Bruchteile des Bilds). Er bleibt im Bild,
 * ist mindestens `min` gross und behält ein festes Verhältnis, falls `ratio` gesetzt ist.
 */
export function dragFrame(
  frame: Rect,
  handle: Handle,
  dx: number,
  dy: number,
  ratio: number | null,
  min: number,
): Rect {
  if (handle === 'move') {
    return {
      ...frame,
      x: clamp(frame.x + dx, 0, 1 - frame.w),
      y: clamp(frame.y + dy, 0, 1 - frame.h),
    }
  }
  const right = frame.x + frame.w
  const bottom = frame.y + frame.h
  const hasW = handle.includes('w')
  const hasE = handle.includes('e')
  const hasN = handle.includes('n')
  const hasS = handle.includes('s')
  let left = hasW ? clamp(frame.x + dx, 0, right - min) : frame.x
  let newRight = hasE ? clamp(right + dx, left + min, 1) : right
  let top = hasN ? clamp(frame.y + dy, 0, bottom - min) : frame.y
  let newBottom = hasS ? clamp(bottom + dy, top + min, 1) : bottom
  if (ratio === null) return { x: left, y: top, w: newRight - left, h: newBottom - top }

  const isCorner = handle.length === 2
  if (isCorner || hasE || hasW) {
    // Die Breite bestimmt die Höhe
    // An einer Ecke zählt die grössere der beiden Bewegungen
    const byWidth = newRight - left
    const byHeight = (newBottom - top) * ratio
    const isHeightLeading = isCorner && Math.abs(byHeight - frame.w) > Math.abs(byWidth - frame.w)
    const maxW = hasW ? right : 1 - frame.x
    let w = isHeightLeading ? Math.min(maxW, byHeight) : byWidth
    let h = w / ratio
    const maxH = isCorner ? (hasN ? bottom : 1 - frame.y) : 1
    if (h > maxH) {
      h = maxH
      w = h * ratio
    }
    if (hasW) left = right - w
    else newRight = left + w
    if (isCorner) {
      top = hasN ? bottom - h : frame.y
    } else {
      top = clamp(frame.y + frame.h / 2 - h / 2, 0, 1 - h)
    }
    return { x: left, y: top, w, h }
  }
  // Oben oder unten: Die Höhe bestimmt die Breite
  let h = newBottom - top
  let w = h * ratio
  if (w > 1) {
    w = 1
    h = w / ratio
  }
  if (hasN) top = bottom - h
  else newBottom = top + h
  left = clamp(frame.x + frame.w / 2 - w / 2, 0, 1 - w)
  return { x: left, y: top, w, h }
}
