/** Lage der Original-Mail relativ zum eigenen Text */
export type OriginalPosition = 'above' | 'below'

export interface SplitMailBody {
  /** Eigener Text inkl. Signatur, als HTML (Inhalt des <body>) */
  ownContent: string
  /** Signatur, sofern sie im eigenen Text steht (Teil von ownContent) */
  signature: string | null
  /** Original-Mail samt Antwortkopf bzw. weitergeleitete Mail; wird nie verändert */
  originalMail: string | null
  originalPosition: OriginalPosition | null
}

// Marker, die Thunderbird beim Antworten und Weiterleiten setzt
const ORIGINAL_MAIL_MARKERS =
  'div.moz-cite-prefix, blockquote[type="cite" i], div.moz-forward-container'

export const isOriginalMarker = (node: Node) =>
  node instanceof Element && node.matches(ORIGINAL_MAIL_MARKERS)

const isBlank = (node: Node) =>
  node.nodeType === Node.COMMENT_NODE ||
  (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() === '')

function serialize(doc: Document, nodes: Node[]): string {
  const container = doc.createElement('div')
  container.append(...nodes.map((node) => node.cloneNode(true)))
  return container.innerHTML
}

/**
 * Teilt den Mailtext aus dem Verfassen-Fenster auf oberster Ebene des <body>.
 * Original-Mail unten: ab dem ersten Marker bis zum Ende (auch eine Signatur unter dem Zitat).
 * Original-Mail oben: vom Anfang bis zum letzten zusammenhängenden Marker.
 */
export function splitMailBody(html: string): SplitMailBody {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const nodes = [...doc.body.childNodes]

  const firstMarker = nodes.findIndex(isOriginalMarker)
  let own = nodes
  let original: Node[] = []
  let originalPosition: OriginalPosition | null = null

  if (firstMarker !== -1) {
    const startsWithOriginal = nodes.slice(0, firstMarker).every(isBlank)
    if (startsWithOriginal) {
      let end = firstMarker
      for (let i = firstMarker + 1; i < nodes.length; i++) {
        const node = nodes[i] as Node
        if (isOriginalMarker(node)) end = i
        else if (!isBlank(node)) break
      }
      original = nodes.slice(0, end + 1)
      own = nodes.slice(end + 1)
      originalPosition = 'above'
    } else {
      own = nodes.slice(0, firstMarker)
      original = nodes.slice(firstMarker)
      originalPosition = 'below'
    }
  }

  const signature = own.findLast(
    (node): node is Element => node instanceof Element && node.matches('.moz-signature'),
  )

  return {
    ownContent: serialize(doc, own),
    signature: signature ? signature.outerHTML : null,
    originalMail: original.length > 0 ? serialize(doc, original) : null,
    originalPosition,
  }
}
