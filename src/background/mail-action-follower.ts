import { type FolderPlace, followFolder, isMoveToTrash } from '../core/mail-actions/follow-folder'
import type { MailAction } from '../core/mail-actions/mail-actions'

/** Kürzer als die Frist für einen Klick: Hängt eine Änderung, kommt die nächste noch dran. */
const CHANGE_TIMEOUT_MS = 5000

interface FollowerOps {
  changeActions(change: (actions: MailAction[]) => MailAction[] | null): Promise<void>
  loadTrashPaths(accountId: string): Promise<string[]>
}

/** Führt die gespeicherten Zielordner nach, wenn der User Ordner umbenennt oder verschiebt. */
export class MailActionFollower {
  // In der Reihenfolge der Meldungen: Ein Ordner kann mehrmals nacheinander umbenannt werden
  private previous: Promise<unknown> = Promise.resolve()
  private readonly pending = new Set<Promise<void>>()
  private hasFailed = false

  constructor(private readonly ops: FollowerOps) {}

  folderChanged(from: FolderPlace, to: FolderPlace): Promise<void> {
    const change = this.previous.then(() => this.followInTime(from, to))
    this.pending.add(change)
    const done = () => this.pending.delete(change)
    this.previous = change.then(done, done)
    return change
  }

  /**
   * Wartet, bis alles Gemeldete gespeichert ist oder eine Änderung misslang. Vorher kann ein
   * gespeicherter Pfad schon einem anderen Ordner gehören; danach sagt es `areTargetsCurrent`.
   */
  async settled(): Promise<void> {
    // Den Fehler bekommt, wer die Änderung gemeldet hat
    await Promise.all(this.pending).catch(() => undefined)
  }

  /** Nach einer misslungenen Änderung kann jeder gespeicherte Pfad einem anderen Ordner gehören. */
  areTargetsCurrent(): boolean {
    return !this.hasFailed
  }

  private async followInTime(from: FolderPlace, to: FolderPlace): Promise<void> {
    const abandon = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abandon.abort()
        reject(new Error('Das Nachführen eines Zielordners dauert zu lange'))
      }, CHANGE_TIMEOUT_MS)
    })
    try {
      await Promise.race([this.follow(from, to, abandon.signal), timeout])
    } catch (error) {
      this.hasFailed = true
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  private async follow(from: FolderPlace, to: FolderPlace, abandoned: AbortSignal): Promise<void> {
    // Der alte Pfad bleibt: Holt der User den Ordner zurück, stimmt er wieder
    const trashPaths = await this.ops.loadTrashPaths(to.accountId)
    if (isMoveToTrash(from.folderPath, to.folderPath, trashPaths)) return
    // Erst hier prüfen: Auch das Warten auf den Speicher kann zu lange gedauert haben
    await this.ops.changeActions((actions) =>
      abandoned.aborted ? null : followFolder(actions, from, to),
    )
  }
}
