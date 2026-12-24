import { type Adjustments, adjustmentFactor, hasAdjustments } from './recipe'

const clamp = (value: number) => Math.min(255, Math.max(0, value))

/** Farbmatrix von CSS `saturate()`; s = 0 ist grau. */
function saturate(r: number, g: number, b: number, s: number): [number, number, number] {
  return [
    (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b,
    (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b,
    (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b,
  ]
}

/**
 * Rechnet Helligkeit, Kontrast, Sättigung und Graustufen in die Bildpunkte (RGBA), genau wie die
 * gleichnamigen CSS-Filter. Die Durchsichtigkeit bleibt.
 */
export function adjustPixels(data: Uint8ClampedArray, adjustments: Adjustments): void {
  if (!hasAdjustments(adjustments)) return
  const brightness = adjustmentFactor(adjustments.brightness)
  const contrast = adjustmentFactor(adjustments.contrast)
  const saturation = adjustmentFactor(adjustments.saturation)
  const offset = 127.5 * (1 - contrast)
  for (let i = 0; i < data.length; i += 4) {
    let r = clamp((data[i] as number) * brightness)
    let g = clamp((data[i + 1] as number) * brightness)
    let b = clamp((data[i + 2] as number) * brightness)
    r = clamp(r * contrast + offset)
    g = clamp(g * contrast + offset)
    b = clamp(b * contrast + offset)
    if (saturation !== 1) {
      const [sr, sg, sb] = saturate(r, g, b, saturation)
      r = clamp(sr)
      g = clamp(sg)
      b = clamp(sb)
    }
    if (adjustments.grayscale) {
      const gray = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b)
      r = gray
      g = gray
      b = gray
    }
    data[i] = Math.round(r)
    data[i + 1] = Math.round(g)
    data[i + 2] = Math.round(b)
  }
}

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length))

/** Mehr als ein Bild in einer GIF-, PNG- oder WebP-Datei: Bearbeiten verlöre die Bewegung. */
export function isAnimated(bytes: Uint8Array): boolean {
  if (ascii(bytes, 0, 3) === 'GIF') return gifFrames(bytes) > 1
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return hasPngChunk(bytes, 'acTL')
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return hasWebpAnimation(bytes)
  return false
}

function gifFrames(bytes: Uint8Array): number {
  const tableSize = (packed: number) => (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0)
  const skipBlocks = (start: number) => {
    let at = start
    while (at < bytes.length && bytes[at] !== 0) at += (bytes[at] as number) + 1
    return at + 1
  }
  let at = 13 + tableSize(bytes[10] ?? 0)
  let frames = 0
  while (at < bytes.length) {
    const marker = bytes[at]
    if (marker === 0x21) at = skipBlocks(at + 2)
    else if (marker === 0x2c) {
      frames++
      if (frames > 1) return frames
      at = skipBlocks(at + 10 + tableSize(bytes[at + 9] ?? 0) + 1)
    } else break
  }
  return frames
}

function hasPngChunk(bytes: Uint8Array, wanted: string): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 8
  while (at + 8 <= bytes.length) {
    const type = ascii(bytes, at + 4, 4)
    if (type === wanted) return true
    if (type === 'IDAT') return false
    at += 12 + view.getUint32(at)
  }
  return false
}

function hasWebpAnimation(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 12
  while (at + 4 <= bytes.length) {
    const type = ascii(bytes, at, 4)
    if (type === 'ANIM' || type === 'ANMF') return true
    if (at + 8 > bytes.length) break
    const size = view.getUint32(at + 4, true)
    at += 8 + size + (size % 2)
  }
  return false
}
