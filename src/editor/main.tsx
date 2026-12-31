import { render } from 'preact'
import { makeBulletproof } from '../core/content/bulletproof'
import { createEditorSession, createSignatureSession } from '../core/content/editor-session'
import { joinMailBody } from '../core/content/join-mail-body'
import type { MailHeader } from '../core/content/reply-header'
import { cleanSnapshots, type DraftSnapshot } from '../core/content/snapshots'
import { parseSettings, type Settings } from '../core/settings/settings'
import { createRecipientSearch, listMailingLists } from '../platform/address-book'
import { attachmentTools, openAttachmentFile } from '../platform/attachment-viewer'
import {
  addAttachment,
  listAttachments,
  loadAttachmentFile,
  onAttachmentsChanged,
  removeAttachment,
} from '../platform/attachments'
import { onInsertTable, requestFindTime } from '../platform/calendar-bridge'
import {
  applyComposeBody,
  type ComposeMail,
  loadComposeBody,
  loadComposeMail,
  openNewMail,
  type SendTime,
  saveDraft,
  sendMail,
} from '../platform/compose'
import {
  hasNewsgroups,
  headerOfMail,
  listSenders,
  mailWithHeader,
  switchComposeSender,
  writeComposeHeader,
} from '../platform/compose-header'
import {
  discardHiddenCompose,
  onCloseRequested,
  quitAfterClose,
  showHiddenCompose,
} from '../platform/compose-visibility'
import { parseEditorLaunchParams, parseSignatureIdentity } from '../platform/editor-launch'
import { getMessage } from '../platform/i18n'
import { loadSignature, saveSignature } from '../platform/identities'
import { quickActionCommandsAccess } from '../platform/mail-action-menu'
import { connectEditorMenu } from '../platform/menus'
import { loadMailHeader } from '../platform/messages'
import { requestClipboard } from '../platform/permissions'
import { loadPublishedChangelog } from '../platform/published-changelog'
import { quickActionsAccess, quickActionsTransfer } from '../platform/quick-actions'
import { getAddonVersion } from '../platform/runtime'
import { loadSiblingCommands, runSiblingCommand } from '../platform/sibling-commands'
import {
  loadSiblingAbout,
  loadSiblingSettings,
  setSiblingSetting,
} from '../platform/sibling-settings'
import {
  liveSnapshotIds,
  loadStoredSettings,
  loadStoredSnapshots,
  markSnapshotLive,
  onStoredSettingsChanged,
  removeSnapshots,
  storeSettings,
  storeSnapshot,
} from '../platform/storage'
import {
  closeCurrentWindow,
  currentWindowId,
  focusWindow,
  onComposeClosed,
  openLink,
  openSignatureWindow,
  openWindowIds,
} from '../platform/windows'
import { applyWorkMode } from '../platform/work-mode'
import { App, type ApplyOutcome, type AppOptions, type AppServices } from './app'
import { applyOwnContent, isSameBody } from './apply-own-content'
import { AttachmentState } from './attachment-state'
import { insertFindTable } from './commands/insert'
import { ComposeSync } from './compose-sync'
import { EDITOR_MENU } from './context-menu'
import { createInOrder } from './in-order'
import { MailHeaderState } from './mail-header-state'
import { measureOpenDuration } from './open-timing'
import { SnapshotKeeper } from './snapshot-keeper'
import { EditorApp } from './ui/EditorApp'
import { createSuggestInput } from './ui/RecipientSuggestInput'
import './editor.css'

const report = (what: string) => (error: unknown) => console.error(`[Mail-Editor] ${what}`, error)

/** Was sich je nach Zweck des Fensters (Mail, Signatur) unterscheidet. */
interface Target
  extends Pick<AppOptions, 'session' | 'notice' | 'purpose' | 'mailHeader' | 'attachments'> {
  subject: string
  clickedAt: number | null
  identityId: string | null
  apply: AppServices['apply']
  /** Liefert die Namen der Anhänge, die nicht mitkamen; dann bleibt der Editor offen */
  openAsNewMail(html: string): Promise<string[]>
  /** Nur bei verstecktem Verfassen-Fenster */
  hidden?: HiddenCompose
}

/** Das versteckte Verfassen-Fenster, aus dem der Editor sendet. */
interface HiddenCompose {
  /** Hält es laufend auf dem Stand des Editors */
  writeThrough(html: string): Promise<void>
  sendAsIs(time?: SendTime): Promise<ApplyOutcome>
  saveDraft(): Promise<void>
  discard(): Promise<void>
  show(): Promise<void>
}

/** Schliesst das Fenster, nachdem der Zwischenstand gelöscht ist. */
type Close = () => Promise<void>

/** Sendet die Mail und schliesst den Editor erst, wenn das geklappt hat. */
type Send = (composeTabId: number, time?: SendTime) => Promise<void>

const unavailable = (notice: string): Target => ({
  session: null,
  notice,
  subject: '',
  clickedAt: null,
  identityId: null,
  apply: async () => 'failed',
  openAsNewMail: async () => [],
})

/** Zuerst auf Änderungen hören, dann lesen: So geht keine verloren. */
async function openAttachments(composeTabId: number): Promise<AttachmentState> {
  let state: AttachmentState | null = null
  onAttachmentsChanged(composeTabId, () => state?.composeChanged())
  state = new AttachmentState(await listAttachments(composeTabId), {
    list: () => listAttachments(composeTabId),
    add: (file) => addAttachment(composeTabId, file),
    remove: (id) => removeAttachment(composeTabId, id),
    load: loadAttachmentFile,
  })
  return state
}

async function headerOf(mail: ComposeMail, settings: Settings): Promise<MailHeader | null> {
  if (mail.originalMessageId === null || !settings.replyHeader) return null
  try {
    return await loadMailHeader(mail.originalMessageId)
  } catch (error) {
    // Ohne Kopfdaten bleibt Thunderbirds eigener Zitatkopf stehen
    report('Kopfdaten der Original-Mail fehlen')(error)
    return null
  }
}

async function openMail(settings: Settings, close: Close, send: Send): Promise<Target> {
  const params = parseEditorLaunchParams(location.search)
  if (!params) throw new Error(`Editor ohne gültige composeTabId geöffnet: ${location.search}`)
  const { composeTabId, clickedAt, isHidden } = params
  const mail = await loadComposeMail(composeTabId)
  const loadedHtml = mail.html
  if (loadedHtml === null) return unavailable(getMessage('plainTextNotSupported'))

  const [replyHeader, identities, mailingLists, attachments] = await Promise.all([
    headerOf(mail, settings),
    isHidden ? listSenders() : [],
    isHidden ? listMailingLists() : [],
    isHidden ? openAttachments(composeTabId) : undefined,
  ])
  const session = createEditorSession(loadedHtml, settings, replyHeader)
  let knownHtml = loadedHtml
  const inOrder = createInOrder()
  const mailHeader = isHidden
    ? new MailHeaderState({
        fields: headerOfMail(mail, mailingLists),
        identities,
        inOrder,
        port: {
          write: (patch) => writeComposeHeader(composeTabId, patch),
          async switchSender(identityId) {
            const change = await switchComposeSender(composeTabId, identityId, mailingLists)
            // Die neue Signatur ist keine fremde Änderung; eine frühere bleibt aber eine
            if (isSameBody(knownHtml, change.before.html)) knownHtml = change.after.html
            return change
          },
          hasNewsgroups: () => hasNewsgroups(composeTabId),
        },
      })
    : undefined
  const write = (ownContent: string, overwrite: boolean) =>
    inOrder(async () => {
      const result = await applyOwnContent(
        {
          composeTabId,
          loadedHtml,
          knownHtml,
          ownContent,
          originalMail: session.originalMail,
          overwrite,
        },
        {
          applyComposeBody,
          loadComposeBody,
          closeCurrentWindow: isHidden ? async () => undefined : close,
        },
      )
      if (result.status === 'applied') knownHtml = result.currentHtml
      return result
    })
  return {
    session,
    purpose: isHidden ? 'send' : 'mail',
    mailHeader,
    attachments,
    subject: mail.subject,
    clickedAt,
    get identityId() {
      return mailHeader?.fields.identityId || mail.identityId
    },
    ...(isHidden && {
      hidden: {
        async writeThrough(ownContent) {
          const { status } = await write(ownContent, false)
          if (status === 'conflict') throw new Error('Der Text im Verfassen-Fenster ist neuer.')
        },
        async sendAsIs(time) {
          // Gesendet wird nur, was der User im Diff gesehen hat
          const current = await inOrder(() => loadComposeBody(composeTabId))
          if (!isSameBody(knownHtml, current.html ?? '')) return 'conflict'
          await send(composeTabId, time)
          return 'applied'
        },
        saveDraft: () => inOrder(() => saveDraft(composeTabId)),
        discard: () => inOrder(() => discardHiddenCompose(composeTabId)),
        show: () => showHiddenCompose(composeTabId),
      } satisfies HiddenCompose,
    }),
    async apply(ownContent, { overwrite, time }) {
      const result = await write(ownContent, overwrite)
      if (result.status === 'conflict') return 'conflict'
      if (result.comparison.identical) {
        if (isHidden) await send(composeTabId, time)
        return 'applied'
      }
      console.warn('[Mail-Editor] Übertragung weicht ab', result.comparison)
      return { expected: result.sentHtml, actual: result.currentHtml }
    },
    async openAsNewMail(ownContent) {
      const current = mailHeader ? mailWithHeader(mail, mailHeader.fields) : mail
      const { files, missing } = (await attachments?.collectFiles()) ?? { files: [], missing: [] }
      await openNewMail(current, joinMailBody(loadedHtml, ownContent, session.originalMail), files)
      if (missing.length === 0) await close()
      return missing
    },
  }
}

async function openSignature(
  identityId: string,
  settings: Settings,
  close: Close,
): Promise<Target> {
  const { label, signature, isPlainText } = await loadSignature(identityId)
  return {
    session: createSignatureSession(isPlainText ? plainTextToHtml(signature) : signature, settings),
    purpose: 'signature',
    subject: `Signatur ${label}`,
    clickedAt: null,
    identityId,
    async apply(html) {
      await saveSignature(identityId, html)
      await close()
      return 'applied'
    },
    openAsNewMail: async () => [],
  }
}

/** Der Absender kann im Verfassen-Fenster inzwischen gewechselt haben. */
async function loadSenderSignature(openedWith: string | null): Promise<string> {
  const params = parseEditorLaunchParams(location.search)
  const mail = params && (await loadComposeMail(params.composeTabId).catch(() => null))
  const identityId = mail?.identityId ?? openedWith
  if (!identityId) return ''
  const { signature, isPlainText } = await loadSignature(identityId)
  return isPlainText ? plainTextToHtml(signature) : signature
}

function plainTextToHtml(text: string): string {
  const paragraph = document.createElement('p')
  text.split(/\r?\n/).forEach((line, index) => {
    if (index > 0) paragraph.append(document.createElement('br'))
    paragraph.append(line)
  })
  return text ? paragraph.outerHTML : ''
}

/** Nicht übernommene Texte früherer Editoren; abgelaufene werden gelöscht. */
async function findLostSnapshots(days: number): Promise<DraftSnapshot[]> {
  const stored = await loadStoredSnapshots()
  const live = await liveSnapshotIds(await openWindowIds())
  const valid = cleanSnapshots(stored, days, Date.now()).sort((a, b) => b.savedAt - a.savedAt)
  const expired = (stored as Partial<DraftSnapshot>[]).flatMap((entry) =>
    entry?.id && !valid.some(({ id }) => id === entry.id) ? [entry.id] : [],
  )
  if (expired.length > 0) await removeSnapshots(expired)
  return valid.filter(({ id }) => !live.has(id))
}

async function start(root: HTMLElement): Promise<void> {
  const settings = parseSettings(await loadStoredSettings())
  const snapshotId = crypto.randomUUID()
  let keeper: SnapshotKeeper | null = null
  let isClosing = false
  const close = async () => {
    isClosing = true
    await keeper?.discard()
    await closeCurrentWindow()
  }
  const send: Send = async (composeTabId, time) => {
    // Nach dem Senden schliesst Thunderbird das Verfassen-Fenster; das ist hier kein Verlust
    isClosing = true
    await sendMail(composeTabId, time)
    await close()
  }

  const identityId = parseSignatureIdentity(location.search)
  const target = await (identityId
    ? openSignature(identityId, settings, close)
    : openMail(settings, close, send)
  ).catch((error: unknown) => {
    report('Mailtext konnte nicht geladen werden')(error)
    return unavailable(getMessage('loadFailed'))
  })
  const { subject, mailHeader, attachments } = target
  const showTitle = (text: string) => {
    document.title = [text, getMessage('editorWindowTitle')].filter(Boolean).join(' – ')
  }
  showTitle(subject)
  mailHeader?.subscribe(() => showTitle(mailHeader.fields.subject))
  keeper = new SnapshotKeeper({
    id: snapshotId,
    subject,
    store: storeSnapshot,
    remove: removeSnapshots,
  })

  let savedSettings = JSON.stringify(settings)
  const { session, hidden } = target
  const sync =
    session && hidden
      ? new ComposeSync(
          (html) =>
            hidden.writeThrough(
              html === session.ownContent
                ? (session.rawOwnContent ?? html)
                : makeBulletproof(html, app.settings),
            ),
          session.ownContent,
        )
      : null
  /** Steht die ganze Mail, Kopf, Text und Anhänge, im versteckten Verfassen-Fenster? */
  const isInCompose = () =>
    sync !== null && !sync.isPending && !app.mailParts.some(({ isPending }) => isPending)
  /** Überträgt alles, was dort noch fehlt. Wirft, wenn das nicht gelingt. */
  const syncCompose = async () => {
    mailHeader?.commitInput()
    // Zuerst der Kopf: Ein Absenderwechsel ändert auch den Mailtext
    await mailHeader?.flush()
    await sync?.flush()
    // Zuletzt: Eine Datei, die sich nicht anhängen lässt, soll den Text nicht aufhalten
    await attachments?.flush()
  }
  /** Übernimmt oder sendet, ohne dass sich der Mailtext dabei noch ändert. */
  const finish = async (run: () => Promise<ApplyOutcome>): Promise<ApplyOutcome> => {
    await sync?.pause()
    const outcome = await run().catch((error: unknown) => {
      report('Übernehmen fehlgeschlagen')(error)
      isClosing = false
      return 'failed' as const
    })
    if (!isClosing) sync?.resume()
    // Nach einer Fehlermeldung von Thunderbird liegt der Editor womöglich hinten
    if (sync && outcome === 'failed') await focusWindow(await currentWindowId())
    return outcome
  }
  const hiddenServices = (compose: HiddenCompose): Partial<AppServices> => ({
    sendAsIs: (time) => finish(() => compose.sendAsIs(time)),
    async saveDraft(html) {
      try {
        // Auch unverändert: Der neue Antwortkopf steht noch nicht im Verfassen-Fenster
        sync?.rewrite(html)
        await syncCompose()
        await compose.saveDraft()
        return true
      } catch (error) {
        report('Entwurf nicht gespeichert')(error)
        return false
      }
    },
    async discard(isQuitting) {
      isClosing = true
      try {
        await sync?.pause()
        await compose.discard()
        if (isQuitting) await quitAfterClose()
      } catch (error) {
        report('Verfassen-Fenster nicht geschlossen')(error)
        isClosing = false
        sync?.resume()
        return false
      }
      await close()
      return true
    },
    openAttachment: openAttachmentFile,
    ...attachmentTools(),
    async continueInCompose() {
      isClosing = true
      // Misslingt es, holt der Hintergrund das Fenster nach dem Schliessen hervor
      await compose.show().catch(report('Verfassen-Fenster nicht gezeigt'))
      await close()
    },
    async syncCompose() {
      try {
        await syncCompose()
        return true
      } catch (error) {
        report('Mail im Verfassen-Fenster nicht aktualisiert')(error)
        return false
      }
    },
  })
  const app = new App({
    session: target.session,
    settings,
    version: getAddonVersion(),
    notice: target.notice,
    purpose: target.purpose,
    mailHeader,
    attachments,
    services: {
      saveSettings(next) {
        savedSettings = JSON.stringify(next)
        storeSettings(next)
          .then(() => applyWorkMode(next))
          .catch(report('Einstellungen konnten nicht gespeichert werden'))
      },
      apply: (html, options) => finish(() => target.apply(html, options)),
      ...(hidden && hiddenServices(hidden)),
      closeWindow: () => void close().catch(report('Fenster konnte nicht geschlossen werden')),
      openLink: (url) => void openLink(url).catch(report('Link konnte nicht geöffnet werden')),
      loadPublishedChangelog,
      openAsNewMail: (html) =>
        target
          .openAsNewMail(html)
          .then((missing) => {
            if (missing.length === 0) return
            app.update({ dialog: null })
            const names = missing.map((name) => `«${name}»`).join(', ')
            app.showMessage(`Die neue Mail ist offen, aber ohne diese Anhänge: ${names}`, true)
          })
          .catch((error: unknown) => {
            report('Neue Mail konnte nicht geöffnet werden')(error)
            app.update({ dialog: null })
            app.showMessage('Die neue Mail konnte nicht geöffnet werden.', true)
          }),
      openSignatureEditor() {
        if (target.identityId) {
          openSignatureWindow(target.identityId).catch(report('Signatur-Editor fehlgeschlagen'))
        }
      },
      loadSignature: () =>
        loadSenderSignature(target.identityId).catch((error: unknown) => {
          report('Signatur konnte nicht geladen werden')(error)
          return ''
        }),
      requestClipboard,
      siblingSettings: {
        load: loadSiblingSettings,
        set: setSiblingSetting,
        about: loadSiblingAbout,
      },
      quickActions: quickActionsAccess,
      quickActionsTransfer,
      quickActionCommands: quickActionCommandsAccess,
      siblingCommands: { load: loadSiblingCommands, run: runSiblingCommand },
      ...(target.purpose !== 'signature' && {
        findTime: async () =>
          requestFindTime(await currentWindowId(), mailHeader?.fields.subject ?? subject),
      }),
      contentChanged(html) {
        keeper?.changed(html)
        sync?.changed(html)
      },
      contentRestored: () => session && sync?.changed(session.ownContent),
      composeChanged: (html) => sync?.rewrite(html),
      discardSnapshot: (id) =>
        void removeSnapshots([id]).catch(report('Zwischenstand konnte nicht gelöscht werden')),
    },
  })

  onStoredSettingsChanged((stored) => {
    const next = parseSettings(stored)
    const text = JSON.stringify(next)
    if (text === savedSettings) return
    savedSettings = text
    app.receiveSettings(next)
  })
  // Wo der Editor nicht selbst fragen kann (`onCloseRequested`), fragt Thunderbird; der
  // Zwischenstand bleibt erhalten
  window.addEventListener('beforeunload', (event) => {
    if (isClosing || !app.hasChanges()) return
    app.flushInput?.()
    // Steht alles im versteckten Verfassen-Fenster, fragt Thunderbird dort nach dem Entwurf
    if (isInCompose()) return
    mailHeader?.flush().catch(report('Kopfzeilen im Verfassen-Fenster nicht aktualisiert'))
    sync?.flush().catch(report('Mail im Verfassen-Fenster nicht aktualisiert'))
    attachments?.flush().catch(report('Anhänge im Verfassen-Fenster nicht aktualisiert'))
    keeper?.flush()
    event.preventDefault()
  })
  window.addEventListener('pagehide', () => {
    if (isInCompose()) void keeper?.discard()
  })
  const params = parseEditorLaunchParams(location.search)
  if (target.session && params) {
    if (hidden) {
      onCloseRequested(params.composeTabId, (isQuitting) => app.requestClose({ isQuitting }))
    }
    onComposeClosed(params.composeTabId, () => {
      if (isClosing) return
      app.flushInput?.()
      mailHeader?.commitInput()
      // Versteckt schliesst es nur, wer eine Frage von Thunderbird zu dieser Mail beantwortet hat
      if (isInCompose()) app.services.closeWindow()
      else app.composeClosed()
    })
  }

  const onReady = () => {
    const ms = measureOpenDuration(target.clickedAt, Date.now())
    console.info(`[Mail-Editor] Editor bedienbar nach ${ms ?? '?'} ms`)
    if (target.session) afterOpen(app, snapshotId)
    attachments?.keepCopies()
  }
  const searchRecipients = createRecipientSearch()
  const RecipientInput = createSuggestInput(searchRecipients, () => {
    searchRecipients().catch(report('Adressbücher konnten nicht gelesen werden'))
  })
  render(<EditorApp app={app} onReady={onReady} recipientEntry={RecipientInput} />, root)
}

/** Alles, was nicht eilt: erst nach dem ersten Zeichnen, damit der Editor schnell da ist. */
function afterOpen(app: App, snapshotId: string): void {
  connectEditorMenu(
    EDITOR_MENU.map(({ id }) => id),
    (id) =>
      // Im Kopfbereich wirkten die Einträge auf den Mailtext statt auf das Feld
      !document.activeElement?.closest('.mail-header') &&
      (app.commands.get(id).isEnabled?.(app) ?? true),
    (id) => app.run(id),
  ).catch(report('Rechtsklick-Menü nicht verfügbar'))
  currentWindowId()
    .then((windowId) => {
      // Die Tabelle aus «Zeit finden» von Linus-Kalender: an die Schreibmarke, Fenster nach vorn
      onInsertTable(windowId, (html) => {
        const isInserted = app.purpose !== 'signature' && insertFindTable(app, html)
        if (isInserted) void focusWindow(windowId)
        return isInserted
      })
      return markSnapshotLive(snapshotId, windowId)
    })
    .then(() => findLostSnapshots(app.settings.snapshotDays))
    .then((snapshots) => app.showSnapshots(snapshots))
    .catch(report('Zwischenstände konnten nicht gelesen werden'))
}

const root = document.getElementById('app')
if (root) start(root).catch(report('Editor konnte nicht gestartet werden'))
