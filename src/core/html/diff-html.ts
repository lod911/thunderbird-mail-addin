import { diffLines, diffWordsWithSpace } from 'diff'
import { normalizeHtmlDocument } from '../content/html-document'
import { formatHtml } from './format-html'

/** Stück einer Zeile; `isChanged` hebt hervor, was sich innerhalb der Zeile unterscheidet. */
export interface DiffPart {
  text: string
  isChanged: boolean
}

export type DiffBlock =
  | { kind: 'same'; lines: string[] }
  | { kind: 'changed'; removed: DiffPart[][]; added: DiffPart[][] }

const TIMEOUT_MS = 1500
const DATA_URL = /(data:[\w/+.-]+;base64,)([\w+/=]{60,})/g

/**
 * Unterschiede zweier Mailtexte, zeilenweise in lesbarer Schreibweise. Leer, wenn sie sich nur in
 * Bilddaten unterscheiden.
 */
export function diffHtml(before: string, after: string): DiffBlock[] {
  const formatted = [before, after].map((html) => formatHtml(normalizeHtmlDocument(html)))
  if (formatted[0] !== formatted[1]) return diffText(formatted[0] ?? '', formatted[1] ?? '')
  // Lesbar gemacht sind sie gleich: Es geht um Leerraum oder das Drumherum der Mail
  return diffText(normalizeHtmlDocument(before), normalizeHtmlDocument(after))
}

function diffText(beforeText: string, afterText: string): DiffBlock[] {
  const before = `${shortenImages(beforeText)}\n`
  const after = `${shortenImages(afterText)}\n`
  if (before === after) return []
  const changes = diffLines(before, after, { timeout: TIMEOUT_MS }) ?? [
    { value: before, removed: true, added: false },
    { value: after, removed: false, added: true },
  ]
  const blocks: DiffBlock[] = []
  let removed: string[] = []
  let added: string[] = []
  const flush = () => {
    if (removed.length + added.length > 0) blocks.push(changedBlock(removed, added))
    removed = []
    added = []
  }
  for (const change of changes) {
    const lines = change.value.replace(/\n$/, '').split('\n')
    if (change.removed) removed.push(...lines)
    else if (change.added) added.push(...lines)
    else {
      flush()
      blocks.push({ kind: 'same', lines })
    }
  }
  flush()
  return blocks
}

function changedBlock(removed: string[], added: string[]): DiffBlock {
  const whole = (line: string): DiffPart[] => [{ text: line, isChanged: false }]
  // Nur bei gleich vielen Zeilen ist klar, welche zu welcher gehört
  if (removed.length !== added.length) {
    return { kind: 'changed', removed: removed.map(whole), added: added.map(whole) }
  }
  const pairs = removed.map((line, index) => {
    const other = added[index] ?? ''
    const words = diffWordsWithSpace(line, other, { timeout: TIMEOUT_MS })
    if (!words) return { removed: whole(line), added: whole(other) }
    return {
      removed: words.filter((word) => !word.added).map((w) => toPart(w.value, w.removed)),
      added: words.filter((word) => !word.removed).map((w) => toPart(w.value, w.added)),
    }
  })
  return {
    kind: 'changed',
    removed: pairs.map((pair) => pair.removed),
    added: pairs.map((pair) => pair.added),
  }
}

const toPart = (text: string, isChanged: boolean): DiffPart => ({ text, isChanged })

/** Eingebettete Bilder sind oft Megabytes gross: Anfang, Ende und Länge genügen. */
const shortenImages = (html: string) =>
  html.replace(
    DATA_URL,
    (_, start: string, data: string) =>
      `${start}${data.slice(0, 12)}…${data.slice(-12)} (${data.length} Zeichen)`,
  )
