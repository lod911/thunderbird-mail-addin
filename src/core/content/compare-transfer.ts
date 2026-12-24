/** Ergebnis des Übertragungs-Vergleichs (Diagnose für Prüfpunkt 1) */
export type TransferComparison =
  | { identical: true }
  | { identical: false; offset: number; expectedExcerpt: string; actualExcerpt: string }

const CONTEXT_CHARS = 40

function excerpt(text: string, offset: number): string {
  const start = Math.max(0, offset - CONTEXT_CHARS)
  const end = Math.min(text.length, offset + 1 + CONTEXT_CHARS)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

/** Vergleicht das gesendete mit dem von Thunderbird zurückgelesenen HTML. */
export function compareTransfer(expected: string, actual: string): TransferComparison {
  if (expected === actual) return { identical: true }
  let offset = 0
  while (offset < expected.length && expected[offset] === actual[offset]) offset++
  return {
    identical: false,
    offset,
    expectedExcerpt: excerpt(expected, offset),
    actualExcerpt: excerpt(actual, offset),
  }
}
