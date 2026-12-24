/** Ein Textstück, wie es ein PDF liefert */
export interface TextItem {
  str: string
  /** Danach beginnt eine neue Zeile */
  hasEOL: boolean
}

interface TextPoint {
  item: number
  offset: number
}

/** Fundstelle; `end` steht hinter dem letzten Zeichen */
export interface TextMatch {
  start: TextPoint
  end: TextPoint
}

/** Durchsuchbarer Text: klein geschrieben, Leerraum zusammengefasst, mit den Stellen im Original */
export interface IndexedText {
  text: string
  points: readonly TextPoint[]
}

const SOFT_HYPHEN = '\u00ad'

export function indexText(items: readonly TextItem[]): IndexedText {
  let text = ''
  const points: TextPoint[] = []
  const append = (char: string, item: number, offset: number) => {
    if (char === ' ' && text.endsWith(' ')) return
    text += char
    points.push({ item, offset })
  }
  items.forEach(({ str, hasEOL }, item) => {
    for (let offset = 0; offset < str.length; offset++) {
      const char = str[offset] as string
      if (char === SOFT_HYPHEN) continue
      append(/\s/.test(char) ? ' ' : foldCase(char), item, offset)
    }
    if (hasEOL) append(' ', item, str.length)
  })
  return { text, points }
}

/** Ein Zeichen bleibt ein Zeichen, sonst stimmten die Stellen nicht mehr. */
function foldCase(char: string): string {
  const lower = char.toLowerCase()
  return lower.length === char.length ? lower : char
}

export function findMatches({ text, points }: IndexedText, query: string): TextMatch[] {
  const wanted = [...query.trim().replace(/\s+/g, ' ')].map(foldCase).join('')
  if (!wanted) return []
  const matches: TextMatch[] = []
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
    const start = points[at]
    const last = points[at + wanted.length - 1]
    if (start && last) matches.push({ start, end: { item: last.item, offset: last.offset + 1 } })
  }
  return matches
}
