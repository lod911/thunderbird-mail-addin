import type { CommandRegistry } from '../core/commands/registry'
import type { SiblingCommands } from '../core/commands/siblings'
import { makeBulletproof } from '../core/content/bulletproof'
import type { EditorSession } from '../core/content/editor-session'
import { type CheckFinding, findingsToAsk } from '../core/content/send-check'
import type { DraftSnapshot } from '../core/content/snapshots'
import { findProblems, fixProblems, type HtmlFinding } from '../core/html/findings'
import type { Rect } from '../core/images/recipe'
import type { QuickActionsTransfer } from '../core/mail-actions/transfer'
import { type Settings, withRecent } from '../core/settings/settings'
import type { SiblingSettings } from '../core/settings/siblings'
import { Editor } from '../editor-module/editor'
import type { InlineFormat } from '../editor-module/format/inline-format'
import { type CellContext, cellContext, pasteTable } from '../editor-module/table/cell-selection'
import { type BorderLine, DEFAULT_LINE } from '../editor-module/table/cell-style'
import { DEFAULT_LAYOUT, TABLE_LAYOUTS, type TableLayout } from '../editor-module/table/layouts'
import type { LinusAbout } from '../linus-common/about'
import type {
  QuickActionCommandsAccess,
  QuickActionMenu,
} from '../linus-common/quick-action-commands'
import type { QuickActionsAccess } from '../linus-common/quick-actions'
import type { OpenedAs } from '../platform/attachment-viewer'
import type { SendTime } from '../platform/compose'
import type { AttachmentState } from './attachment-state'
import { createCommands } from './commands'
import { insertImages } from './images'
import type { MailHeaderState } from './mail-header-state'
import type { MailPart } from './mail-part'
import { adoptSignature } from './signature-change'

export type ViewMode = 'edit' | 'split' | 'html'

export type Dialog =
  | { kind: 'table'; rows: number; cols: number }
  | { kind: 'link' }
  | { kind: 'button'; block: HTMLElement | null }
  | { kind: 'divider' }
  | { kind: 'format' }
  | { kind: 'condition' }
  | { kind: 'layoutName' }
  | { kind: 'settings' }
  | { kind: 'shortcuts' }
  | { kind: 'recovery' }
  | { kind: 'findings'; html: string; findings: HtmlFinding[] }
  | { kind: 'conflict' }
  /** `isQuitting`: Thunderbird wartet mit dem Beenden auf die Antwort */
  | { kind: 'close'; isQuitting: boolean }
  /** Der letzte Stand liess sich nicht ins Verfassen-Fenster übertragen */
  | { kind: 'incomplete' }
  | { kind: 'composeClosed' }
  | { kind: 'sendCheck'; findings: CheckFinding[] }
  | ({ kind: 'difference' } & TransferDifference)

/** Format-Pinsel: aufgenommenes Format und ob er nach dem Anwenden aktiv bleibt */
export interface Painter {
  format: InlineFormat
  /** `style` und Elementname des Absatzes, aus dem das Format stammt */
  block: { tag: string; style: string | null } | null
  cell: { style: string | null } | null
  locked: boolean
}

/** Zuschneiden: Rahmen in Bruchteilen des sichtbaren Bilds, Verhältnis in Bildpunkten */
export interface CropState {
  image: HTMLImageElement
  frame: Rect
  /** Breite / Höhe; null ist frei */
  aspect: number | null
  /** Gewählte Vorgabe, für die Leiste */
  aspectName: string
}

export interface Pen {
  tool: 'draw' | 'erase'
  line: BorderLine
}

/** Inhalt des Bereichs rechts neben der Mail */
export type SideContent =
  /** `key` ist der Schlüssel des Anhangs */
  | { kind: 'attachment'; key: string }
  /** Farben eines Bilds im Text anpassen */
  | { kind: 'adjust'; image: HTMLImageElement }

export interface ViewState {
  dialog: Dialog | null
  side: SideContent | null
  /** Offenes Aufklapp-Menü */
  popover: string | null
  palette: boolean
  mode: ViewMode
  preview: boolean
  inspector: boolean
  painter: Painter | null
  pen: Pen | null
  /** Bild wird gerade zugeschnitten */
  crop: CropState | null
  /** Kurze Meldung unten im Fenster */
  message: { text: string; isError: boolean } | null
  busy: boolean
  /** Die Leiste «Im Text suchen» ist offen */
  find: FindRequest | null
}

/** Was die Befehle der Suchleiste ausrichten: Sie zählt mit und merkt so jeden neuen Wunsch. */
export interface FindRequest {
  /** Wie oft «Im Text suchen» verlangt wurde: Jedes Mal geht der Fokus ins Suchfeld */
  asked: number
  /** Wie oft ein Schritt zum nächsten oder vorherigen Treffer verlangt wurde */
  steps: number
  direction: 1 | -1
}

/** Thunderbird hat den Text beim Übertragen verändert; beides sind ganze Mailtexte. */
export interface TransferDifference {
  expected: string
  actual: string
}

export type ApplyOutcome = 'applied' | 'conflict' | 'failed' | TransferDifference

/** Angaben zu einem «Übernehmen» oder «Senden»; Rückfragen machen damit weiter. */
interface ApplyRequest {
  /** Änderungen im Verfassen-Fenster bewusst überschreiben */
  overwrite: boolean
  /** Funde der Senden-Prüfung sind bestätigt */
  isChecked: boolean
  time?: SendTime
}

/** Was der Editor von der Plattform braucht; in Tests durch Attrappen ersetzt. */
export interface AppServices {
  saveSettings(settings: Settings): void
  /** Schreibt den eigenen Text ins Verfassen-Fenster bzw. in die Signatur; beim Senden auch das */
  apply(html: string, options: { overwrite: boolean; time?: SendTime }): Promise<ApplyOutcome>
  /** Sendet, was im Verfassen-Fenster steht, ohne es nochmals zu schreiben */
  sendAsIs?(time?: SendTime): Promise<ApplyOutcome>
  /** Speichert die ganze Mail mit diesem Text als Entwurf; false, wenn das misslingt */
  saveDraft?(html: string): Promise<boolean>
  /**
   * Verwirft die Mail samt Verfassen-Fenster und schliesst; false, wenn das misslingt.
   * `isQuitting`: danach das Beenden von Thunderbird nachholen
   */
  discard?(isQuitting: boolean): Promise<boolean>
  /** Zeigt das versteckte Verfassen-Fenster und schliesst den Editor */
  continueInCompose?(): Promise<void>
  /** Öffnet eine Kopie des Anhangs im Programm, das Windows dafür vorsieht */
  openAttachment?(file: File): Promise<OpenedAs>
  /** Fragt nach dem Ort und speichert eine Kopie; false, wenn der User abbricht */
  saveAttachment?(file: File): Promise<boolean>
  /** Druckvorschau von Thunderbird für einen Rahmen in dieser Seite */
  printFrame?(name: string): Promise<void>
  closeWindow(): void
  openLink(url: string): void
  /** Change-Log der neuesten veröffentlichten Version, ungeprüft aus dem Netz */
  loadPublishedChangelog(): Promise<unknown>
  /** Neue Mail mit diesem Text (wenn das Verfassen-Fenster schon zu ist) */
  openAsNewMail(html: string): Promise<void>
  openSignatureEditor(): void
  /** HTML der Signatur des aktuellen Absenders; leer, wenn es keine gibt */
  loadSignature(): Promise<string>
  /**
   * Öffnet «Zeit finden» in Linus-Kalender für diese Mail; false, wenn das Add-in nicht
   * antwortet. Fehlt, wo es keine Mail gibt (Signatur).
   */
  findTime?(): Promise<boolean>
  /** Fragt beim ersten Mal nach dem Recht, die Zwischenablage zu lesen */
  requestClipboard(): Promise<boolean>
  /** Befehle der anderen Linus-Add-ins: lesen und dort ausführen lassen */
  siblingCommands?: {
    load(): Promise<SiblingCommands[]>
    run(addonId: string, id: string): Promise<boolean>
  }
  /** Einstellungen der anderen Linus-Add-ins: lesen und dort ändern (`null`: antwortet nicht) */
  siblingSettings?: {
    load(): Promise<SiblingSettings[]>
    set(id: string, key: string, value: string | boolean): Promise<SiblingSettings | null>
    /** Was das Add-in unter «Über» von sich sagt; `null`: Es beschreibt sich nicht */
    about?(id: string): Promise<LinusAbout | null>
  }
  /** Quick Actions für die Einstellungen; ohne sie fehlt der Eintrag */
  quickActions?: QuickActionsAccess
  /** Quick Actions für «Übertragen»; ohne sie gehen nur die Einstellungen mit */
  quickActionsTransfer?: QuickActionsTransfer
  /** Quick Actions im Befehlsmenü, für die Mails, die im Hauptfenster markiert sind */
  quickActionCommands?: QuickActionCommandsAccess
  /** Meldet jede Änderung; sichert den Zwischenstand */
  contentChanged(html: string): void
  /** Alles rückgängig gemacht: Es gilt wieder der geladene Text */
  contentRestored?(): void
  /** Thunderbird hat den Mailtext selbst geändert (Absenderwechsel); im Editor steht `html` */
  composeChanged?(html: string): void
  /** Schreibt alles Ausstehende ins versteckte Verfassen-Fenster; false, wenn das misslingt */
  syncCompose?(): Promise<boolean>
  discardSnapshot(id: string): void
}

/** `mail`: Übernehmen ins sichtbare Verfassen-Fenster. `send`: Der Editor sendet selbst. */
export type Purpose = 'mail' | 'send' | 'signature'

export interface AppOptions {
  session: EditorSession | null
  settings: Settings
  services: AppServices
  /** Version des Add-ins, steht in den Einstellungen */
  version: string
  /** Hinweis statt Bearbeitungsbereich, z. B. bei Nur-Text-Mails */
  notice?: string
  purpose?: Purpose
  /** Kopfbereich; nur, wenn der Editor selbst sendet */
  mailHeader?: MailHeaderState
  /** Anhänge; nur, wenn der Editor selbst sendet */
  attachments?: AttachmentState
  snapshots?: DraftSnapshot[]
}

/** Steuerung des Editor-Fensters: Zustand der Oberfläche, Befehle und Übernehmen. */
export class App {
  editor: Editor | null = null
  settings: Settings
  /** Befehle der anderen Linus-Add-ins, zuletzt gelesen beim Öffnen des Befehlsmenüs */
  siblingCommands: SiblingCommands[] = []
  /** Nur für die Markierung beim letzten Öffnen des Befehlsmenüs; `null`: noch keine Antwort */
  quickActionMenu: QuickActionMenu | null = null
  snapshots: DraftSnapshot[]
  readonly commands: CommandRegistry<App>
  readonly session: EditorSession | null
  readonly notice: string | undefined
  readonly purpose: Purpose
  readonly mailHeader: MailHeaderState | undefined
  readonly attachments: AttachmentState | undefined
  readonly services: AppServices
  readonly version: string
  view: ViewState = {
    dialog: null,
    side: null,
    popover: null,
    palette: false,
    mode: 'edit',
    preview: false,
    inspector: false,
    painter: null,
    pen: null,
    crop: null,
    message: null,
    busy: false,
    find: null,
  }
  /** Rahmenlinie, mit der Rahmen-Knöpfe und Stift arbeiten */
  borderLine: BorderLine = DEFAULT_LINE
  /** Noch nicht übertragene Eingabe der HTML-Ansicht; vor Übernehmen und Schliessen ausführen */
  flushInput: (() => void) | null = null
  private readonly listeners = new Set<() => void>()
  private usedHtmlView = false
  /** Kurz vor dem Senden: Kopf und Text sind noch unterwegs, Schliessen verlöre etwas */
  private isPreparingSend = false
  private request: ApplyRequest = NEW_REQUEST
  /** Letzter als Entwurf gespeicherter Stand; der Text in der Schreibweise des Editors */
  draft: { html: string; savedAt: Date } | null = null
  private isSavingDraft = false
  private paletteRequest: Promise<QuickActionMenu | null> | undefined
  private tableCache: CellContext | null | undefined

  constructor(options: AppOptions) {
    const { session, settings, services, version, notice, purpose, mailHeader, snapshots } = options
    this.session = session
    this.settings = settings
    this.services = services
    this.version = version
    this.notice = notice
    this.purpose = purpose ?? 'mail'
    this.snapshots = snapshots ?? []
    this.commands = createCommands()
    this.mailHeader = mailHeader
    this.attachments = options.attachments
    this.attachments?.subscribe(() => this.attachmentsChanged())
    if (!mailHeader) return
    mailHeader.subscribe(() => this.notify())
    mailHeader.onSenderSwitched = (mailHtml) => {
      adoptSignature(this, mailHtml)
      if (this.editor) services.composeChanged?.(this.editor.area.html)
    }
  }

  // ---- Zustand ----

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private attachmentsChanged(): void {
    const { side } = this.view
    const isGone =
      side?.kind === 'attachment' && !this.attachments?.entries.some(({ key }) => key === side.key)
    if (isGone) this.update({ side: null })
    else this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }

  update(patch: Partial<ViewState>): void {
    if (patch.mode && patch.mode !== 'edit') this.usedHtmlView = true
    this.view = { ...this.view, ...patch }
    this.notify()
  }

  /** Neu zeichnen, ohne dass sich Inhalt oder Ansicht geändert hat (z. B. Griffe beim Ziehen). */
  refresh(): void {
    this.notify()
  }

  changeSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch }
    this.services.saveSettings(this.settings)
    this.notify()
  }

  /** Ein anderes Editor-Fenster hat die Einstellungen geändert. */
  receiveSettings(settings: Settings): void {
    this.settings = settings
    this.notify()
  }

  showSnapshots(snapshots: DraftSnapshot[]): void {
    this.snapshots = snapshots
    this.notify()
  }

  showMessage(text: string, isError = false): void {
    this.update({ message: { text, isError } })
  }

  /**
   * Fragt beim Öffnen des Befehlsmenüs nach den Befehlen der anderen Linus-Add-ins und nach den
   * Quick Actions; das Menü zeigt sie, sobald sie da sind. `beforeChange` läuft jeweils davor.
   */
  refreshPalette(beforeChange: () => void): void {
    const show = (change: () => void) => {
      beforeChange()
      change()
      this.notify()
    }
    this.services.siblingCommands?.load().then(
      (groups) =>
        show(() => {
          this.siblingCommands = groups
        }),
      () => undefined,
    )
    // Die vom letzten Öffnen gelten für das, was damals markiert war
    this.quickActionMenu = null
    this.notify()
    const request = this.services.quickActionCommands?.load(null)
    this.paletteRequest = request
    request?.then(
      (menu) => {
        // Inzwischen kann das Menü nochmals aufgegangen und anderes markiert sein
        if (this.paletteRequest !== request) return
        show(() => {
          this.quickActionMenu = menu
        })
      },
      () => undefined,
    )
  }

  /** Verschiebt die Mails, die beim Öffnen des Menüs markiert waren; sonst sagt eine Meldung, warum nicht. */
  runQuickAction({ windowId, selection }: QuickActionMenu, id: string): void {
    if (windowId === null) return
    this.services.quickActionCommands?.run({ id, windowId, selection }).then((answer) => {
      if (!answer.ok) this.showMessage(answer.message, true)
    })
  }

  /** Lässt ein anderes Linus-Add-in seinen Befehl ausführen. */
  runSiblingCommand(group: SiblingCommands, id: string): void {
    const failed = () => this.showMessage(`${group.name} hat den Befehl nicht ausgeführt.`, true)
    this.services.siblingCommands?.run(group.addonId, id).then((ok) => {
      if (!ok) failed()
    }, failed)
  }

  // ---- Editor ----

  attach(root: HTMLElement): () => void {
    const editor = new Editor(root, {
      onChange: () => {
        this.tableCache = undefined
        if (editor.isModified) this.services.contentChanged(editor.area.html)
        else this.services.contentRestored?.()
        this.notify()
      },
      onFiles: (files) => void insertImages(this, files),
      autoFormat: () => this.settings.autoFormat,
      acceptsAllFiles: this.attachments !== undefined,
      onPasteTable: (target, content, own) => {
        const single = Array.isArray(content)
          ? content.length === 1 && content[0]?.length === 1
          : content.rows.length === 1 && content.rows[0]?.cells.length === 1
        // Eine einzelne Excel-Zelle ist ausserhalb einer Tabelle einfach Text
        if (target.closest('pre') || (single && !own && !cellContext(target))) return false
        pasteTable(target, content, own, this.tableLayout)
        return true
      },
    })
    editor.load(this.session?.ownContent ?? '')
    this.editor = editor
    this.tableCache = undefined
    this.notify()
    return () => {
      editor.destroy()
      this.editor = null
    }
  }

  /** Tabelle an der aktuellen Stelle (pro Änderung nur einmal berechnet). */
  get table(): CellContext | null {
    if (this.tableCache === undefined) this.tableCache = this.editor && cellContext(this.editor)
    return this.tableCache
  }

  get layouts(): TableLayout[] {
    return [...TABLE_LAYOUTS, ...this.settings.customLayouts]
  }

  get tableLayout(): TableLayout {
    return this.layouts.find(({ id }) => id === this.settings.tableLayout) ?? DEFAULT_LAYOUT
  }

  // ---- Befehle ----

  run(id: string, argument?: string): boolean {
    if (!this.editor) return false
    this.editor.endPreview()
    const done = this.commands.run(id, this, argument)
    if (done) this.rememberCommand(id)
    return done
  }

  /** Merkt sich den Befehl für «Zuletzt verwendet» im Befehlsmenü; auch den eines anderen Add-ins. */
  rememberCommand(id: string): void {
    if (this.settings.recentCommands[0] === id) return
    this.settings = {
      ...this.settings,
      recentCommands: withRecent(this.settings.recentCommands, id),
    }
    this.services.saveSettings(this.settings)
  }

  preview(id: string, argument?: string): void {
    const command = this.commands.get(id)
    if (command.isEnabled && !command.isEnabled(this)) return
    command.preview?.(this, argument)
  }

  endPreview(): void {
    this.editor?.endPreview()
  }

  rememberColor(color: string): void {
    this.changeSettings({ recentColors: withRecent(this.settings.recentColors, color) })
  }

  // ---- Übernehmen und Schliessen ----

  /** Eigener Text, so wie er in die Mail kommt. Ohne Änderung genau der geladene Text. */
  finalHtml(): string {
    const { editor, session } = this
    if (!editor || !session) return ''
    return editor.isModified
      ? makeBulletproof(editor.html, this.settings)
      : (session.rawOwnContent ?? session.ownContent)
  }

  /** Ganze Mail für Brille und Prüfung. */
  mailHtml(): string {
    const { session } = this
    const own = this.finalHtml()
    if (!session?.originalMail) return own
    return session.originalPosition === 'above'
      ? session.originalMail + own
      : own + session.originalMail
  }

  /** «Übernehmen», «Senden» oder «Signatur speichern», je nach Zweck des Fensters. */
  async apply(request: Partial<ApplyRequest> = {}): Promise<void> {
    const { editor } = this
    if (!editor || !this.session || this.view.busy) return
    this.request = { ...NEW_REQUEST, ...request }
    this.flushInput?.()
    if (this.usedHtmlView) {
      const findings = findProblems(editor.html)
      if (findings.length > 0) {
        this.update({ dialog: { kind: 'findings', html: editor.html, findings } })
        return
      }
    }
    this.update({ busy: true, dialog: null, popover: null, message: null })
    const problem = await this.prepareMailParts()
    if (problem) {
      this.update({ busy: false, message: { text: problem, isError: true } })
      return
    }
    const html = this.finalHtml()
    if (this.purpose === 'send' && !this.request.isChecked) {
      const findings = findingsToAsk(html, this.settings.sendCheck)
      if (findings.length > 0) {
        this.update({ busy: false, dialog: { kind: 'sendCheck', findings } })
        return
      }
    }
    const { overwrite, time } = this.request
    this.finishApply(await this.services.apply(html, { overwrite, time }))
  }

  /** Macht nach einer Rückfrage dort weiter, wo `apply` angehalten hat. */
  confirmApply(confirmed: Partial<ApplyRequest> = {}): Promise<void> {
    return this.apply({ ...this.request, ...confirmed })
  }

  /** Thunderbird hat den Text verändert, der User will trotzdem genau das senden. */
  async sendAsIs(): Promise<void> {
    if (this.view.busy || !this.services.sendAsIs) return
    this.update({ busy: true, dialog: null, message: null })
    this.finishApply(await this.services.sendAsIs(this.request.time))
  }

  private finishApply(outcome: ApplyOutcome): void {
    const isSending = this.purpose === 'send'
    const messages = isSending ? SEND_MESSAGES : OUTCOME_MESSAGES
    if (typeof outcome === 'string') {
      const dialog: Dialog | null = outcome === 'conflict' ? { kind: 'conflict' } : null
      this.update({ busy: false, dialog, message: messages[outcome] })
    } else if (isSending) {
      this.update({ busy: false, dialog: { kind: 'difference', ...outcome } })
    } else {
      this.update({ busy: false, message: OUTCOME_MESSAGES.different })
    }
  }

  /** Speichert die Mail als Entwurf; der Editor bleibt offen und bedienbar. */
  async saveDraft(): Promise<boolean> {
    const { editor, services, mailHeader, attachments } = this
    if (!editor || !services.saveDraft || this.view.busy || this.isSavingDraft) return false
    this.flushInput?.()
    mailHeader?.commitInput()
    const { html } = editor.area
    const modified = this.mailParts.filter(({ isModified }) => isModified)
    // Was während des Speicherns dazukommt, gilt wieder als geändert
    for (const part of modified) part.isModified = false
    this.isSavingDraft = true
    const isSaved = await services.saveDraft(html)
    this.isSavingDraft = false
    if (isSaved) {
      this.draft = { html, savedAt: new Date() }
      this.update({ message: null })
    } else {
      for (const part of modified) part.isModified = true
      const failed = attachments?.entries.find(({ status }) => status === 'failed')
      const reason = failed ? `«${failed.name}» liess sich nicht anhängen. ` : ''
      this.showMessage(
        `Der Entwurf wurde nicht gespeichert. ${reason}Dein Text bleibt hier erhalten.`,
        true,
      )
    }
    return isSaved
  }

  async saveDraftAndClose(isQuitting = false): Promise<void> {
    this.update({ dialog: null })
    // Während des Speicherns weitergetippt: Das wäre im Entwurf nicht enthalten
    if ((await this.saveDraft()) && !this.hasChanges()) await this.discard(isQuitting)
  }

  /** Schliesst Editor und Mail. Ein gespeicherter Entwurf bleibt. */
  async discard(isQuitting = false): Promise<void> {
    this.update({ dialog: null })
    if ((await this.services.discard?.(isQuitting)) ?? true) return
    this.showMessage('Die Mail liess sich nicht schliessen. Versuch es nochmals.', true)
  }

  /** Was ausser dem Text zur Mail gehört. Der Kopf zuerst: Eine falsche Adresse fällt sofort auf. */
  get mailParts(): MailPart[] {
    return [this.mailHeader, this.attachments].filter((part) => part !== undefined)
  }

  private async prepareMailParts(): Promise<string | null> {
    this.isPreparingSend = true
    try {
      for (const part of this.mailParts) {
        const problem = await part.prepareSend()
        if (problem) return problem
      }
      return null
    } finally {
      this.isPreparingSend = false
    }
  }

  /** Fundliste bestätigt: ausgewählte Stellen bereinigen, den Rest bewusst behalten. */
  async applyFindings(ids: ReadonlySet<number>): Promise<void> {
    const { dialog } = this.view
    if (dialog?.kind !== 'findings') return
    if (ids.size > 0) this.replaceContent(fixProblems(dialog.html, ids), 'cleanHtml')
    this.usedHtmlView = false
    await this.confirmApply()
  }

  /** Ersetzt den ganzen Text als einen Rückgängig-Schritt. */
  replaceContent(html: string, source: string): void {
    this.editor?.run(source, (edit) => {
      const template = document.createElement('template')
      template.innerHTML = html
      const nodes = [...document.importNode(template.content, true).childNodes]
      for (const node of [...edit.root.childNodes]) edit.removeNode(node)
      for (const node of nodes) {
        node.remove()
        edit.insertNode(node, edit.root, null)
      }
    })
  }

  /**
   * Text, Kopfbereich oder Anhänge seit dem Öffnen bzw. dem letzten Entwurf geändert, auch wenn ein
   * Empfänger erst getippt ist.
   */
  hasChanges(): boolean {
    this.mailHeader?.commitInput()
    const { editor, draft } = this
    const isTextChanged = draft
      ? editor !== null && editor.area.html !== draft.html
      : editor?.isModified === true
    return isTextChanged || this.mailParts.some(({ isModified }) => isModified)
  }

  /** «Abbrechen», das «X» am Fenster oder (`isQuitting`) das Beenden von Thunderbird. */
  requestClose({ isQuitting = false } = {}): void {
    if (this.isPreparingSend) return
    // Hängt das Senden, geht es nur noch in Thunderbird weiter
    if (this.purpose === 'send' && this.view.busy) {
      void this.continueInCompose()
      return
    }
    this.flushInput?.()
    if (this.hasChanges()) this.update({ popover: null, dialog: { kind: 'close', isQuitting } })
    else if (this.purpose === 'send') void this.discard(isQuitting)
    else this.services.closeWindow()
  }

  /** Der Editor geht zu, die Mail erscheint mit dem ganzen Text im Verfassen-Fenster. */
  async continueInCompose(): Promise<void> {
    if (this.isPreparingSend) return
    // Beim Senden steht der Text schon dort und darf nicht mehr verändert werden
    const isComplete = this.view.busy || ((await this.services.syncCompose?.()) ?? true)
    if (isComplete) await this.services.continueInCompose?.()
    else this.update({ dialog: { kind: 'incomplete' } })
  }

  /** Das Verfassen-Fenster ist weg: ohne Änderungen schliesst der Editor still mit. */
  composeClosed(): void {
    this.flushInput?.()
    if (this.hasChanges()) this.update({ dialog: { kind: 'composeClosed' } })
    else this.services.closeWindow()
  }

  discardSnapshot(id: string): void {
    this.snapshots = this.snapshots.filter((snapshot) => snapshot.id !== id)
    this.services.discardSnapshot(id)
    this.notify()
  }
}

const NEW_REQUEST: ApplyRequest = { overwrite: false, isChecked: false }

const SEND_MESSAGES: Record<'applied' | 'conflict' | 'failed', ViewState['message']> = {
  applied: null,
  conflict: null,
  failed: {
    text: 'Die Mail wurde nicht gesendet; dein Text bleibt erhalten. Prüf die Verbindung und sende nochmals, oder sichere die Mail mit «Entwurf».',
    isError: true,
  },
}

const OUTCOME_MESSAGES: Record<
  'applied' | 'conflict' | 'different' | 'failed',
  ViewState['message']
> = {
  applied: null,
  conflict: null,
  different: {
    text: 'Thunderbird hat den Text beim Übernehmen leicht verändert. Schau im Thunderbird-Fenster kurz nach.',
    isError: true,
  },
  failed: {
    text: 'Der Text konnte nicht in die Mail übernommen werden. Er bleibt hier erhalten.',
    isError: true,
  },
}
