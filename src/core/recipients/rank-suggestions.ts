import type { Recipient } from './recipient'

/** Vergleichsform eines Texts; `starts`/`ends` führen jedes Zeichen auf das Original zurück. */
interface Folded {
  text: string
  starts: number[]
  ends: number[]
}

interface Match {
  start: number
  end: number
}

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue' }

/**
 * Klein geschrieben und ohne Akzente, in beiden üblichen Schreibweisen der Umlaute: «Müller» soll
 * mit «muller» und mit «mueller» gefunden werden.
 */
function fold(text: string): Folded[] {
  return [false, true].map((isSpelledOut) => {
    const folded: Folded = { text: '', starts: [], ends: [] }
    let position = 0
    for (const char of text) {
      const lower = char.toLowerCase()
      const plain = ((isSpelledOut && UMLAUTS[lower]) || lower)
        .replaceAll('ß', 'ss')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
      folded.text += plain
      for (let i = 0; i < plain.length; i++) {
        folded.starts.push(position)
        folded.ends.push(position + char.length)
      }
      position += char.length
    }
    return folded
  })
}

const foldText = (text: string) => fold(text.normalize('NFC'))

/** Je Eintrag nur einmal umgeformt: Bei Tausenden von Kontakten bremste es sonst jede Taste. */
const foldedRecipients = new WeakMap<Recipient, { name: Folded[]; email: Folded[] }>()

function foldRecipient(recipient: Recipient) {
  let folded = foldedRecipients.get(recipient)
  if (!folded) {
    const email = recipient.kind === 'address' ? recipient.email.trim() : ''
    folded = { name: foldText(recipient.name.trim()), email: foldText(email) }
    foldedRecipients.set(recipient, folded)
  }
  return folded
}

/** Wörter der Eingabe in allen Vergleichsformen; Satzzeichen aus «Muster, Anna <an» zählen nicht. */
const splitQuery = (query: string): string[][] =>
  query
    .split(/[\s,;"<>]+/)
    .filter(Boolean)
    .map((word) => foldText(word).map(({ text }) => text))

function findMatch(
  texts: Folded[],
  words: string[],
  accepts: (text: string, index: number) => boolean,
): Match | null {
  for (const { text, starts, ends } of texts) {
    for (const word of words) {
      if (!word) continue
      for (let index = text.indexOf(word); index !== -1; index = text.indexOf(word, index + 1)) {
        if (!accepts(text, index)) continue
        return { start: starts[index] ?? 0, end: ends[index + word.length - 1] ?? 0 }
      }
    }
  }
  return null
}

const isTextStart = (_text: string, index: number) => index === 0
const isWordStart = (text: string, index: number) =>
  index === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(index - 1))
const isAnywhere = () => true

/** 0 = bester Rang, null = kein Treffer. Bei mehreren Wörtern zählt das schwächste. */
function rank(name: Folded[], email: Folded[], words: string[][]): number | null {
  const wholeName = words[0]?.map((_, variant) => words.map((word) => word[variant]).join(' '))
  if (wholeName && findMatch(name, wholeName, isTextStart)) return 0
  let weakest = 1
  for (const word of words) {
    if (findMatch(name, word, isWordStart)) continue
    if (findMatch(email, word, isTextStart)) weakest = Math.max(weakest, 2)
    else if (findMatch(name, word, isAnywhere) || findMatch(email, word, isAnywhere)) weakest = 3
    else return null
  }
  return weakest
}

/** Eindeutiger Schlüssel; null bei einem Kontakt ohne Adresse, an den niemand schreiben kann. */
export function recipientKey(recipient: Recipient): string | null {
  if (recipient.kind === 'mailingList') return `list:${recipient.id}`
  const email = recipient.email.trim().toLowerCase()
  return email ? `address:${email}` : null
}

const collator = new Intl.Collator('de-CH')
const displayName = (recipient: Recipient) =>
  recipient.name.trim() || (recipient.kind === 'address' ? recipient.email : '')

/** Passende Kontakte und Verteilerlisten, bester Treffer zuerst, ohne schon Eingetragene. */
export function rankSuggestions(
  query: string,
  candidates: readonly Recipient[],
  existing: readonly Recipient[],
  max = 8,
): Recipient[] {
  const words = splitQuery(query)
  if (words.length === 0) return []
  const excluded = new Set(existing.map(recipientKey))
  const found = new Map<string, { recipient: Recipient; rank: number }>()
  for (const recipient of candidates) {
    const key = recipientKey(recipient)
    if (!key || excluded.has(key)) continue
    const { name, email } = foldRecipient(recipient)
    const itsRank = rank(name, email, words)
    if (itsRank === null) continue
    const other = found.get(key)
    // Dieselbe Adresse in zwei Adressbüchern: Der Eintrag mit Namen sagt mehr aus
    const isBetter =
      !other ||
      itsRank < other.rank ||
      (itsRank === other.rank && !other.recipient.name.trim() && recipient.name.trim() !== '')
    if (isBetter) found.set(key, { recipient, rank: itsRank })
  }
  return [...found.values()]
    .sort(
      (a, b) =>
        a.rank - b.rank || collator.compare(displayName(a.recipient), displayName(b.recipient)),
    )
    .slice(0, max)
    .map(({ recipient }) => recipient)
}

export interface TextPart {
  text: string
  isMatch: boolean
}

/** Zerlegt einen angezeigten Text in getroffene und übrige Stellen, zum Hervorheben. */
export function highlightParts(query: string, text: string): TextPart[] {
  const original = text.normalize('NFC')
  const folded = fold(original)
  const matches = splitQuery(query)
    .map((word) => findMatch(folded, word, isWordStart) ?? findMatch(folded, word, isAnywhere))
    .filter((match) => match !== null)
    .sort((a, b) => a.start - b.start)
  const parts: TextPart[] = []
  let position = 0
  const add = (end: number, isMatch: boolean) => {
    if (end <= position) return
    const text = original.slice(position, end)
    const last = parts.at(-1)
    if (last?.isMatch === isMatch) last.text += text
    else parts.push({ text, isMatch })
    position = end
  }
  for (const { start, end } of matches) {
    add(start, false)
    add(end, true)
  }
  add(original.length, false)
  return parts
}
