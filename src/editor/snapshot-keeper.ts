import { type DraftSnapshot, previewText } from '../core/content/snapshots'

interface SnapshotKeeperOptions {
  id: string
  subject: string
  store(snapshot: DraftSnapshot): Promise<void>
  remove(ids: readonly string[]): Promise<void>
  delayMs?: number
}

const DELAY_MS = 1000

/** Sichert den Stand des Editors beim Schreiben, höchstens einmal pro Sekunde. */
export class SnapshotKeeper {
  readonly #options: SnapshotKeeperOptions
  #html: string | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  // Nacheinander, damit ein spätes Sichern das Löschen nicht überholt
  #queue: Promise<void> = Promise.resolve()
  #isDiscarded = false

  constructor(options: SnapshotKeeperOptions) {
    this.#options = options
  }

  changed(html: string): void {
    if (this.#isDiscarded) return
    this.#html = html
    this.#timer ??= setTimeout(() => this.flush(), this.#options.delayMs ?? DELAY_MS)
  }

  /** Sichert sofort, was noch aussteht. */
  flush(): void {
    clearTimeout(this.#timer)
    this.#timer = undefined
    const html = this.#html
    this.#html = null
    if (html === null) return
    const { id, subject, store } = this.#options
    const snapshot = { id, savedAt: Date.now(), subject, html, preview: previewText(html) }
    this.#enqueue(() => store(snapshot))
  }

  /** Übernommen oder bewusst verworfen: Der Zwischenstand wird nicht mehr gebraucht. */
  async discard(): Promise<void> {
    this.#isDiscarded = true
    clearTimeout(this.#timer)
    const { id, remove } = this.#options
    this.#enqueue(() => remove([id]))
    await this.#queue
  }

  #enqueue(task: () => Promise<void>): void {
    this.#queue = this.#queue.then(task).catch((error: unknown) => {
      console.error('[Mail-Editor] Zwischenstand konnte nicht gesichert werden', error)
    })
  }
}
