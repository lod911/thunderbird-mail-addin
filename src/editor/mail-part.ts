/**
 * Was neben dem Text zur Mail gehört (Kopfzeilen, Anhänge). Jeder Teil schreibt sich laufend ins
 * Verfassen-Fenster und muss vor dem Senden vollständig dort stehen.
 */
export interface MailPart {
  /** Seit dem Öffnen bzw. dem letzten Entwurf geändert */
  isModified: boolean
  /** Fehlt im Verfassen-Fenster noch etwas? */
  readonly isPending: boolean
  /** Schreibt, was noch aussteht; liefert sonst, was gegen das Senden spricht */
  prepareSend(): Promise<string | null>
}
