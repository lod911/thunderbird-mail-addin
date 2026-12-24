import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useEffect, useMemo, useState } from 'preact/hooks'
import {
  findMatches,
  type IndexedText,
  indexText,
  type TextMatch,
} from '../../../core/attachments/text-search'

export interface PageMatch {
  page: number
  match: TextMatch
}

export interface SearchResult {
  /** Wonach gesucht wurde; hinkt der Eingabe kurz nach */
  query: string
  matches: readonly PageMatch[]
  isDone: boolean
}

const EMPTY: SearchResult = { query: '', matches: [], isDone: true }
const TYPING_MS = 200
/** So oft zeigen, was schon gefunden ist */
const PAGES_PER_REPORT = 20

/** Sucht im ganzen PDF, Seite um Seite; der Text jeder Seite wird nur einmal gelesen. */
export function usePdfSearch(doc: PDFDocumentProxy, query: string): SearchResult {
  const [result, setResult] = useState<SearchResult>(EMPTY)
  const texts = useMemo(() => new Map<number, Promise<IndexedText>>(), [doc])

  useEffect(() => {
    if (!query.trim()) {
      setResult(EMPTY)
      return
    }
    let isCurrent = true
    const textOf = (page: number) => {
      const text = texts.get(page) ?? readText(doc, page)
      texts.set(page, text)
      return text
    }
    const search = async () => {
      const matches: PageMatch[] = []
      for (let page = 1; page <= doc.numPages; page++) {
        const found = findMatches(await textOf(page), query)
        if (!isCurrent) return
        matches.push(...found.map((match) => ({ page, match })))
        if (page % PAGES_PER_REPORT === 0) {
          setResult({ query, matches: [...matches], isDone: false })
        }
      }
      setResult({ query, matches, isDone: true })
    }
    const timer = setTimeout(() => {
      search().catch((error: unknown) => {
        console.error('[Mail-Editor] Suche im PDF gescheitert', error)
      })
    }, TYPING_MS)
    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [doc, query, texts])

  return result
}

async function readText(doc: PDFDocumentProxy, number: number): Promise<IndexedText> {
  const page = await doc.getPage(number)
  const { items } = await page.getTextContent()
  // Dieselbe Reihenfolge wie `textDivs` der Textebene: nur Einträge mit Text
  return indexText(items.filter((item) => 'str' in item))
}
