/**
 * Bearbeitung eines Bilds als Rezept: Es wird immer auf das Original angewendet, damit mehrfaches
 * Bearbeiten das Bild nicht verschlechtert. Reihenfolge: spiegeln, drehen, zuschneiden, Farben.
 */

/** Rechteck in Bruchteilen der Bildgrösse (0 bis 1) */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Rotation = 0 | 90 | 180 | 270

export interface Adjustments {
  /** -100 bis 100; 0 lässt das Bild, wie es ist */
  brightness: number
  contrast: number
  saturation: number
  grayscale: boolean
}

export interface Recipe extends Adjustments {
  /** Im Uhrzeigersinn, nach dem Spiegeln */
  rotation: Rotation
  /** Waagrecht gespiegelt, vor dem Drehen */
  flip: boolean
  /** Ausschnitt im gedrehten Bild; null ist das ganze Bild */
  crop: Rect | null
}

export const IDENTITY: Recipe = {
  rotation: 0,
  flip: false,
  crop: null,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  grayscale: false,
}

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 }

const isFull = (rect: Rect) => rect.x === 0 && rect.y === 0 && rect.w === 1 && rect.h === 1

export function isIdentity(recipe: Recipe): boolean {
  return recipe.rotation === 0 && !recipe.flip && recipe.crop === null && !hasAdjustments(recipe)
}

export function hasAdjustments(recipe: Adjustments): boolean {
  return (
    recipe.brightness !== 0 || recipe.contrast !== 0 || recipe.saturation !== 0 || recipe.grayscale
  )
}

const turn = (rotation: Rotation, degrees: number) => (((rotation + degrees) % 360) + 360) % 360

/** Ein Rechteck nach einer Vierteldrehung des Bilds nach rechts. */
const rectTurnedRight = ({ x, y, w, h }: Rect): Rect => ({ x: 1 - y - h, y: x, w: h, h: w })
const rectTurnedLeft = ({ x, y, w, h }: Rect): Rect => ({ x: y, y: 1 - x - w, w: h, h: w })
const rectFlipped = ({ x, y, w, h }: Rect): Rect => ({ x: 1 - x - w, y, w, h })

export function rotated(recipe: Recipe, direction: 'left' | 'right'): Recipe {
  const isRight = direction === 'right'
  const { crop } = recipe
  return {
    ...recipe,
    rotation: turn(recipe.rotation, isRight ? 90 : -90) as Rotation,
    crop: crop && (isRight ? rectTurnedRight(crop) : rectTurnedLeft(crop)),
  }
}

export function flipped(recipe: Recipe, axis: 'horizontal' | 'vertical'): Recipe {
  const { crop } = recipe
  // Waagrecht spiegeln nach dem Drehen entspricht Spiegeln vorher mit umgekehrter Drehung
  const mirrored: Recipe = {
    ...recipe,
    rotation: turn(0, -recipe.rotation) as Rotation,
    flip: !recipe.flip,
    crop: crop && rectFlipped(crop),
  }
  return axis === 'horizontal' ? mirrored : rotated(rotated(mirrored, 'right'), 'right')
}

/** Schneidet im bisherigen Ausschnitt weiter zu; `rect` bezieht sich auf das sichtbare Bild. */
export function cropWithin(recipe: Recipe, rect: Rect): Recipe {
  const outer = recipe.crop ?? FULL
  const crop = {
    x: outer.x + rect.x * outer.w,
    y: outer.y + rect.y * outer.h,
    w: rect.w * outer.w,
    h: rect.h * outer.h,
  }
  return { ...recipe, crop: isFull(crop) ? null : crop }
}

/** Ausschnitt, bezogen auf das ungedrehte Original. */
export function sourceRect(recipe: Recipe): Rect {
  let rect = recipe.crop ?? FULL
  for (let step = 0; step < recipe.rotation / 90; step++) rect = rectTurnedLeft(rect)
  return recipe.flip ? rectFlipped(rect) : rect
}

export function orientedSize(
  width: number,
  height: number,
  rotation: Rotation,
): { width: number; height: number } {
  return rotation % 180 === 0 ? { width, height } : { width: height, height: width }
}

/** Matrix für `setTransform`, die das Original gespiegelt und gedreht ins Bild legt. */
export function orientationMatrix(
  width: number,
  height: number,
  recipe: Pick<Recipe, 'rotation' | 'flip'>,
): [number, number, number, number, number, number] {
  // x' = a·u + c·v + e, y' = b·u + d·v + f
  let m: [number, number, number, number, number, number] = recipe.flip
    ? [-1, 0, 0, 1, width, 0]
    : [1, 0, 0, 1, 0, 0]
  let size = { width, height }
  for (let step = 0; step < recipe.rotation / 90; step++) {
    // Vierteldrehung nach rechts: (x, y) → (Höhe − y, x)
    const [a, b, c, d, e, f] = m
    m = [-b, a, -d, c, size.height - f, e]
    size = { width: size.height, height: size.width }
  }
  return m
}

/** Regler von -100 bis 100 als Faktor, wie ihn die CSS-Filter kennen */
export const adjustmentFactor = (value: number) => Number((1 + value / 100).toFixed(2))
