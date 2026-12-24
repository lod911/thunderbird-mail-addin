import { serializeHtmlDocument } from './html-document'
import { splitMailBody } from './split-mail-body'

/**
 * Setzt den bearbeiteten eigenen Text in den Mailtext ein. Kopf, Body-Attribute und
 * die Original-Mail stammen unverändert aus `html`; nur der eigene Text wird ersetzt.
 * `originalMail` ersetzt die Original-Mail (z. B. mit neuem Antwortkopf).
 */
export function joinMailBody(
  html: string,
  ownContent: string,
  originalMail: string | null = splitMailBody(html).originalMail,
): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const { originalPosition } = splitMailBody(html)
  const original = originalMail ?? ''
  doc.body.innerHTML = originalPosition === 'above' ? original + ownContent : ownContent + original
  return serializeHtmlDocument(doc)
}
