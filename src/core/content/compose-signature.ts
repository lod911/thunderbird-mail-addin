import { isOriginalMarker } from './split-mail-body'

/** Die Signatur, die Thunderbird selbst in den Mailtext gesetzt hat. */
export interface ComposeSignature {
  html: string
  /** Unter der Original-Mail statt beim eigenen Text (Konten-Einstellung) */
  isBelowOriginal: boolean
}

const isSignature = (element: Element) => element.matches('.moz-signature')

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

/**
 * Nur auf oberster Ebene: Dort setzt Thunderbird sie ein. Eine Signatur in der Hülle um den
 * eigenen Text stammt vom Editor und kann zum vorherigen Absender gehören.
 */
export function findComposeSignature(mailHtml: string): ComposeSignature | null {
  const elements = [...parse(mailHtml).body.children]
  const index = elements.findLastIndex(isSignature)
  const signature = elements[index]
  if (!signature) return null
  const lastMarker = elements.findLastIndex(isOriginalMarker)
  return { html: signature.outerHTML, isBelowOriginal: lastMarker !== -1 && lastMarker < index }
}

/** Tauscht die Signatur unter der Original-Mail; null entfernt sie. */
export function replaceSignatureBelow(originalMail: string, signature: string | null): string {
  const { body } = parse(originalMail)
  const elements = [...body.children]
  const existing = elements
    .slice(elements.findLastIndex(isOriginalMarker) + 1)
    .filter(isSignature)
    .at(-1)
  if (existing?.outerHTML === (signature ?? undefined)) return originalMail
  const [next] = signature ? parse(signature).body.children : []
  if (existing && next) existing.replaceWith(next)
  else if (existing) existing.remove()
  else if (next) body.append(next)
  return body.innerHTML
}
