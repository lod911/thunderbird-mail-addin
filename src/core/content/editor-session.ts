import type { Settings } from '../settings/settings'
import { cleanStart, fontStackOf, removeDefaults } from './bulletproof'
import { type MailHeader, replaceReplyHeader } from './reply-header'
import { type SplitMailBody, splitMailBody } from './split-mail-body'

/** Alles, was eine Editor-Sitzung über ihr Verfassen-Fenster weiss (nur im Speicher). */
export interface EditorSession extends SplitMailBody {
  /** Eigener Text genau so, wie er geladen wurde; ohne Änderung kommt er so zurück */
  rawOwnContent?: string
}

/**
 * Bereitet den Mailtext zum Bearbeiten auf: eigener Text ohne ergänzte Standardwerte und
 * ohne geerbte Formate, Original-Mail mit Antwortkopf im Outlook-Stil (falls gewünscht).
 * `header` sind die Kopfdaten der Original-Mail; null, wenn es keine gibt.
 */
export function createEditorSession(
  bodyHtml: string,
  settings: Settings,
  header: MailHeader | null = null,
): EditorSession {
  const { ownContent, originalMail, ...rest } = splitMailBody(bodyHtml)
  return {
    ...rest,
    rawOwnContent: ownContent,
    ownContent: cleanStart(removeDefaults(ownContent, settings)),
    originalMail:
      originalMail && header && settings.replyHeader
        ? replaceReplyHeader(originalMail, header, fontStackOf(settings.font))
        : originalMail,
  }
}

/** Sitzung für die Signatur einer Identität; es gibt keine Original-Mail. */
export const createSignatureSession = (html: string, settings: Settings): EditorSession => ({
  rawOwnContent: html,
  ownContent: cleanStart(removeDefaults(html, settings)),
  signature: null,
  originalMail: null,
  originalPosition: null,
})
