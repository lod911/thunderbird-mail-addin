// Suchen im Text der Mail (Ctrl+F): im eigenen Text und in der gesperrten Original-Mail.
// Die Treffer zeichnet der Browser als Hervorhebung über den Text (CSS Custom Highlight API);
// am Inhalt der Mail ändert sich dabei nichts.

/** Eine Fundstelle: von (Textknoten, Stelle) bis (Textknoten, Stelle) */
export interface TextMatch {
  /** Der wievielte Bereich: eigener Text und Original-Mail in der Reihenfolge am Bildschirm */
  root: number
  startNode: Text
  startOffset: number
  endNode: Text
  endOffset: number
}

/** Eine Stelle im Text, z. B. die Schreibmarke */
export interface TextPoint {
  root: number
  node: Node
  offset: number
}

/** Mehr zeigt und zählt die Suche nicht */
export const MAX_MATCHES = 1000

export const HIGHLIGHT_ALL = 'lm-find'
export const HIGHLIGHT_CURRENT = 'lm-find-current'

/** Über diese Grenzen hinweg gibt es keinen Treffer */
const BLOCKS = new Set(
  'ADDRESS ARTICLE ASIDE BLOCKQUOTE BR CAPTION CENTER DD DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TBODY TD TFOOT TH THEAD TR UL'.split(
    ' ',
  ),
)
/** Steht im Dokument, aber nie am Bildschirm */
const UNSEEN = new Set(['HEAD', 'NOSCRIPT', 'SCRIPT', 'STYLE', 'TEMPLATE', 'TITLE'])

const BREAK = '\n'

/** Gross und klein gleich, ohne dass sich die Länge ändert («İ» würde sonst zwei Zeichen) */
function fold(char: string, matchCase: boolean): string {
  if (matchCase) return char
  const lower = char.toLowerCase()
  return lower.length === 1 ? lower : char
}

/** Das Suchwort so, wie auch der Text gelesen wird: Leerraum als ein Leerzeichen */
function needleOf(query: string, matchCase: boolean): string {
  let needle = ''
  for (const char of query.replace(/\s+/g, ' ')) {
    for (let unit = 0; unit < char.length; unit += 1) needle += fold(char[unit] ?? '', matchCase)
  }
  return needle
}

interface ReadText {
  text: string
  nodes: Text[]
  /** Je Zeichen von `text`: der Textknoten und die Stelle darin; Umbrüche haben keinen */
  nodeAt: number[]
  offsetAt: number[]
}

/** Der Text eines Bereichs, wie man ihn liest: Leerraum zusammengezogen, Blöcke getrennt */
function readText(root: Node, matchCase: boolean): ReadText {
  const chars: string[] = []
  const nodes: Text[] = []
  const nodeAt: number[] = []
  const offsetAt: number[] = []
  let wasSpace = true

  const breakLine = () => {
    wasSpace = true
    if (chars.length === 0 || chars.at(-1) === BREAK) return
    chars.push(BREAK)
    nodeAt.push(-1)
    offsetAt.push(0)
  }
  const walk = (node: Node) => {
    if (node instanceof Text) {
      const index = nodes.push(node) - 1
      const { data } = node
      for (let offset = 0; offset < data.length; offset += 1) {
        const char = data[offset] ?? ''
        const isSpace = /\s/.test(char)
        if (isSpace && wasSpace) continue
        wasSpace = isSpace
        chars.push(isSpace ? ' ' : fold(char, matchCase))
        nodeAt.push(index)
        offsetAt.push(offset)
      }
      return
    }
    if (node instanceof Element && UNSEEN.has(node.nodeName)) return
    const isBlock = node instanceof Element && BLOCKS.has(node.nodeName)
    if (isBlock) breakLine()
    for (const child of node.childNodes) walk(child)
    if (isBlock) breakLine()
  }
  walk(root)
  return { text: chars.join(''), nodes, nodeAt, offsetAt }
}

export function rangeOf(match: TextMatch): Range {
  const range = document.createRange()
  range.setStart(match.startNode, match.startOffset)
  range.setEnd(match.endNode, match.endOffset)
  return range
}

/**
 * Alle Fundstellen in den Bereichen, in der Reihenfolge am Bildschirm; höchstens `MAX_MATCHES`.
 * Was nicht zu sehen ist (z. B. `display: none` in einer fremden Mail), zählt nicht.
 */
export function findInText(roots: Node[], query: string, matchCase: boolean): TextMatch[] {
  const needle = needleOf(query, matchCase)
  if (needle.trim() === '') return []
  const matches: TextMatch[] = []
  for (const [root, node] of roots.entries()) {
    const { text, nodes, nodeAt, offsetAt } = readText(node, matchCase)
    let from = 0
    while (matches.length < MAX_MATCHES) {
      const at = text.indexOf(needle, from)
      if (at === -1) break
      from = at + needle.length
      const last = from - 1
      const startNode = nodes[nodeAt[at] ?? -1]
      const endNode = nodes[nodeAt[last] ?? -1]
      if (!startNode || !endNode) continue
      const match = {
        root,
        startNode,
        startOffset: offsetAt[at] ?? 0,
        endNode,
        endOffset: (offsetAt[last] ?? 0) + 1,
      }
      if (rangeOf(match).getClientRects().length > 0) matches.push(match)
    }
  }
  return matches
}

/** Der erste Treffer an oder nach der Stelle; dahinter geht es vorne weiter */
export function firstMatchFrom(matches: TextMatch[], point: TextPoint | null): number {
  if (!point) return 0
  const index = matches.findIndex((match) => {
    if (match.root !== point.root) return match.root > point.root
    try {
      const caret = document.createRange()
      caret.setStart(point.node, point.offset)
      return caret.comparePoint(match.startNode, match.startOffset) >= 0
    } catch {
      // Die Stelle gibt es nicht mehr (der Text hat sich geändert)
      return true
    }
  })
  return Math.max(index, 0)
}

const canHighlight = () => typeof CSS !== 'undefined' && 'highlights' in CSS

const staticRange = (match: TextMatch) =>
  new StaticRange({
    startContainer: match.startNode,
    startOffset: match.startOffset,
    endContainer: match.endNode,
    endOffset: match.endOffset,
  })

/** Hebt alle Treffer hervor, den aktuellen in eigener Farbe */
export function paintMatches(matches: TextMatch[], current: number): void {
  if (!canHighlight()) return
  const others = new Highlight(...matches.filter((_, index) => index !== current).map(staticRange))
  const chosen = matches[current]
  const own = chosen ? new Highlight(staticRange(chosen)) : new Highlight()
  own.priority = 1
  CSS.highlights.set(HIGHLIGHT_ALL, others)
  CSS.highlights.set(HIGHLIGHT_CURRENT, own)
}

export function clearMatches(): void {
  if (!canHighlight()) return
  CSS.highlights.delete(HIGHLIGHT_ALL)
  CSS.highlights.delete(HIGHLIGHT_CURRENT)
}

/** Rollt den Bereich so, dass der Treffer zu sehen ist */
export function revealMatch(match: TextMatch, scroller: Element): void {
  const MARGIN = 40
  const rect = rangeOf(match).getBoundingClientRect()
  const frame = scroller.getBoundingClientRect()
  if (rect.top < frame.top + MARGIN || rect.bottom > frame.bottom - MARGIN) {
    scroller.scrollTop += rect.top - frame.top - frame.height / 3
  }
  if (rect.left < frame.left || rect.right > frame.right) {
    scroller.scrollLeft += rect.left - frame.left - MARGIN
  }
}

let sheet: CSSStyleSheet | null = null

/**
 * Die Farben der Hervorhebung für die Original-Mail: Sie steht gekapselt (Shadow DOM), und die
 * Stile des Editors reichen dort nicht hinein. Dieselben Regeln stehen in `editor.css`.
 */
export function highlightSheet(): CSSStyleSheet {
  if (sheet) return sheet
  sheet = new CSSStyleSheet()
  sheet.insertRule(`::highlight(${HIGHLIGHT_ALL}) { color: #1f2328; background-color: #ffe066; }`)
  sheet.insertRule(
    `::highlight(${HIGHLIGHT_CURRENT}) { color: #1f2328; background-color: #ff9632; }`,
  )
  return sheet
}
