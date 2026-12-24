import type { Command } from './registry'

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

/**
 * Wie gut passt ein Suchwort auf ein Wort? Gleicher Anfang ist am besten, dann enthalten,
 * dann die Buchstaben in richtiger Reihenfolge («tbl» → «Tabelle»). 0 = passt nicht.
 */
function scoreWord(part: string, word: string): number {
  if (word === part) return 100
  if (word.startsWith(part)) return 80 - Math.min(20, word.length - part.length)
  const index = word.indexOf(part)
  if (index > 0) return 45 - Math.min(20, index)
  // Reihenfolge der Buchstaben, beginnend mit dem ersten: sonst passt fast alles
  if (part.length < 2 || word[0] !== part[0]) return 0
  let position = 0
  for (const char of part) {
    position = word.indexOf(char, position) + 1
    if (position === 0) return 0
  }
  return Math.max(5, 30 - (position - part.length) * 2)
}

/** Bewertet einen Befehl; jedes Suchwort muss irgendwo passen. */
export function scoreCommand(
  query: string,
  { label, keywords = [] }: { label: string; keywords?: readonly string[] },
): number {
  const split = (text: string) =>
    normalize(text)
      .split(/[^\da-z]+/)
      .filter(Boolean)
  const parts = split(query)
  if (parts.length === 0) return 1
  const labelWords = split(label)
  const extraWords = keywords.flatMap(split)
  let total = 0
  for (const part of parts) {
    const best = Math.max(
      0,
      ...labelWords.map((word) => scoreWord(part, word)),
      ...extraWords.map((word) => scoreWord(part, word) * 0.8),
    )
    if (best === 0) return 0
    total += best
  }
  // Kürzere Beschriftungen sind das genauere Ergebnis
  return total / parts.length - labelWords.length
}

export interface SearchOptions<Context> {
  recent: readonly string[]
  /** Passt der Befehl gerade (z. B. Tabellenbefehl, während der Cursor in einer Tabelle steht)? */
  isRelevant(command: Command<Context>): boolean
}

/** Trefferliste der Befehlspalette, bester Treffer zuerst. */
export function searchCommands<Context>(
  commands: readonly Command<Context>[],
  query: string,
  { recent, isRelevant }: SearchOptions<Context>,
): Command<Context>[] {
  return commands
    .map((command, index) => {
      const score = scoreCommand(query, command)
      const recentIndex = recent.indexOf(command.id)
      const bonus = (recentIndex === -1 ? 0 : 12 - recentIndex) + (isRelevant(command) ? 15 : 0)
      return { command, index, score: score > 0 ? score + bonus : Number.NEGATIVE_INFINITY }
    })
    .filter(({ score }) => score > Number.NEGATIVE_INFINITY)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ command }) => command)
}
