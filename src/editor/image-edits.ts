import { adjustPixels, isAnimated } from '../core/images/pixels'
import {
  hasAdjustments,
  IDENTITY,
  isIdentity,
  orientationMatrix,
  orientedSize,
  type Recipe,
} from '../core/images/recipe'
import type { App } from './app'

/**
 * Bearbeitete Bilder: Zur Adresse des Ergebnisses gehören das Original und das Rezept. Beides
 * bleibt nur im Arbeitsspeicher. Weil die Adresse der Schlüssel ist, findet auch «Rückgängig»
 * zum passenden Rezept zurück.
 */
const edits = new Map<string, { original: string; recipe: Recipe }>()
const checked = new WeakMap<HTMLImageElement, { src: string; isEditable: boolean }>()

const JPEG_QUALITY = 0.92
const EDITABLE = /^data:image\/(png|jpeg|gif|webp|bmp);base64,/i

export interface EditState {
  original: string
  recipe: Recipe
}

export function editStateOf(image: HTMLImageElement): EditState {
  const src = image.getAttribute('src') ?? ''
  return edits.get(src) ?? { original: src, recipe: IDENTITY }
}

/**
 * Nur eingebettete Bilder lassen sich bearbeiten: SVG und Bewegtbilder verlören dabei etwas,
 * fremde Adressen darf die Zeichenfläche nicht auslesen.
 */
export function canEditImage(image: HTMLImageElement): boolean {
  const src = image.getAttribute('src') ?? ''
  if (edits.has(src)) return true
  const cached = checked.get(image)
  if (cached?.src === src) return cached.isEditable
  const isEditable = EDITABLE.test(src) && !isAnimated(decodeDataUrl(src))
  checked.set(image, { src, isEditable })
  return isEditable
}

function decodeDataUrl(url: string): Uint8Array {
  try {
    const binary = atob(url.slice(url.indexOf(',') + 1))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return new Uint8Array()
  }
}

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

export interface Rendered {
  url: string
  width: number
  height: number
}

/** Wendet das Rezept auf die Bildpunkte des Originals an. JPEG bleibt JPEG, sonst PNG. */
export async function renderRecipe(original: string, recipe: Recipe): Promise<Rendered> {
  const source = await loadImage(original)
  const { naturalWidth: width, naturalHeight: height } = source
  if (isIdentity(recipe)) return { url: original, width, height }
  const oriented = orientedSize(width, height, recipe.rotation)
  const crop = recipe.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const left = Math.round(crop.x * oriented.width)
  const top = Math.round(crop.y * oriented.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(crop.w * oriented.width))
  canvas.height = Math.max(1, Math.round(crop.h * oriented.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Zeichenfläche nicht verfügbar')
  context.setTransform(1, 0, 0, 1, -left, -top)
  context.transform(...orientationMatrix(width, height, recipe))
  context.drawImage(source, 0, 0)
  context.setTransform(1, 0, 0, 1, 0, 0)
  if (hasAdjustments(recipe)) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    adjustPixels(pixels.data, recipe)
    context.putImageData(pixels, 0, 0)
  }
  const isPhoto = /^data:image\/jpeg/i.test(original)
  const url = isPhoto ? canvas.toDataURL('image/jpeg', JPEG_QUALITY) : canvas.toDataURL('image/png')
  return { url, width: canvas.width, height: canvas.height }
}

/**
 * Ändert das Rezept des Bilds und ersetzt es durch das neu gerechnete Ergebnis, als ein Schritt
 * für «Rückgängig». Die angezeigte Grösse folgt im selben Massstab.
 */
export async function editImage(
  app: App,
  image: HTMLImageElement,
  id: string,
  change: (recipe: Recipe) => Recipe,
): Promise<void> {
  const before = image.getAttribute('src')
  const state = editStateOf(image)
  const recipe = change(state.recipe)
  const shown = Number.parseFloat(image.style.width) || image.width
  const scale = image.naturalWidth && shown ? shown / image.naturalWidth : 1
  try {
    const result = await renderRecipe(state.original, recipe)
    // Inzwischen anders geändert oder gelöscht: nichts überschreiben
    if (!image.isConnected || image.getAttribute('src') !== before || !app.editor) return
    edits.set(result.url, { original: state.original, recipe })
    app.editor.run(id, (edit) => {
      edit.setAttribute(image, 'src', result.url)
      edit.setStyle(image, 'width', `${Math.max(1, Math.round(result.width * scale))}px`)
      if (image.style.height) edit.setStyle(image, 'height', null)
      if (image.hasAttribute('width')) edit.setAttribute(image, 'width', null)
      if (image.hasAttribute('height')) edit.setAttribute(image, 'height', null)
    })
  } catch (error) {
    console.error('[Mail-Editor] Bild konnte nicht bearbeitet werden', error)
    app.showMessage('Das Bild liess sich nicht bearbeiten.', true)
  }
}

/** Bild ohne Farbanpassungen: das Original im Vergleich. */
export async function withoutAdjustments(image: HTMLImageElement): Promise<string> {
  const { original, recipe } = editStateOf(image)
  if (!hasAdjustments(recipe)) return image.getAttribute('src') ?? original
  const geometry = { ...recipe, brightness: 0, contrast: 0, saturation: 0, grayscale: false }
  return (await renderRecipe(original, geometry)).url
}
