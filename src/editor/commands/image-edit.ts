import type { Command } from '../../core/commands/registry'
import { flipped, IDENTITY, isIdentity, type Recipe, rotated } from '../../core/images/recipe'
import type { App } from '../app'
import { activeCrop, startCrop } from '../crop'
import { canEditImage, editImage, editStateOf } from '../image-edits'
import { selectedImage } from '../images'

/** Markiertes Bild, das sich bearbeiten lässt, solange nicht gerade zugeschnitten wird. */
export function editableImage(app: App): HTMLImageElement | null {
  const image = selectedImage(app)
  return image && !activeCrop(app) && canEditImage(image) ? image : null
}

const edit = (
  id: string,
  label: string,
  keywords: string[],
  icon: string,
  change: (recipe: Recipe) => Recipe,
  isActive?: (recipe: Recipe) => boolean,
): Command<App> => ({
  id,
  label: `Bild: ${label}`,
  keywords: ['image', 'bild', 'bearbeiten', ...keywords],
  icon,
  group: 'block',
  isEnabled: (app) => editableImage(app) !== null,
  ...(isActive && {
    isActive: (app: App) => {
      const image = editableImage(app)
      return image !== null && isActive(editStateOf(image).recipe)
    },
  }),
  run: (app) => {
    const image = editableImage(app)
    if (image) void editImage(app, image, id, change)
  },
})

/** Zuschneiden, Drehen, Spiegeln, Farben: Das Bild wird dabei wirklich neu gerechnet. */
export const imageEditCommands: Command<App>[] = [
  {
    id: 'image.crop',
    label: 'Bild: Zuschneiden',
    keywords: ['image', 'bild', 'crop', 'ausschnitt', 'beschneiden'],
    icon: 'crop',
    group: 'block',
    isEnabled: (app) => editableImage(app) !== null,
    run: (app) => {
      const image = editableImage(app)
      if (image) startCrop(app, image)
    },
  },
  edit('image.rotateLeft', 'Nach links drehen', ['rotate', 'drehen', 'links'], 'rotateLeft', (r) =>
    rotated(r, 'left'),
  ),
  edit(
    'image.rotateRight',
    'Nach rechts drehen',
    ['rotate', 'drehen', 'rechts'],
    'rotateRight',
    (r) => rotated(r, 'right'),
  ),
  edit(
    'image.flipHorizontal',
    'Waagrecht spiegeln',
    ['flip', 'mirror', 'spiegeln'],
    'flipHorizontal',
    (r) => flipped(r, 'horizontal'),
  ),
  edit(
    'image.flipVertical',
    'Senkrecht spiegeln',
    ['flip', 'mirror', 'spiegeln'],
    'flipVertical',
    (r) => flipped(r, 'vertical'),
  ),
  edit(
    'image.grayscale',
    'Graustufen ein/aus',
    ['grayscale', 'schwarzweiss', 'grau'],
    'grayscale',
    (r) => ({ ...r, grayscale: !r.grayscale }),
    (r) => r.grayscale,
  ),
  {
    id: 'image.adjust',
    label: 'Bild: Helligkeit, Kontrast, Sättigung …',
    keywords: ['image', 'bild', 'brightness', 'contrast', 'saturation', 'farbe', 'korrektur'],
    icon: 'adjust',
    group: 'block',
    isEnabled: (app) => editableImage(app) !== null,
    run: (app) => {
      const image = editableImage(app)
      if (image) app.update({ side: { kind: 'adjust', image }, popover: null, palette: false })
    },
  },
  {
    id: 'image.restore',
    label: 'Bild: Original wiederherstellen',
    keywords: ['image', 'bild', 'reset', 'original', 'zurücksetzen'],
    icon: 'restore',
    group: 'block',
    isEnabled: (app) => {
      const image = editableImage(app)
      return image !== null && !isIdentity(editStateOf(image).recipe)
    },
    run: (app) => {
      const image = editableImage(app)
      if (image) void editImage(app, image, 'image.restore', () => IDENTITY)
    },
  },
]
