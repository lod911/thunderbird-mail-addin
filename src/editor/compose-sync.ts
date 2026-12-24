const PAUSE_MS = 1000
const MAX_DELAY_MS = 10_000

/**
 * Hält das versteckte Verfassen-Fenster auf dem Stand des Editors. Verschwindet der Editor oder
 * fragt Thunderbird etwas zur Mail, ist sie dort vollständig.
 */
export class ComposeSync {
  readonly #write: (html: string) => Promise<void>
  #written: string
  #next: string | null = null
  #lastRun = Number.NEGATIVE_INFINITY
  #timer: ReturnType<typeof setTimeout> | undefined
  #isPaused = false
  // Nacheinander, damit ein älterer Stand einen neueren nicht überholt
  #queue: Promise<void> = Promise.resolve()

  /** @param loaded Text, der schon im Verfassen-Fenster steht */
  constructor(write: (html: string) => Promise<void>, loaded: string) {
    this.#write = write
    this.#written = loaded
  }

  /** Steht im Editor etwas, das im Verfassen-Fenster noch fehlt? */
  get isPending(): boolean {
    return this.#next !== null
  }

  changed(html: string): void {
    // Gleicher Text wie dort: nur dann nichts zu tun, wenn auch nichts anderes unterwegs ist
    if (html === (this.#next ?? this.#written)) return
    this.rewrite(html)
  }

  /** Schreibt den Text auch dann nochmals, wenn er gleich ist: Dort hat ihn jemand geändert. */
  rewrite(html: string): void {
    this.#next = html
    this.#schedule()
  }

  /** Überträgt sofort, was noch aussteht. Wirft, wenn das nicht gelingt. */
  flush(): Promise<void> {
    clearTimeout(this.#timer)
    this.#lastRun = Date.now()
    const run = this.#queue.then(async () => {
      const html = this.#next
      if (html === null) return
      await this.#write(html)
      this.#written = html
      // Inzwischen weitergetippt: Der neuere Stand bleibt vorgemerkt
      if (this.#next === html) this.#next = null
    })
    this.#queue = run.catch(() => undefined)
    return run
  }

  /** Beim Senden darf niemand den Mailtext verändern. Wartet, bis Laufendes fertig ist. */
  async pause(): Promise<void> {
    this.#isPaused = true
    clearTimeout(this.#timer)
    await this.#queue
  }

  resume(): void {
    this.#isPaused = false
    if (this.isPending) this.#schedule()
  }

  #schedule(): void {
    if (this.#isPaused) return
    clearTimeout(this.#timer)
    // Die erste Änderung nach einer Ruhe geht sofort hinüber: Wird Thunderbird gleich danach
    // beendet, weiss es schon, dass es nach dem Speichern fragen muss
    const left = this.#lastRun + MAX_DELAY_MS - Date.now()
    this.#timer = setTimeout(
      () => {
        this.flush().catch((error: unknown) => {
          console.error('[Mail-Editor] Mail im Hintergrund nicht aktualisiert', error)
        })
      },
      Math.max(0, Math.min(PAUSE_MS, left)),
    )
  }
}
