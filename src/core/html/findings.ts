/** Problematische Inhalte aus der HTML-Ansicht: Der User entscheidet pro Eintrag. */

export type FindingKind =
  | 'script'
  | 'handler'
  | 'embed'
  | 'form'
  | 'external-image'
  | 'local-image'
  | 'stylesheet'
  | 'style-element'
  | 'link'

export interface HtmlFinding {
  id: number
  kind: FindingKind
  text: string
  /** Kurzer Ausschnitt, damit man die Stelle erkennt */
  detail: string
  /** Was «Bereinigen» macht */
  action: string
  /** Vorauswahl: gefährlich oder wirkungslos → ja, Geschmackssache → nein */
  selected: boolean
}

interface Match extends Omit<HtmlFinding, 'id' | 'detail'> {
  element: Element
  detail?: string
  fix(): void
}

const TEXTS: Record<FindingKind, { text: string; action: string; selected: boolean }> = {
  script: { text: 'Skript', action: 'entfernen', selected: true },
  handler: { text: 'Ereignis-Attribut (Skript)', action: 'entfernen', selected: true },
  embed: { text: 'Eingebettetes Objekt', action: 'entfernen', selected: true },
  form: { text: 'Formular-Element', action: 'durch seinen Inhalt ersetzen', selected: true },
  'external-image': {
    text: 'Bild aus dem Internet (oft blockiert, verrät das Lesen)',
    action: 'entfernen',
    selected: false,
  },
  'local-image': { text: 'Bild von deinem Computer', action: 'entfernen', selected: true },
  stylesheet: { text: 'Verweis auf externe Stile', action: 'entfernen', selected: true },
  'style-element': {
    text: 'Zentrale Stile (<style>)',
    action: 'direkt an die Elemente schreiben',
    selected: true,
  },
  link: { text: 'Link mit Skript', action: 'Link entfernen', selected: true },
}

function scan(root: DocumentFragment): Match[] {
  const matches: Match[] = []
  const add = (kind: FindingKind, element: Element, fix: () => void, detail?: string) =>
    matches.push({ kind, ...TEXTS[kind], element, fix, ...(detail ? { detail } : {}) })
  for (const element of root.querySelectorAll('*')) {
    const tag = element.tagName.toLowerCase()
    const unwrap = () => element.replaceWith(...element.childNodes)
    if (tag === 'script') add('script', element, () => element.remove())
    else if (/^(iframe|object|embed|applet|video|audio)$/.test(tag)) {
      add('embed', element, () => element.remove())
    } else if (/^(form|button|select|textarea|fieldset)$/.test(tag)) add('form', element, unwrap)
    else if (tag === 'input') add('form', element, () => element.remove())
    else if (tag === 'link' || (tag === 'meta' && element.hasAttribute('http-equiv'))) {
      add('stylesheet', element, () => element.remove())
    } else if (tag === 'style') add('style-element', element, () => inlineStyles(root, element))
    else if (tag === 'img') {
      const src = element.getAttribute('src') ?? ''
      if (/^(https?:)?\/\//i.test(src)) {
        add('external-image', element, () => element.remove(), src)
      } else if (/^file:/i.test(src)) add('local-image', element, () => element.remove(), src)
    } else if (
      tag === 'a' &&
      /^\s*(javascript|data|vbscript):/i.test(element.getAttribute('href') ?? '')
    ) {
      add('link', element, unwrap)
    }
    const handlers = element.getAttributeNames().filter((name) => name.startsWith('on'))
    if (handlers.length > 0) {
      add(
        'handler',
        element,
        () => {
          for (const name of handlers) element.removeAttribute(name)
        },
        `${tag} ${handlers.join(', ')}`,
      )
    }
  }
  return matches
}

function parse(html: string): HTMLTemplateElement {
  const template = document.createElement('template')
  template.innerHTML = html
  return template
}

export function findProblems(html: string): HtmlFinding[] {
  return scan(parse(html).content).map(({ kind, text, action, selected, element, detail }, id) => ({
    id,
    kind,
    text,
    action,
    selected,
    detail: shorten(detail ?? element.outerHTML),
  }))
}

const shorten = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 90 ? `${line.slice(0, 87)}…` : line
}

/** Bereinigt nur die ausgewählten Funde (`id` aus `findProblems` für dasselbe HTML). */
export function fixProblems(html: string, ids: ReadonlySet<number>): string {
  const template = parse(html)
  const matches = scan(template.content).filter((_, id) => ids.has(id))
  // Stile zuerst, solange alle Elemente noch an ihrem Platz sind
  matches.sort((a, b) => Number(b.kind === 'style-element') - Number(a.kind === 'style-element'))
  for (const match of matches) match.fix()
  return template.innerHTML
}

/** Schreibt die Regeln eines <style>-Elements an die Elemente, auf die sie passen. */
function inlineStyles(root: DocumentFragment, style: Element): void {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(style.textContent ?? '')
  style.remove()
  const declarations = new Map<HTMLElement, { weight: number; css: CSSStyleDeclaration }[]>()
  for (const rule of sheet.cssRules) {
    // Media-Abfragen und Ähnliches lassen sich nicht an Elemente schreiben
    if (!(rule instanceof CSSStyleRule)) continue
    for (const selector of rule.selectorText.split(',')) {
      let elements: Element[]
      try {
        elements = [...root.querySelectorAll(selector)]
      } catch {
        continue
      }
      for (const element of elements) {
        if (!(element instanceof HTMLElement)) continue
        const list = declarations.get(element) ?? []
        list.push({ weight: specificity(selector), css: rule.style })
        declarations.set(element, list)
      }
    }
  }
  for (const [element, list] of declarations) {
    const own = element.getAttribute('style') ?? ''
    element.removeAttribute('style')
    // Gleiches Gewicht: die spätere Regel gewinnt (sort ist stabil)
    for (const { css } of list.sort((a, b) => a.weight - b.weight)) {
      for (const name of css) element.style.setProperty(name, css.getPropertyValue(name))
    }
    const combined = element.getAttribute('style') ?? ''
    element.setAttribute('style', `${combined} ${own}`.trim())
  }
}

function specificity(selector: string): number {
  const count = (pattern: RegExp) => selector.match(pattern)?.length ?? 0
  return (
    count(/#[\w-]+/g) * 100 +
    count(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) * 10 +
    count(/(?:^|[\s>+~])[a-z][\w-]*/gi)
  )
}
