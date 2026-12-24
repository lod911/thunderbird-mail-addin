import { contrast, parseColor, type Rgb } from '../../editor-module/color'
import type { Client } from './clients'

export interface Simulation {
  /** Ganzes HTML-Dokument für die Anzeige in einem abgeschotteten Rahmen */
  html: string
  /** Was der Client weglässt, in Worten */
  notes: string[]
}

const PROPERTY_NAMES: Record<string, string> = {
  'border-radius': 'Runde Ecken',
  'box-shadow': 'Schatten',
  'max-width': 'Höchstbreite',
  'min-width': 'Mindestbreite',
  overflow: 'Seitliches Scrollen',
  'overflow-x': 'Seitliches Scrollen',
  'overflow-y': 'Scrollen',
  opacity: 'Durchsichtigkeit',
  position: 'Freie Position',
  float: 'Umfliessender Text',
  transform: 'Drehung/Verzerrung',
  filter: 'Bildfilter',
  'text-shadow': 'Textschatten',
  'background-image': 'Hintergrundbild',
  padding: 'Innenabstand',
  margin: 'Abstand',
  border: 'Rahmen',
  display: 'Anzeigeart',
  'object-fit': 'Bildausschnitt',
}

const ELEMENT_NAMES: Record<string, string> = {
  p: 'Absätzen',
  div: 'Bereichen',
  a: 'Links',
  span: 'Text',
  code: 'Code im Satz',
  img: 'Bildern',
  pre: 'Code',
}

const DARK_PAGE = '#1b1b1d'
const DARK_TEXT = '#e8e8ea'

/** Rechnet eine Mail so um, wie der Client sie ungefähr darstellt. */
export function simulateClient(mailHtml: string, client: Client, dark: boolean): Simulation {
  const doc = new DOMParser().parseFromString(mailHtml, 'text/html')
  const notes = new Set<string>()
  for (const element of doc.querySelectorAll('script, iframe, object, embed, form, meta, link')) {
    element.remove()
  }
  if (!client.stylesheets) {
    for (const style of doc.querySelectorAll('style')) {
      style.remove()
      notes.add('Zentrale Stile (<style>) fallen weg')
    }
  }
  for (const element of doc.querySelectorAll<HTMLElement>('[style]')) {
    dropUnsupported(element, client, notes)
  }
  const isDark = dark && client.dark !== 'none'
  if (dark && client.dark === 'none') notes.add('Stellt Mails auch im Dunkelmodus hell dar')
  if (isDark) darken(doc, client.dark === 'invert', notes)

  const page = doc.createElement('style')
  page.textContent =
    `html { background: ${isDark ? DARK_PAGE : '#ffffff'}; }` +
    `body { margin: 12px; color: ${isDark ? DARK_TEXT : '#1f2328'}; font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; word-wrap: break-word; }` +
    `a { color: ${isDark ? '#8ab4f8' : '#0b57d0'}; }`
  doc.head.prepend(page)
  const html = `<!doctype html>${doc.documentElement.outerHTML}`
  return { html, notes: [...notes] }
}

function dropUnsupported(element: HTMLElement, client: Client, notes: Set<string>): void {
  const tag = element.tagName.toLowerCase()
  const remove = (property: string, where: string) => {
    if (!element.style.getPropertyValue(property) && !hasLonghand(element, property)) return
    // Werte ohne sichtbare Wirkung sind keine Erwähnung wert
    const isTrivial = /^(0px|0|none|auto|visible|static|100%|inline-block)?$/.test(
      element.style.getPropertyValue(property),
    )
    for (const name of [...element.style]) {
      if (name === property || name.startsWith(`${property}-`)) element.style.removeProperty(name)
    }
    element.style.removeProperty(property)
    if (!isTrivial) notes.add(`${PROPERTY_NAMES[property] ?? property}${where} fällt weg`)
  }
  for (const property of client.unsupported) remove(property, '')
  for (const property of client.unsupportedOn?.[tag] ?? []) {
    remove(property, ` bei ${ELEMENT_NAMES[tag] ?? tag}`)
  }
}

const hasLonghand = (element: HTMLElement, property: string) =>
  [...element.style].some((name) => name.startsWith(`${property}-`))

/** Spiegelt die Helligkeit; Farbton und Sättigung bleiben erkennbar. */
export function invertLightness(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map((value) => value / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  // Nicht ganz schwarz bzw. weiss, so machen es die Clients auch
  const target = 0.11 + (1 - lightness) * 0.82
  const delta = max - min
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1))
  const chroma = (1 - Math.abs(2 * target - 1)) * saturation
  const scale = delta === 0 ? 0 : chroma / delta
  const low = target - chroma / 2
  return [r, g, b].map((value) =>
    Math.round(Math.min(1, Math.max(0, low + (value - min) * scale)) * 255),
  ) as unknown as Rgb
}

const isLight = (color: Rgb) => contrast(color, [0, 0, 0]) > 8
const toCss = (color: Rgb) => `rgb(${color.join(', ')})`

function darken(doc: Document, invert: boolean, notes: Set<string>): void {
  // Von aussen nach innen: Text braucht den (neuen) Hintergrund seines Elternelements
  for (const element of doc.body.querySelectorAll<HTMLElement>('*')) {
    const attribute = element.getAttribute('bgcolor')
    const background = parseColor(element.style.backgroundColor || (attribute ?? ''))
    element.removeAttribute('bgcolor')
    if (background) {
      const next = invert && isLight(background) ? invertLightness(background) : background
      element.style.backgroundColor = toCss(next)
    }
    const color = parseColor(element.style.color || (element.getAttribute('color') ?? ''))
    const behind = backgroundBehind(element)
    if (!invert) {
      // Eigene helle Fläche ohne eigene Textfarbe: Text bleibt dort dunkel
      if (background && isLight(background) && !color) element.style.color = '#1f2328'
      if (color && contrast(color, behind) < 2.5) notes.add(UNREADABLE)
      continue
    }
    if (color && !isLight(color) && contrast(color, behind) < 4.5) {
      element.style.color = toCss(invertLightness(color))
    }
  }
}

const UNREADABLE =
  'Dunkle Textfarbe ohne eigenen Hintergrund ist hier schlecht lesbar – besser «Automatisch» verwenden'

function backgroundBehind(element: HTMLElement): Rgb {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    const color = parseColor(current.style.backgroundColor)
    if (color) return color
  }
  return parseColor(DARK_PAGE) as Rgb
}
