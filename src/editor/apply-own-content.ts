import { compareTransfer, type TransferComparison } from '../core/content/compare-transfer'
import { normalizeHtmlDocument } from '../core/content/html-document'
import { joinMailBody } from '../core/content/join-mail-body'
import type { ComposeBody } from '../platform/compose'

export interface ApplyDependencies {
  applyComposeBody(composeTabId: number, html: string): Promise<void>
  loadComposeBody(composeTabId: number): Promise<ComposeBody>
  closeCurrentWindow(): Promise<void>
}

export interface ApplyRequest {
  composeTabId: number
  /** Mailtext, aus dem der Editor geladen wurde; liefert Kopf und Original-Mail */
  loadedHtml: string
  /** Letzter Stand des Verfassen-Fensters, den der Editor kennt (geladen oder selbst geschrieben) */
  knownHtml: string
  ownContent: string
  /** Original-Mail, falls sie einen neuen Antwortkopf hat; sonst gilt die geladene */
  originalMail?: string | null
  /** Änderungen im Verfassen-Fenster bewusst überschreiben */
  overwrite: boolean
}

export type ApplyResult =
  /** Der Mailtext wurde im Verfassen-Fenster geändert; nichts geschrieben */
  | { status: 'conflict' }
  | {
      status: 'applied'
      /** Geschriebener Mailtext */
      sentHtml: string
      /** Von Thunderbird zurückgelesener Mailtext */
      currentHtml: string
      /** Gesendet vs. von Thunderbird zurückgelesen (Prüfpunkt 1) */
      comparison: TransferComparison
    }

/**
 * «Übernehmen»: eigenen Text in den geladenen Mailtext einsetzen, zurückschreiben,
 * zur Kontrolle wieder lesen und vergleichen. Nur bei identischer Übertragung
 * schliesst sich der Editor; sonst bleibt er offen, damit nichts verloren geht.
 * Hat sich der Mailtext seit dem Laden geändert, wird ohne `overwrite` nichts geschrieben.
 */
export async function applyOwnContent(
  { composeTabId, loadedHtml, knownHtml, ownContent, originalMail, overwrite }: ApplyRequest,
  deps: ApplyDependencies,
): Promise<ApplyResult> {
  if (!overwrite) {
    const current = await deps.loadComposeBody(composeTabId)
    if (!compareNormalized(knownHtml, current.html ?? '').identical) return { status: 'conflict' }
  }
  const sentHtml = joinMailBody(loadedHtml, ownContent, originalMail)
  await deps.applyComposeBody(composeTabId, sentHtml)
  const currentHtml = (await deps.loadComposeBody(composeTabId)).html ?? ''
  const comparison = compareNormalized(sentHtml, currentHtml)
  if (comparison.identical) await deps.closeCurrentWindow()
  return { status: 'applied', sentHtml, currentHtml, comparison }
}

export const isSameBody = (a: string, b: string) => compareNormalized(a, b).identical

/** Beide Seiten in derselben Schreibweise vergleichen: Thunderbird serialisiert anders als wir. */
function compareNormalized(expected: string, actual: string): TransferComparison {
  return compareTransfer(normalizeHtmlDocument(expected), normalizeHtmlDocument(actual))
}
