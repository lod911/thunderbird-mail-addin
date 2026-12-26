// Tab im Kopfbereich: von Feld zu Feld und nach dem Betreff direkt in den Text. Knöpfe dazwischen
// («Optionen», «Cc», «Bcc», «Anhang») und die Leisten mit den Formatierungen überspringt Tab
// vorwärts; rückwärts mit Umschalt+Tab und mit der Maus bleibt alles erreichbar.

/** Die Felder, die man beim Schreiben einer Mail der Reihe nach ausfüllt */
const FIELDS = '.mail-header :is(select, input[type="text"])'

/**
 * Richtet die Reihenfolge ein; liefert das Aufräumen. `focusText` setzt den Fokus in den Text.
 *
 * Der Sprung hängt am Fokus, nicht an der Taste: Die Felder für Empfänger verbrauchen Tab
 * manchmal selbst (Vorschlag übernehmen), und dann soll nichts springen.
 */
export function attachTabOrder(root: HTMLElement, focusText: () => void): () => void {
  let tabbedFrom: Element | null = null

  const onKeyDown = (event: KeyboardEvent) => {
    const isPlainTab =
      event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
    const from = document.activeElement
    tabbedFrom = isPlainTab && from?.matches(FIELDS) ? from : null
    // Der Fokus wechselt noch in diesem Tastendruck oder gar nicht
    if (tabbedFrom) setTimeout(() => (tabbedFrom = null))
  }
  const onFocusIn = (event: FocusEvent) => {
    const from = tabbedFrom
    tabbedFrom = null
    const target = event.target
    if (!from || !(target instanceof Element) || target.matches(FIELDS)) return
    const fields = [...root.querySelectorAll<HTMLElement>(FIELDS)]
    const next = fields[fields.indexOf(from as HTMLElement) + 1]
    if (next) next.focus()
    else focusText()
  }

  window.addEventListener('keydown', onKeyDown, true)
  root.addEventListener('focusin', onFocusIn)
  return () => {
    window.removeEventListener('keydown', onKeyDown, true)
    root.removeEventListener('focusin', onFocusIn)
  }
}
