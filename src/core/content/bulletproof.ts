import { toHex } from '../../editor-module/color'
import { FONTS, withFallbackFonts } from '../../editor-module/format/styles'
import type { Settings } from '../settings/settings'

export type TextDefaults = Pick<Settings, 'font' | 'fontSize' | 'paragraphSpacing' | 'lineHeight'>

/** Hülle um den eigenen Text: trägt Schrift und Grösse für alle Clients. */
const WRAPPER_CLASS = 'mail-text'

/** Attribute, die nur der Editor braucht */
const EDITOR_ATTRIBUTES = [
  'data-calc',
  'data-format',
  'data-value',
  'data-copy',
  'contenteditable',
  'spellcheck',
]

export const fontStackOf = (name: string) =>
  FONTS.find((font) => font.name === name)?.stack ?? 'Arial, Helvetica, sans-serif'

/**
 * Standardabstände, die jeder Client anders setzt: ausdrücklich schreiben, wo nichts steht.
 * Im Editor sorgt das Stylesheet für dasselbe Bild.
 */
function defaultSpacing(
  element: HTMLElement,
  { paragraphSpacing, lineHeight }: TextDefaults,
): Record<string, string> {
  const parent = element.parentElement
  const nested = parent !== null && parent.closest('li') !== null
  const lastInCell = parent?.matches('td, th') === true && parent.lastElementChild === element
  const after = nested || lastInCell ? '0px' : `${paragraphSpacing}px`
  // Nicht jeder Client vererbt den Zeilenabstand aus der Hülle: an jeden Absatz schreiben
  const line: Record<string, string> = lineHeight === 'normal' ? {} : { 'line-height': lineHeight }
  switch (element.tagName) {
    case 'P':
      return { 'margin-top': '0px', 'margin-bottom': after, ...line }
    case 'UL':
    case 'OL':
      return { 'margin-top': '0px', 'margin-bottom': after, 'padding-left': '28px' }
    case 'LI':
      return { 'margin-top': '0px', 'margin-bottom': '0px', ...line }
    case 'BLOCKQUOTE':
      return { 'margin-top': '0px', 'margin-bottom': after, 'margin-left': '28px' }
    default:
      return {}
  }
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

const elementsOf = (root: ParentNode, selector: string) =>
  root.querySelectorAll<HTMLElement>(selector)

/**
 * Macht aus dem Inhalt des Editors HTML, das in jedem Client die Untergrenze hält:
 * Schrift an jeder Stelle, an der Clients sie sonst vergessen, ausdrückliche Abstände und
 * die alten Attribute, die Outlook versteht. Läuft nur, wenn wirklich etwas geändert wurde.
 */
export function makeBulletproof(html: string, defaults: TextDefaults): string {
  const doc = parse(html)
  const { body } = doc
  for (const name of EDITOR_ATTRIBUTES) {
    for (const element of elementsOf(body, `[${name}]`)) element.removeAttribute(name)
  }
  for (const element of elementsOf(body, 'p, ul, ol, li, blockquote:not([type])')) {
    if (element.closest('.moz-signature')) continue
    const spacing = defaultSpacing(element, defaults)
    for (const [name, value] of Object.entries(spacing)) {
      if (!element.style.getPropertyValue(name)) element.style.setProperty(name, value)
    }
  }
  const font = fontStackOf(defaults.font)
  const hasLineHeight = defaults.lineHeight !== 'normal'
  for (const cell of elementsOf(body, 'td, th')) {
    // Outlook und ältere Clients vererben die Schrift nicht in Tabellen hinein
    if (!cell.style.fontFamily) cell.style.fontFamily = font
    if (!cell.style.fontSize) cell.style.fontSize = defaults.fontSize
    if (!cell.style.lineHeight && hasLineHeight) cell.style.lineHeight = defaults.lineHeight
    setFromStyle(cell, 'width', 'width')
    const background = cell.style.backgroundColor
    if (background) cell.setAttribute('bgcolor', toHex(background))
  }
  for (const table of elementsOf(body, 'table')) {
    for (const name of ['border', 'cellspacing', 'cellpadding']) {
      if (!table.hasAttribute(name)) table.setAttribute(name, '0')
    }
    if (table.style.width === '100%') table.setAttribute('width', '100%')
  }
  for (const image of elementsOf(body, 'img')) {
    setFromStyle(image, 'width', 'width')
    if (!image.hasAttribute('alt')) image.setAttribute('alt', '')
    if (!image.style.maxWidth) image.style.maxWidth = '100%'
  }
  for (const element of elementsOf(body, '[style*="font-family"]')) {
    const family = element.style.fontFamily
    const complete = withFallbackFonts(family)
    if (complete !== family) element.style.fontFamily = complete
  }
  for (const element of elementsOf(body, '[style]')) {
    const style = element.getAttribute('style') ?? ''
    // Outlook versteht die Schreibweise mit Hex in jedem Fall
    const hex = style.replace(/rgb\([^)]*\)/g, toHex)
    if (hex !== style) element.setAttribute('style', hex)
  }
  const wrapper = doc.createElement('div')
  wrapper.className = WRAPPER_CLASS
  wrapper.style.fontFamily = font
  wrapper.style.fontSize = defaults.fontSize
  if (hasLineHeight) wrapper.style.lineHeight = defaults.lineHeight
  wrapper.append(...body.childNodes)
  return wrapper.outerHTML
}

/** Übernimmt eine Pixelangabe aus dem Stil als Attribut (für Outlook). */
function setFromStyle(element: HTMLElement, property: string, attribute: string): void {
  const value = element.style.getPropertyValue(property)
  if (value.endsWith('px')) {
    element.setAttribute(attribute, String(Math.round(Number.parseFloat(value))))
  }
}

/**
 * Gegenstück beim Laden: nimmt die ergänzten Standardwerte wieder weg, damit der Editor
 * mit schlankem HTML arbeitet und geänderte Standardwerte auch wirken.
 */
export function removeDefaults(html: string, defaults: TextDefaults): string {
  const doc = parse(html)
  const { body } = doc
  for (const wrapper of elementsOf(body, `div.${WRAPPER_CLASS}`)) {
    const { fontFamily, fontSize, lineHeight } = wrapper.style
    for (const cell of elementsOf(wrapper, 'td, th')) {
      if (cell.style.fontFamily === fontFamily) cell.style.fontFamily = ''
      if (cell.style.fontSize === fontSize) cell.style.fontSize = ''
      if (cell.style.lineHeight === lineHeight) cell.style.lineHeight = ''
      const background = cell.style.backgroundColor
      if (background && cell.getAttribute('bgcolor') === toHex(background)) {
        cell.removeAttribute('bgcolor')
      }
      if (cell.style.width === `${cell.getAttribute('width')}px`) cell.removeAttribute('width')
      dropEmptyStyle(cell)
    }
    for (const element of elementsOf(wrapper, 'p, ul, ol, li, blockquote')) {
      const spacing = defaultSpacing(element, defaults)
      const entries = Object.entries(spacing)
      // Nur, wenn alles Standard ist: sonst wäre es bewusst gesetzt
      if (!entries.every(([name, value]) => element.style.getPropertyValue(name) === value)) {
        continue
      }
      for (const [name] of entries) element.style.removeProperty(name)
      dropEmptyStyle(element)
    }
    wrapper.replaceWith(...wrapper.childNodes)
  }
  return body.innerHTML
}

function dropEmptyStyle(element: Element): void {
  if (element.getAttribute('style') === '') element.removeAttribute('style')
}

/**
 * Sauberer Neustart (S1.13): Steht im eigenen Text noch nichts, beginnt er mit einem
 * schlichten Absatz statt mit geerbten Formaten der Original-Mail. Eine Signatur bleibt.
 */
export function cleanStart(html: string): string {
  const doc = parse(html)
  const { body } = doc
  const signature = body.querySelector('.moz-signature')
  const rest = body.cloneNode(true) as HTMLElement
  rest.querySelector('.moz-signature')?.remove()
  const isEmpty = !(rest.textContent ?? '').trim() && !rest.querySelector('img, table, hr, li')
  if (!isEmpty) return html
  return `<p><br></p>${signature?.outerHTML ?? ''}`
}
