/** Ganzes HTML-Dokument als Text: Doctype (falls vorhanden) und <html>-Element. */
export function serializeHtmlDocument(doc: Document): string {
  const doctype = doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : ''
  return doctype + doc.documentElement.outerHTML
}

/** Attribute, bei denen nur zählt, ob sie da sind: Thunderbird schreibt `noshade="noshade"`. */
const BOOLEAN_ATTRIBUTES = [
  'checked',
  'compact',
  'disabled',
  'ismap',
  'multiple',
  'noshade',
  'nowrap',
  'readonly',
  'selected',
]

/**
 * Einheitliche Schreibweise eines HTML-Dokuments: einlesen und wieder ausgeben.
 * Gleicht Unterschiede der Serialisierung aus (z. B. Zeilenumbruch nach dem Doctype),
 * lässt aber jeden Unterschied im Inhalt bestehen.
 */
export function normalizeHtmlDocument(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const name of BOOLEAN_ATTRIBUTES) {
    for (const element of doc.querySelectorAll(`[${name}]`)) element.setAttribute(name, '')
  }
  return serializeHtmlDocument(doc)
}
