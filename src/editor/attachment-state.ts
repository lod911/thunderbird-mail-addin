import type { Attachment } from '../platform/attachments'
import { createInOrder } from './in-order'
import type { MailPart } from './mail-part'

/** Verbindung zum Verfassen-Fenster; in Tests eine Attrappe. */
export interface AttachmentPort {
  list(): Promise<Attachment[]>
  add(file: File): Promise<Attachment>
  remove(id: number): Promise<void>
  /** Inhalt, der auch ohne Verfassen-Fenster erhalten bleibt */
  load(id: number): Promise<File>
}

/** Ein Anhang, wie ihn der Kopfbereich zeigt. */
export interface AttachmentEntry {
  key: string
  name: string
  size: number | null
  status: 'attached' | 'adding' | 'failed'
}

interface Upload {
  key: string
  file: File
  hasFailed: boolean
}

/** Zum Weiterverwenden in einer neuen Mail; `missing` nennt, was sich nicht mehr lesen lässt. */
export interface CollectedFiles {
  files: File[]
  missing: string[]
}

/**
 * Anhänge der offenen Mail. Massgebend ist immer die Liste von Thunderbird; dazu kommt, was der
 * Editor noch anhängen oder entfernen muss. Gescheitertes bleibt bis zum nächsten Versuch stehen.
 */
export class AttachmentState implements MailPart {
  isModified = false
  private listed: readonly Attachment[]
  private uploads: Upload[] = []
  private readonly removing = new Set<number>()
  /** Inhalte für den Fall, dass das Verfassen-Fenster verschwindet; null = nicht lesbar */
  private readonly files = new Map<number, Promise<File | null>>()
  private isKeepingCopies = false
  private isWriting = false
  private isRefreshQueued = false
  private uploadCount = 0
  /** Schlüssel eigener Uploads: Der Eintrag bleibt derselbe, wenn die Datei angehängt ist */
  private readonly keys = new Map<number, string>()
  private readonly port: AttachmentPort
  // Eigene Warteschlange: Eine grosse Datei soll Text und Kopfzeilen nicht aufhalten
  private readonly inOrder = createInOrder()
  private readonly listeners = new Set<() => void>()

  constructor(listed: readonly Attachment[], port: AttachmentPort) {
    this.listed = listed
    this.port = port
  }

  subscribe(listener: () => void): void {
    this.listeners.add(listener)
  }

  get entries(): AttachmentEntry[] {
    const uploads = this.uploads.map(
      ({ key, file: { name, size }, hasFailed }): AttachmentEntry => ({
        key,
        name,
        size,
        status: hasFailed ? 'failed' : 'adding',
      }),
    )
    return [
      // Zuvorderst, damit es auch bei vielen Anhängen zu sehen ist
      ...uploads.filter(({ status }) => status === 'failed'),
      ...this.remaining.map(
        ({ id, name, size }): AttachmentEntry => ({
          key: this.keyOf(id),
          name,
          size,
          status: 'attached',
        }),
      ),
      ...uploads.filter(({ status }) => status === 'adding'),
    ]
  }

  get isPending(): boolean {
    return this.isWriting || this.uploads.length + this.removing.size > 0
  }

  add(files: readonly File[]): void {
    if (files.length === 0) return
    const added = files.map((file) => ({
      key: `neu ${this.uploadCount++}`,
      file,
      hasFailed: false,
    }))
    this.uploads = [...this.uploads, ...added]
    this.changed()
  }

  remove(key: string): void {
    const attached = this.attachedAs(key)
    if (attached) this.removing.add(attached.id)
    // Ist die Datei gerade unterwegs, entfernt sie `upload` gleich nach dem Anhängen
    else this.uploads = this.uploads.filter((upload) => upload.key !== key)
    this.changed()
  }

  /** Thunderbird meldet eine Änderung, auch jede des Editors. */
  composeChanged(): void {
    if (this.isRefreshQueued) return
    this.isRefreshQueued = true
    this.inOrder(() => {
      this.isRefreshQueued = false
      return this.refresh()
    }).catch(report('Anhänge konnten nicht gelesen werden'))
  }

  /** Schreibt alles, was noch aussteht. Wirft, wenn das nicht gelingt. */
  flush(): Promise<void> {
    return this.inOrder(async () => {
      this.isWriting = true
      try {
        await this.writePending()
      } finally {
        this.isWriting = false
      }
    })
  }

  async prepareSend(): Promise<string | null> {
    try {
      await this.flush()
      return null
    } catch (error) {
      report('Anhänge nicht vollständig')(error)
      const failed = this.uploads.find(({ hasFailed }) => hasFailed)
      return failed
        ? `Die Mail wurde nicht gesendet: «${failed.file.name}» liess sich nicht anhängen. Entferne die Datei oder versuch es nochmals.`
        : 'Die Mail wurde nicht gesendet: Die Anhänge liessen sich nicht in die Mail schreiben. Versuch es nochmals.'
    }
  }

  /**
   * Hält ab jetzt den Inhalt aller Anhänge bereit, die nicht aus diesem Editor stammen, etwa bei
   * einer Weiterleitung. Ist das Verfassen-Fenster einmal zu, gibt Thunderbird ihn nicht mehr her.
   */
  keepCopies(): void {
    this.isKeepingCopies = true
    for (const { id } of this.listed) {
      if (this.files.has(id)) continue
      const copy = this.port.load(id).catch((error: unknown) => {
        report('Inhalt eines Anhangs nicht lesbar')(error)
        return null
      })
      this.files.set(id, copy)
    }
  }

  /** Inhalt eines Eintrags zum Ansehen; null, wenn er sich nicht lesen lässt. */
  async fileOf(key: string): Promise<File | null> {
    const upload = this.uploads.find((entry) => entry.key === key)
    if (upload) return upload.file
    const attached = this.attachedAs(key)
    if (!attached) return null
    const copy = this.files.get(attached.id)
    if (copy) return copy
    return this.port.load(attached.id).catch((error: unknown) => {
      report('Inhalt eines Anhangs nicht lesbar')(error)
      return null
    })
  }

  async collectFiles(): Promise<CollectedFiles> {
    const contents = await Promise.all([
      ...this.remaining.map(async ({ id, name }) => ({ name, file: await this.files.get(id) })),
      ...this.uploads.map(({ file }) => ({ name: file.name, file })),
    ])
    const files: File[] = []
    const missing: string[] = []
    for (const { name, file } of contents) {
      if (file && (await isReadable(file))) files.push(file)
      else missing.push(name)
    }
    return { files, missing }
  }

  private get remaining(): Attachment[] {
    return this.listed.filter(({ id }) => !this.removing.has(id))
  }

  private keyOf(id: number): string {
    return this.keys.get(id) ?? `${id}`
  }

  private attachedAs(key: string): Attachment | undefined {
    return this.remaining.find(({ id }) => this.keyOf(id) === key)
  }

  private changed(): void {
    this.isModified = true
    this.show()
    this.flush().catch(report('Anhänge konnten noch nicht geschrieben werden'))
  }

  private show(): void {
    for (const listener of this.listeners) listener()
  }

  private async writePending(): Promise<void> {
    for (const upload of this.uploads) {
      // Während die vorherigen unterwegs waren, kann der User sie schon entfernt haben
      if (this.uploads.includes(upload)) await this.upload(upload)
    }
    const removing = [...this.removing]
    for (const id of removing) {
      await this.port.remove(id).catch(report('Anhang nicht entfernt'))
    }
    await this.refresh()
    // Erst die neue Liste zeigt es: Was schon weg war, liess sich auch nicht mehr entfernen
    const isRemovalMissing = removing.some((id) => this.removing.has(id))
    if (isRemovalMissing || this.uploads.some(({ hasFailed }) => hasFailed)) {
      throw new Error('Nicht alle Änderungen an den Anhängen sind in der Mail.')
    }
  }

  private async upload(upload: Upload): Promise<void> {
    upload.hasFailed = false
    this.show()
    try {
      // Ordner und inzwischen gelöschte Dateien hängte Thunderbird ohne Fehler leer an
      if (!(await isReadable(upload.file))) throw new Error(`Nicht lesbar: ${upload.file.name}`)
      const added = await this.port.add(upload.file)
      this.files.set(added.id, Promise.resolve(upload.file))
      this.keys.set(added.id, upload.key)
      if (this.uploads.includes(upload)) {
        this.uploads = this.uploads.filter((other) => other !== upload)
        this.listed = [...this.listed, added]
      } else this.removing.add(added.id)
    } catch (error) {
      upload.hasFailed = true
      report('Datei nicht angehängt')(error)
    }
    this.show()
  }

  private async refresh(): Promise<void> {
    const listed = await this.port.list()
    this.listed = listed
    for (const id of this.removing) {
      if (!listed.some((attachment) => attachment.id === id)) this.removing.delete(id)
    }
    if (this.isKeepingCopies) this.keepCopies()
    this.show()
  }
}

const isReadable = (file: File): Promise<boolean> =>
  file
    .slice(0, 1)
    .arrayBuffer()
    .then(
      () => true,
      () => false,
    )

const report = (what: string) => (error: unknown) => console.error(`[Mail-Editor] ${what}`, error)
