/** Führt eine Aufgabe erst aus, wenn alle vorherigen fertig sind. */
export type InOrder = <T>(task: () => Promise<T>) => Promise<T>

/**
 * Warteschlange für alles, was ins Verfassen-Fenster schreibt: Überholten sich Mailtext und
 * Absenderwechsel, gälte die Mail fälschlich als von aussen geändert. Eine gescheiterte Aufgabe
 * hält die nächsten nicht auf.
 */
export function createInOrder(): InOrder {
  let last: Promise<unknown> = Promise.resolve()
  return (task) => {
    const result = last.then(task)
    last = result.catch(() => undefined)
    return result
  }
}
