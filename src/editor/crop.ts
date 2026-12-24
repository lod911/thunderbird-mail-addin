import { FULL_FRAME, fitRatio } from '../core/images/crop-frame'
import { cropWithin } from '../core/images/recipe'
import type { App, CropState } from './app'
import { editImage } from './image-edits'
import { selectImage } from './images'

/** Vorgaben für das Seitenverhältnis; `original` ist das des Bilds selbst */
export const ASPECTS: readonly { name: string; label: string; aspect: number | 'image' | null }[] =
  [
    { name: 'free', label: 'Frei', aspect: null },
    { name: 'original', label: 'Wie Bild', aspect: 'image' },
    { name: '1:1', label: '1:1', aspect: 1 },
    { name: '4:3', label: '4:3', aspect: 4 / 3 },
    { name: '16:9', label: '16:9', aspect: 16 / 9 },
  ]

/** Verhältnis in Bildpunkten → Verhältnis in Bruchteilen des angezeigten Bilds */
export function frameRatio(aspect: number, image: HTMLImageElement): number {
  const { width, height } = image.getBoundingClientRect()
  return width > 0 ? (aspect * height) / width : aspect
}

/** Laufendes Zuschneiden; vorbei, sobald das Bild nicht mehr im Text steht (z. B. Rückgängig). */
export function activeCrop(app: App): CropState | null {
  const { crop } = app.view
  return crop?.image.isConnected ? crop : null
}

export function startCrop(app: App, image: HTMLImageElement): void {
  app.endPreview()
  app.update({
    crop: { image, frame: FULL_FRAME, aspect: null, aspectName: 'free' },
    popover: null,
  })
}

export function setAspect(app: App, name: string): void {
  const { crop } = app.view
  const preset = ASPECTS.find((entry) => entry.name === name)
  if (!crop || !preset) return
  const { image } = crop
  const aspect =
    preset.aspect === 'image'
      ? image.naturalWidth / Math.max(1, image.naturalHeight)
      : preset.aspect
  const frame = aspect === null ? crop.frame : fitRatio(crop.frame, frameRatio(aspect, image))
  app.update({ crop: { ...crop, frame, aspect, aspectName: name } })
}

function leaveCrop(app: App, image: HTMLImageElement): void {
  app.update({ crop: null })
  app.editor?.focus()
  if (image.isConnected) selectImage(image)
}

/** Schneidet zu; der abgeschnittene Teil ist danach nicht mehr im Bild. */
export async function applyCrop(app: App): Promise<void> {
  const { crop } = app.view
  if (!crop) return
  leaveCrop(app, crop.image)
  const { x, y, w, h } = crop.frame
  if (x === 0 && y === 0 && w === 1 && h === 1) return
  await editImage(app, crop.image, 'image.crop', (recipe) => cropWithin(recipe, crop.frame))
  if (crop.image.isConnected) selectImage(crop.image)
}

export function cancelCrop(app: App): void {
  const { crop } = app.view
  if (crop) leaveCrop(app, crop.image)
}
