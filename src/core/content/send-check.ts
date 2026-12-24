import { withFallbackFonts } from '../../editor-module/format/styles'
import type { SendCheckMode } from '../settings/settings'

export type Severity = 'error' | 'warning'

export interface CheckFinding {
  severity: Severity
  text: string
}

/** Breiter zeigen viele Clients (und jedes Handy) die Mail nur mit seitlichem Scrollen */
const MAX_TABLE_WIDTH = 700
const BIG_IMAGE_BYTES = 1_500_000
const MAX_IMAGE_BYTES = 8_000_000

/** Breite einer Tabelle aus ihren Angaben (ohne Darstellung, auch im Hintergrund nutzbar). */
export function declaredTableWidth(table: HTMLTableElement): number {
  const pixels = (element: Element) => {
    const style = /(?:^|;)\s*width:\s*([\d.]+)px/.exec(element.getAttribute('style') ?? '')?.[1]
    const attribute = element.getAttribute('width')
    return Number(style ?? (/^\d+$/.test(attribute ?? '') ? attribute : 0))
  }
  const rows = [...table.rows].map((row) =>
    // Innenabstand und Rahmen gehören nicht zur Breitenangabe
    [...row.cells].reduce((sum, cell) => sum + (pixels(cell) ? pixels(cell) + 21 : 0), 0),
  )
  return Math.max(pixels(table), ...rows)
}

const dataUrlBytes = (url: string) => Math.round(((url.length - url.indexOf(',')) * 3) / 4)

/** Prüft HTML, bevor es verschickt wird. Leere Liste = grün. */
export function checkMailHtml(root: ParentNode): CheckFinding[] {
  const findings: CheckFinding[] = []
  const add = (severity: Severity, text: string) => {
    if (!findings.some((finding) => finding.text === text)) findings.push({ severity, text })
  }
  for (const element of root.querySelectorAll(
    'script, iframe, form, object, embed, video, audio',
  )) {
    add(
      'error',
      `<${element.tagName.toLowerCase()}> wird von Mail-Programmen entfernt oder als gefährlich eingestuft.`,
    )
  }
  if (root.querySelector('style')) {
    add('warning', 'Zentrale Stile (<style>) gehen bei manchen Empfängern verloren.')
  }
  for (const table of root.querySelectorAll<HTMLTableElement>('table:not([role])')) {
    const width = declaredTableWidth(table)
    const scrolls = /overflow-x:\s*auto/.test(table.parentElement?.getAttribute('style') ?? '')
    if (width > MAX_TABLE_WIDTH && !scrolls) {
      add(
        'warning',
        `Eine Tabelle ist etwa ${width} Pixel breit; auf dem Handy wird sie abgeschnitten oder winzig.`,
      )
    }
  }
  let total = 0
  for (const image of root.querySelectorAll('img')) {
    const src = image.getAttribute('src') ?? ''
    if (src.startsWith('data:')) {
      const bytes = dataUrlBytes(src)
      total += bytes
      if (bytes > BIG_IMAGE_BYTES) {
        add('warning', `Ein Bild ist ${formatBytes(bytes)} gross.`)
      }
    } else if (/^(file|moz-extension|blob):/i.test(src)) {
      add('error', 'Ein Bild liegt nur auf deinem Computer; Empfänger sehen es nicht.')
    } else if (/^https?:/i.test(src)) {
      add('warning', 'Ein Bild wird aus dem Internet geladen; viele Empfänger sehen es nicht.')
    }
  }
  if (total > MAX_IMAGE_BYTES) {
    add(
      'error',
      `Die Bilder sind zusammen ${formatBytes(total)} gross; die Mail kann abgewiesen werden.`,
    )
  }
  for (const element of root.querySelectorAll('[style]')) {
    const style = element.getAttribute('style') ?? ''
    const family = /font-family:\s*([^;]+)/i.exec(style)?.[1]?.trim()
    if (family && withFallbackFonts(family) !== family && !/,/.test(family)) {
      add('warning', `Die Schrift «${family.replace(/["']/g, '')}» hat keine Ersatzschrift.`)
    }
    if (/(?:^|;)\s*(position:\s*(absolute|fixed)|display:\s*(flex|grid))/i.test(style)) {
      add('warning', 'Frei positionierte Elemente werden nicht überall gleich dargestellt.')
    }
  }
  for (const link of root.querySelectorAll('a[href]')) {
    if (/^(javascript|file):/i.test(link.getAttribute('href') ?? '')) {
      add('error', 'Ein Link führt auf deinen Computer oder enthält ein Skript.')
    }
  }
  return findings
}

/**
 * Funde, die das Senden anhalten. Geprüft wird nur der eigene Text: An der zitierten
 * Original-Mail kann der Absender nichts ändern.
 */
export function findingsToAsk(ownHtml: string, mode: SendCheckMode): CheckFinding[] {
  if (mode === 'off') return []
  const findings = checkMailHtml(new DOMParser().parseFromString(ownHtml, 'text/html'))
  const mustAsk = findings.some(({ severity }) => mode === 'all' || severity === 'error')
  return mustAsk ? findings : []
}

export function formatBytes(bytes: number): string {
  return bytes >= 1_000_000
    ? `${(bytes / 1_000_000).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1000))} KB`
}

export type Light = 'green' | 'yellow' | 'red'

export function lightOf(findings: readonly CheckFinding[]): Light {
  if (findings.some(({ severity }) => severity === 'error')) return 'red'
  return findings.length > 0 ? 'yellow' : 'green'
}
